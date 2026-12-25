import { useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Settings,
  Smartphone,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { Contact, Notebook, Project, TeamMember } from '../types/crm';
import type { LocalUserProfile, VoiceParticipant } from '../hooks/useCrmSync';
import { isRunningInAndroidShell } from '../hooks/useAndroidBridge';

interface TeamVoiceBarProps {
  profile: LocalUserProfile;
  onUpdateProfile: (next: LocalUserProfile) => Promise<void>;
  members: TeamMember[];
  notebooks: Notebook[];
  projects: Project[];
  contacts: Contact[];
  wsConnected: boolean;
  inVoiceRoom: boolean;
  isMuted: boolean;
  voiceError: string;
  participants: VoiceParticipant[];
  pinnedContactId: string | null;
  remoteStreams: Record<string, MediaStream>;
  onJoinVoice: () => Promise<void>;
  onLeaveVoice: () => void;
  onToggleMute: () => void;
  onPinContact: (contactId: string | null) => void;
  onOpenContact: (contact: Contact) => void;
  onRefresh: () => Promise<void>;
}

function RemoteAudioPlayer({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.srcObject = stream;
    }
  }, [stream]);
  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

export function TeamVoiceBar({
  profile,
  onUpdateProfile,
  members,
  notebooks,
  projects,
  contacts,
  wsConnected,
  inVoiceRoom,
  isMuted,
  voiceError,
  participants,
  pinnedContactId,
  remoteStreams,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onPinContact,
  onOpenContact,
  onRefresh,
}: TeamVoiceBarProps) {
  const [voiceDrawerOpen, setVoiceDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [emailInput, setEmailInput] = useState(profile.email);
  const [nameInput, setNameInput] = useState(profile.name);
  const [roleInput, setRoleInput] = useState(profile.role);
  const [profileSaved, setProfileSaved] = useState('');

  const [exportScope, setExportScope] = useState<'all' | 'notebook' | 'project'>('all');
  const [exportScopeId, setExportScopeId] = useState(notebooks[0]?.id || '');
  const [bundleStatus, setBundleStatus] = useState('');

  const pinnedContact = contacts.find((c) => c.id === pinnedContactId) || null;
  const inAndroidShell = isRunningInAndroidShell();

  useEffect(() => {
    setEmailInput(profile.email);
    setNameInput(profile.name);
    setRoleInput(profile.role);
  }, [profile.email, profile.name, profile.role]);

  useEffect(() => {
    if (exportScope === 'notebook' && notebooks.length > 0 && !notebooks.some((n) => n.id === exportScopeId)) {
      setExportScopeId(notebooks[0].id);
    } else if (exportScope === 'project' && projects.length > 0 && !projects.some((p) => p.id === exportScopeId)) {
      setExportScopeId(projects[0].id);
    }
  }, [exportScope, exportScopeId, notebooks, projects]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    await onUpdateProfile({
      email: emailInput.trim(),
      name: nameInput.trim() || 'همکار تیم',
      role: roleInput.trim() || 'همکار',
    });
    setProfileSaved('ثبت شد');
  };

  const handleExportBundle = async () => {
    setBundleStatus('');
    const res = await fetch('/api/bundle/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scopeType: exportScope,
        scopeId: exportScope === 'all' ? undefined : exportScopeId,
        actorEmail: profile.email,
      }),
    });
    if (!res.ok) return;
    const { bundle } = await res.json();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `poyara-${new Date().toISOString().slice(0, 10)}.poyara.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBundleStatus(`فایل ایتا با ${bundle.contacts.length} مخاطب آماده شد.`);
  };

  const handleImportBundleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const bundle = JSON.parse(String(reader.result || '{}'));
        const res = await fetch('/api/bundle/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bundle,
            actorEmail: profile.email,
            actorName: profile.name,
          }),
        });
        if (!res.ok) throw new Error('فایل نامعتبر');
        const data = (await res.json()) as { created?: number; merged?: number; receiptsAdded?: number };
        await onRefresh();
        setBundleStatus(
          `${data.created ?? 0} جدید · ${data.merged ?? 0} ادغام · ${data.receiptsAdded ?? 0} رسید اضافه شد.`
        );
      } catch {
        setBundleStatus('فایل نامعتبر است.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <>
      {/* Hidden audio streams for connected peers */}
      {Object.entries(remoteStreams).map(([peerId, stream]) => (
        <RemoteAudioPlayer key={peerId} stream={stream} />
      ))}

      {/* Prominent Compact Top Team Voice Bar */}
      <div className="border-b border-[#D7E0DF] bg-white px-3 py-2 sm:px-5">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#08685F] text-sm font-bold text-white">
              پ
            </div>
            <div>
              <div className="text-sm font-bold text-[#1C3038]">پویارا CRM</div>
              <div className="text-[11px] text-[#4F6573]">
                {profile.name} · {wsConnected ? 'آنلاین' : 'آفلاین'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {!inVoiceRoom ? (
              <button
                type="button"
                onClick={() => {
                  setVoiceDrawerOpen(true);
                  onJoinVoice();
                }}
                data-testid="topbar-voice-call-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D8F3E9] px-3 py-1.5 text-xs font-bold text-[#08685F] hover:bg-[#c5ecdd]"
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>تماس تیم ({participants.length}/۵)</span>
              </button>
            ) : (
              <div className="flex items-center gap-1 rounded-xl bg-[#08685F] px-2 py-1 text-xs text-white">
                <button
                  type="button"
                  onClick={() => setVoiceDrawerOpen((v) => !v)}
                  className="px-1.5 font-semibold"
                >
                  در جلسه ({participants.length})
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'وصل میکروفون' : 'قطع میکروفون'}
                  className="rounded-lg bg-white/15 p-1 hover:bg-white/25"
                >
                  {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={onLeaveVoice}
                  aria-label="خروج از تماس گروهی"
                  className="rounded-lg bg-[#CC3039] p-1"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              data-testid="topbar-team-settings-btn"
              aria-label="تنظیمات تیم و ایتا"
              className="rounded-xl border border-[#D7E0DF] bg-[#F4F7F8] p-2 text-[#1C3038] hover:bg-[#E9EFF0]"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Expandable Active Group Voice Strip */}
        {(voiceDrawerOpen || inVoiceRoom) && (
          <div
            data-testid="team-voice-drawer"
            className="mx-auto mt-2 max-w-4xl rounded-xl border border-[#08685F]/25 bg-[#F4F7F8] p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-[#08685F]">جلسه صوتی تیم:</span>
                {participants.length === 0 ? (
                  <span className="text-[#4F6573]">در انتظار همکاران...</span>
                ) : (
                  participants.map((p) => (
                    <span
                      key={p.peerId}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[#1C3038]"
                    >
                      {p.muted ? <MicOff className="h-3 w-3 text-[#CC3039]" /> : <Mic className="h-3 w-3 text-[#08685F]" />}
                      <span>{p.name}</span>
                    </span>
                  ))
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  value={pinnedContactId || ''}
                  onChange={(e) => onPinContact(e.target.value || null)}
                  aria-label="پین مخاطب در جلسه"
                  className="max-w-[160px] rounded-lg border border-[#D7E0DF] bg-white px-2 py-1 text-[11px]"
                >
                  <option value="">پین مخاطب روی جلسه...</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || c.companyName || c.phone}
                    </option>
                  ))}
                </select>
                <a
                  href="https://meet.google.com/new"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D7E0DF] bg-white px-2 py-1 text-[11px] text-[#08685F]"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Meet</span>
                </a>
                {!inVoiceRoom && (
                  <button
                    type="button"
                    onClick={() => setVoiceDrawerOpen(false)}
                    aria-label="بستن نوار صدا"
                    className="p-1 text-[#4F6573]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {voiceError && <div className="mt-1.5 text-[11px] text-[#CC3039]">{voiceError}</div>}

            {pinnedContact && (
              <div className="mt-2 flex items-center justify-between rounded-lg bg-[#D8F3E9]/60 px-2.5 py-1.5">
                <span>
                  پین جلسه: <strong>{pinnedContact.name || pinnedContact.companyName}</strong>
                  {pinnedContact.phone ? ` · ${pinnedContact.phone}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenContact(pinnedContact)}
                  className="font-semibold text-[#08685F] hover:underline"
                >
                  باز کردن
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Settings / Identity / Eitaa Bundle Sheet */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C3038]/50 p-3"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-[#E9EFF0] pb-2.5">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#F4F7F8] px-2.5 py-1 text-xs font-semibold text-[#1C3038]"
              >
                <span>→ بازگشت</span>
              </button>
              <span className="text-sm font-bold text-[#1C3038]">تنظیمات تیم و ایتا</span>
            </div>

            <div className="space-y-4">
              {/* Teammate profile */}
              <form onSubmit={handleSaveProfile} className="space-y-2 rounded-xl bg-[#F4F7F8] p-3">
                <div className="flex items-center justify-between text-xs font-bold text-[#1C3038]">
                  <span>هویت شما در تیم ({members.length} عضو)</span>
                  {profileSaved && <span className="text-[#087866]">{profileSaved}</span>}
                </div>
                <input
                  type="email"
                  dir="ltr"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="ایمیل شخصی شما"
                  className="w-full rounded-lg border border-[#D7E0DF] bg-white px-2.5 py-1.5 text-left text-xs"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="نام"
                    className="flex-1 rounded-lg border border-[#D7E0DF] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={roleInput}
                    onChange={(e) => setRoleInput(e.target.value)}
                    placeholder="نقش"
                    className="w-24 rounded-lg border border-[#D7E0DF] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#08685F] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    ذخیره
                  </button>
                </div>
                <div className="flex flex-wrap gap-1 pt-1 text-[11px] text-[#4F6573]">
                  <Users className="h-3.5 w-3.5" />
                  <span>{members.map((m) => m.name).join(' · ')}</span>
                </div>
              </form>

              {/* Eitaa share bundle */}
              <div className="space-y-2 rounded-xl bg-[#F4F7F8] p-3">
                <div className="text-xs font-bold text-[#1C3038]">اشتراک‌گذاری فایل در ایتا (.poyara.json)</div>
                <div className="flex gap-2">
                  <select
                    value={exportScope}
                    onChange={(e) => {
                      const val = e.target.value as 'all' | 'notebook' | 'project';
                      setExportScope(val);
                      if (val === 'notebook') setExportScopeId(notebooks[0]?.id || '');
                      if (val === 'project') setExportScopeId(projects[0]?.id || '');
                    }}
                    className="rounded-lg border border-[#D7E0DF] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="all">همه دفترچه‌ها</option>
                    <option value="notebook">یک دفترچه</option>
                    <option value="project">یک پروژه</option>
                  </select>
                  {exportScope !== 'all' && (
                    <select
                      value={exportScopeId}
                      onChange={(e) => setExportScopeId(e.target.value)}
                      className="flex-1 rounded-lg border border-[#D7E0DF] bg-white px-2 py-1.5 text-xs"
                    >
                      {(exportScope === 'notebook' ? notebooks : projects).map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleExportBundle}
                    data-testid="export-bundle-btn"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#08685F] px-2.5 py-2 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>ارسال فایل</span>
                  </button>
                  <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#D7E0DF] bg-white px-2.5 py-2 text-xs font-semibold text-[#1C3038]">
                    <Upload className="h-3.5 w-3.5 text-[#08685F]" />
                    <span>دریافت فایل</span>
                    <input
                      type="file"
                      accept=".json,.poyara.json"
                      className="hidden"
                      onChange={(e) => handleImportBundleFile(e.target.files?.[0])}
                    />
                  </label>
                </div>
                {bundleStatus && <div className="text-[11px] text-[#087866]">{bundleStatus}</div>}
              </div>

              {/* Native Android Backend Bridge status */}
              <div className="rounded-xl border border-[#D7E0DF] bg-white p-3 text-xs">
                <div className="flex items-center justify-between font-bold text-[#1C3038]">
                  <span className="flex items-center gap-1.5">
                    <Smartphone className="h-4 w-4 text-[#08685F]" />
                    <span>بک‌اند اندروید</span>
                  </span>
                  <span className={inAndroidShell ? 'text-[#087866]' : 'text-[#4F6573]'}>
                    {inAndroidShell ? 'متصل به پوسته گوشی' : 'نصب روی اندروید (پوسته PWA)'}
                  </span>
                </div>
                {inAndroidShell && window.PoyaraAndroidBridge?.requestCallerIdRole && (
                  <button
                    type="button"
                    onClick={() => window.PoyaraAndroidBridge?.requestCallerIdRole?.()}
                    className="mt-2 w-full rounded-lg bg-[#D8F3E9] py-1.5 text-xs font-semibold text-[#08685F]"
                  >
                    فعال‌سازی نمایش کارت روی تماس ورودی گوشی
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
