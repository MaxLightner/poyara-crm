import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CallAnalyticsSummary,
  CallLog,
  Contact,
  FollowUp,
  InteractionLog,
  Notebook,
  Project,
  ReceiptItem,
  TeamMember,
} from '../types/crm';

export interface VoiceParticipant {
  peerId: string;
  email: string;
  name: string;
  muted: boolean;
  joinedAt: number;
}

export interface CrmAppState {
  notebooks: Notebook[];
  projects: Project[];
  contacts: Contact[];
  interactions: InteractionLog[];
  callLogs: CallLog[];
  followUps: FollowUp[];
  receipts: ReceiptItem[];
  members: TeamMember[];
  voiceRoom: {
    participants: VoiceParticipant[];
    pinnedContactId: string | null;
  };
}

const CACHE_KEY = 'poyara_crm_state_cache_v2';
const USER_KEY = 'poyara_user_profile_v2';

export interface LocalUserProfile {
  email: string;
  name: string;
  role: string;
}

export function loadSavedProfile(): LocalUserProfile {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalUserProfile>;
      if (parsed.email) {
        return {
          email: parsed.email,
          name: parsed.name || 'همکار تیم',
          role: parsed.role || 'مدیر پروژه',
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { email: 'demo@example.invalid', name: 'مدیر تیم (شما)', role: 'مدیر پروژه' };
}

export function useCrmSync() {
  const [profile, setProfile] = useState<LocalUserProfile>(() => loadSavedProfile());
  const [state, setState] = useState<CrmAppState>(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) return JSON.parse(cached) as CrmAppState;
    } catch {
      // ignore
    }
    return {
      notebooks: [],
      projects: [],
      contacts: [],
      interactions: [],
      callLogs: [],
      followUps: [],
      receipts: [],
      members: [],
      voiceRoom: { participants: [], pinnedContactId: null },
    };
  });
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<CallAnalyticsSummary | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [myPeerId, setMyPeerId] = useState<string>('');
  const [inVoiceRoom, setInVoiceRoom] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());

  const refreshState = useCallback(async (notebookIdForStats?: string) => {
    try {
      const res = await fetch('/api/state');
      if (res.ok) {
        const data = (await res.json()) as CrmAppState;
        setState(data);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(data));
        } catch {
          // ignore quota
        }
      }
      const statUrl = notebookIdForStats
        ? `/api/analytics/calls?notebookId=${encodeURIComponent(notebookIdForStats)}`
        : '/api/analytics/calls';
      const statRes = await fetch(statUrl);
      if (statRes.ok) {
        setAnalytics((await statRes.json()) as CallAnalyticsSummary);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  const createPeerConnection = useCallback((remotePeerId: string, initiator: boolean) => {
    const existing = peersRef.current.get(remotePeerId);
    if (existing) existing.close();

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }

    pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (stream) {
        setRemoteStreams((prev) => ({ ...prev, [remotePeerId]: stream }));
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'voice:signal',
            targetPeerId: remotePeerId,
            signal: { candidate: event.candidate },
          })
        );
      }
    };

    peersRef.current.set(remotePeerId, pc);

    if (initiator) {
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          if (wsRef.current?.readyState === WebSocket.OPEN && pc.localDescription) {
            wsRef.current.send(
              JSON.stringify({
                type: 'voice:signal',
                targetPeerId: remotePeerId,
                signal: { sdp: pc.localDescription },
              })
            );
          }
        })
        .catch(() => {
          // ignore offer failure
        });
    }
    return pc;
  }, []);

  useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'auth:identify',
            email: profile.email,
            name: profile.name,
          })
        );
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ws:welcome') {
            setMyPeerId(msg.peerId);
            setState((prev) => ({
              ...prev,
              voiceRoom: {
                participants: msg.participants || [],
                pinnedContactId: msg.pinnedContactId || null,
              },
            }));
          } else if (msg.type === 'sync:updated') {
            refreshState();
          } else if (msg.type === 'voice:participants') {
            setState((prev) => ({
              ...prev,
              voiceRoom: {
                participants: msg.participants || [],
                pinnedContactId: msg.pinnedContactId ?? null,
              },
            }));
          } else if (msg.type === 'voice:error') {
            setVoiceError(msg.message || 'خطا در اتاق صوتی');
          } else if (msg.type === 'voice:peer_joined') {
            if (localStreamRef.current && msg.peerId) {
              createPeerConnection(msg.peerId, true);
            }
          } else if (msg.type === 'voice:peer_left') {
            const pc = peersRef.current.get(msg.peerId);
            if (pc) {
              pc.close();
              peersRef.current.delete(msg.peerId);
            }
            setRemoteStreams((prev) => {
              const copy = { ...prev };
              delete copy[msg.peerId];
              return copy;
            });
          } else if (msg.type === 'voice:signal' && msg.fromPeerId && msg.signal) {
            const fromPeerId = String(msg.fromPeerId);
            let pc = peersRef.current.get(fromPeerId);
            if (!pc) {
              pc = createPeerConnection(fromPeerId, false);
            }
            if (msg.signal.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.signal.sdp));
              if (msg.signal.sdp.type === 'offer') {
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                ws.send(
                  JSON.stringify({
                    type: 'voice:signal',
                    targetPeerId: fromPeerId,
                    signal: { sdp: pc.localDescription },
                  })
                );
              }
            } else if (msg.signal.candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.signal.candidate));
            }
          }
        } catch {
          // ignore ws parse error
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    const initialTimer = setTimeout(connect, 50);
    return () => {
      closed = true;
      clearTimeout(initialTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.close();
      } else if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, [profile.email, profile.name, refreshState, createPeerConnection]);

  const updateProfile = async (next: LocalUserProfile) => {
    setProfile(next);
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'auth:identify', email: next.email, name: next.name })
      );
    }
    await refreshState();
  };

  const joinVoiceRoom = async () => {
    setVoiceError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      setInVoiceRoom(true);
      setIsMuted(false);
      wsRef.current?.send(
        JSON.stringify({
          type: 'voice:join',
          email: profile.email,
          name: profile.name,
          muted: false,
        })
      );
    } catch {
      setVoiceError('دسترسی میکروفون برای تماس گروهی داده نشد؛ مجوز مرورگر را بررسی کنید.');
    }
  };

  const leaveVoiceRoom = () => {
    wsRef.current?.send(JSON.stringify({ type: 'voice:leave' }));
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    for (const pc of peersRef.current.values()) pc.close();
    peersRef.current.clear();
    setRemoteStreams({});
    setInVoiceRoom(false);
    setIsMuted(false);
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
    wsRef.current?.send(JSON.stringify({ type: 'voice:mute', muted: nextMuted }));
  };

  const pinContactInVoiceRoom = (contactId: string | null) => {
    wsRef.current?.send(JSON.stringify({ type: 'voice:pin_contact', contactId }));
  };

  return {
    state,
    loading,
    analytics,
    profile,
    updateProfile,
    refreshState,
    wsConnected,
    myPeerId,
    inVoiceRoom,
    isMuted,
    voiceError,
    remoteStreams,
    joinVoiceRoom,
    leaveVoiceRoom,
    toggleMute,
    pinContactInVoiceRoom,
  };
}
