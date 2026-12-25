import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  addInteraction,
  assignReceiptToContact,
  createFollowUp,
  createNotebook,
  createProject,
  createReceipt,
  deleteContact,
  deleteFollowUp,
  exportBundle,
  getCallAnalytics,
  importBundle,
  listAllState,
  logCall,
  transferContacts,
  updateFollowUpStatus,
  updateProjectStatus,
  upsertContact,
  upsertMember,
} from './server/db.ts';
import { extractCrmWithGemini } from './server/ai.ts';
import { parseBankSms, parsePersianVoiceCommand } from './src/utils/persianParser.ts';

const PORT = Number(process.env.PORT || 3000);
// This imported preview intentionally has no production identity/authorization layer.
const hostAllowed = (host?: string) =>
  typeof host === 'string' && ['localhost:' + PORT, '127.0.0.1:' + PORT].includes(host.toLowerCase());
const originAllowed = (origin?: string) =>
  !origin || ['http://localhost:' + PORT, 'http://127.0.0.1:' + PORT].includes(origin);
const app = express();
app.use((req, res, next) => {
  if (!hostAllowed(req.headers.host) || !originAllowed(req.headers.origin)) {
    return res.status(403).json({ error: 'Local preview only' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'");
  next();
});
app.use(express.json({ limit: '16mb' }));

interface VoiceParticipant {
  peerId: string;
  email: string;
  name: string;
  muted: boolean;
  joinedAt: number;
}

interface WsClientMeta {
  ws: WebSocket;
  peerId: string;
  email: string;
  name: string;
  inVoiceRoom: boolean;
  muted: boolean;
}

const clients = new Map<string, WsClientMeta>();
let pinnedContactIdInRoom: string | null = null;

function broadcastJson(payload: unknown, excludePeerId?: string) {
  const raw = JSON.stringify(payload);
  for (const [pid, client] of clients.entries()) {
    if (pid === excludePeerId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  }
}

function getVoiceParticipants(): VoiceParticipant[] {
  const list: VoiceParticipant[] = [];
  for (const client of clients.values()) {
    if (client.inVoiceRoom) {
      list.push({
        peerId: client.peerId,
        email: client.email,
        name: client.name,
        muted: client.muted,
        joinedAt: Date.now(),
      });
    }
  }
  return list;
}

function notifyStateUpdated(reason: string) {
  broadcastJson({ type: 'sync:updated', reason, at: Date.now() });
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'poyara-crm-server', time: Date.now() });
});

app.get('/api/state', (_req, res) => {
  const state = listAllState();
  res.json({
    ...state,
    voiceRoom: {
      participants: getVoiceParticipants(),
      pinnedContactId: pinnedContactIdInRoom,
    },
  });
});

app.post('/api/auth/session', (req, res) => {
  const email = String(req.body?.email || '').trim();
  const name = String(req.body?.name || '').trim();
  const role = String(req.body?.role || 'همکار تیم').trim();
  if (!email) return res.status(400).json({ error: 'ایمیل الزامی است' });
  const member = upsertMember(email, name, role);
  notifyStateUpdated('member');
  return res.json({ member });
});

app.post('/api/notebooks', (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'نام دفترچه الزامی است' });
  const notebook = createNotebook({
    name,
    description: req.body?.description,
    color: req.body?.color,
    isPrivate: Boolean(req.body?.isPrivate),
    ownerEmail: req.body?.ownerEmail,
  });
  notifyStateUpdated('notebook');
  return res.status(201).json({ notebook });
});

app.post('/api/projects', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const notebookId = String(req.body?.notebookId || '').trim();
  if (!name || !notebookId) return res.status(400).json({ error: 'نام پروژه و دفترچه الزامی است' });
  const project = createProject({ notebookId, name });
  notifyStateUpdated('project');
  return res.status(201).json({ project });
});

app.patch('/api/projects/:id', (req, res) => {
  const status = req.body?.status;
  if (!['active', 'completed', 'archived'].includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' });
  }
  const project = updateProjectStatus(req.params.id, status);
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' });
  notifyStateUpdated('project');
  return res.json({ project });
});

app.post('/api/contacts', (req, res) => {
  const contact = upsertContact(req.body || {});
  notifyStateUpdated('contact');
  return res.json({ contact });
});

app.delete('/api/contacts/:id', (req, res) => {
  deleteContact(req.params.id);
  notifyStateUpdated('contact_delete');
  return res.json({ ok: true });
});

app.post('/api/contacts/transfer', (req, res) => {
  const contactIds = Array.isArray(req.body?.contactIds) ? req.body.contactIds.map(String) : [];
  const targetNotebookId = String(req.body?.targetNotebookId || '').trim();
  const targetProjectId = req.body?.targetProjectId ? String(req.body.targetProjectId) : null;
  if (!contactIds.length || !targetNotebookId) {
    return res.status(400).json({ error: 'مخاطبین و دفترچه مقصد را مشخص کنید' });
  }
  const updated = transferContacts({
    contactIds,
    targetNotebookId,
    targetProjectId,
    actorEmail: req.body?.actorEmail,
    actorName: req.body?.actorName,
  });
  notifyStateUpdated('transfer');
  return res.json({ contacts: updated });
});

app.post('/api/contacts/:id/interactions', (req, res) => {
  const summary = String(req.body?.summary || '').trim();
  if (!summary) return res.status(400).json({ error: 'متن یادداشت خالی است' });
  const interaction = addInteraction({
    contactId: req.params.id,
    authorEmail: req.body?.authorEmail,
    authorName: req.body?.authorName,
    type: req.body?.type || 'note',
    summary,
  });
  notifyStateUpdated('interaction');
  return res.status(201).json({ interaction });
});

app.post('/api/contacts/:id/calls', (req, res) => {
  const result = logCall({
    contactId: req.params.id,
    memberEmail: req.body?.memberEmail,
    memberName: req.body?.memberName,
    direction: req.body?.direction === 'incoming' ? 'incoming' : 'outgoing',
    durationSeconds: Number(req.body?.durationSeconds || 30),
    outcome: req.body?.outcome,
  });
  notifyStateUpdated('call');
  return res.status(201).json(result);
});

app.post('/api/followups', (req, res) => {
  const contactId = String(req.body?.contactId || '').trim();
  const title = String(req.body?.title || '').trim();
  const dueAt = Number(req.body?.dueAt || 0);
  if (!contactId || !title || !dueAt) {
    return res.status(400).json({ error: 'عنوان، مخاطب و زمان پیگیری الزامی است' });
  }
  const followUp = createFollowUp({
    contactId,
    title,
    dueAt,
    remindDaysBefore: Number(req.body?.remindDaysBefore || 0),
    assignedTo: req.body?.assignedTo,
  });
  notifyStateUpdated('followup');
  return res.status(201).json({ followUp });
});

app.patch('/api/followups/:id', (req, res) => {
  const status = req.body?.status;
  if (!['pending', 'done', 'snoozed'].includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' });
  }
  const followUp = updateFollowUpStatus(req.params.id, status, String(req.body?.outcomeNote || ''));
  if (!followUp) return res.status(404).json({ error: 'پیگیری پیدا نشد' });
  notifyStateUpdated('followup');
  return res.json({ followUp });
});

app.delete('/api/followups/:id', (req, res) => {
  deleteFollowUp(req.params.id);
  notifyStateUpdated('followup');
  return res.json({ ok: true });
});

app.post('/api/receipts', (req, res) => {
  const rawText = String(req.body?.rawText || '');
  const autoSms = rawText ? parseBankSms(rawText) : null;
  const receipt = createReceipt({
    contactId: req.body?.contactId || null,
    notebookId: req.body?.notebookId || null,
    kind: req.body?.kind || (req.body?.fileDataUrl ? 'photo_receipt' : 'sms_receipt'),
    title: req.body?.title || (autoSms?.bankName ? `رسید بانک ${autoSms.bankName}` : 'رسید پرداخت / سند'),
    amountToman: req.body?.amountToman ?? autoSms?.amountToman ?? null,
    direction: req.body?.direction || autoSms?.direction || 'نامشخص',
    trackingCode: req.body?.trackingCode || autoSms?.trackingCode || '',
    bankName: req.body?.bankName || autoSms?.bankName || '',
    cardLast4: req.body?.cardLast4 || autoSms?.cardLast4 || '',
    rawText,
    fileDataUrl: req.body?.fileDataUrl || null,
    receiptDateText: req.body?.receiptDateText || autoSms?.receiptDateText || '',
    uploadedBy: req.body?.uploadedBy || 'همکار',
  });
  notifyStateUpdated('receipt');
  return res.status(201).json({ receipt });
});

app.patch('/api/receipts/:id/assign', (req, res) => {
  const contactId = String(req.body?.contactId || '').trim();
  if (!contactId) return res.status(400).json({ error: 'مخاطب الزامی است' });
  const receipt = assignReceiptToContact(req.params.id, contactId);
  if (!receipt) return res.status(404).json({ error: 'رسید یا مخاطب پیدا نشد' });
  notifyStateUpdated('receipt');
  return res.json({ receipt });
});

app.get('/api/analytics/calls', (req, res) => {
  const notebookId = req.query.notebookId ? String(req.query.notebookId) : undefined;
  return res.json(getCallAnalytics(notebookId));
});

app.post('/api/bundle/export', (req, res) => {
  const scopeType = (req.body?.scopeType || 'all') as 'all' | 'notebook' | 'project' | 'contact';
  const scopeId = req.body?.scopeId ? String(req.body.scopeId) : undefined;
  const actorEmail = String(req.body?.actorEmail || 'demo@example.invalid');
  const bundle = exportBundle({ scopeType, scopeId, actorEmail });
  return res.json({ bundle });
});

app.post('/api/bundle/import', (req, res) => {
  try {
    const result = importBundle(
      req.body?.bundle,
      String(req.body?.actorEmail || 'demo@example.invalid'),
      String(req.body?.actorName || 'همکار')
    );
    notifyStateUpdated('bundle_import');
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ورود فایل' });
  }
});

app.post('/api/ai/extract', async (req, res) => {
  const text = String(req.body?.text || '');
  const localVoice = text ? parsePersianVoiceCommand(text) : null;
  const localSms = text ? parseBankSms(text) : null;

  try {
    const aiResult = await extractCrmWithGemini({
      text,
      audioBase64: req.body?.audioBase64,
      audioMimeType: req.body?.audioMimeType,
      imageBase64: req.body?.imageBase64,
      imageMimeType: req.body?.imageMimeType,
      currentContactName: req.body?.currentContactName,
      notebookNames: req.body?.notebookNames,
    });
    return res.json({ source: 'gemini', extraction: aiResult, localVoice, localSms });
  } catch (err) {
    // Graceful local deterministic extraction when Gemini key isn't set or offline
    return res.json({
      source: 'local',
      warning: err instanceof Error ? err.message : 'استخراج هوشمند موقتاً در دسترس نبود؛ پارسر محلی اعمال شد.',
      extraction: {
        name: localVoice?.name ?? null,
        companyName: localVoice?.companyName ?? null,
        role: localVoice?.role ?? null,
        phones: localVoice?.phones ?? [],
        notebookSuggestion: localVoice?.notebookHint ?? null,
        address: null,
        noteSummary: text.trim() || null,
        workingHoursText: null,
        followUp: localVoice?.followUpTitle
          ? {
              title: localVoice.followUpTitle,
              dateIso: null,
              timeLocal: localVoice.followUpTime,
              remindDaysBefore: 0,
            }
          : null,
        receipt: localSms?.isLikelyReceipt
          ? {
              isReceipt: true,
              amountToman: localSms.amountToman,
              direction: localSms.direction,
              trackingCode: localSms.trackingCode || null,
              bankName: localSms.bankName || null,
              cardLast4: localSms.cardLast4 || null,
              receiptDateText: localSms.receiptDateText || null,
            }
          : null,
        questions: [],
      },
      localVoice,
      localSms,
    });
  }
});

async function startServer() {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', verifyClient: ({ req }: { req: http.IncomingMessage }) => hostAllowed(req.headers.host) && originAllowed(req.headers.origin) });

  wss.on('connection', (ws) => {
    const peerId = Math.random().toString(36).slice(2, 10);
    const meta: WsClientMeta = {
      ws,
      peerId,
      email: '',
      name: 'همکار',
      inVoiceRoom: false,
      muted: false,
    };
    clients.set(peerId, meta);
    ws.send(
      JSON.stringify({
        type: 'ws:welcome',
        peerId,
        participants: getVoiceParticipants(),
        pinnedContactId: pinnedContactIdInRoom,
      })
    );

    ws.on('message', (rawBuf) => {
      try {
        const msg = JSON.parse(rawBuf.toString());
        if (msg.type === 'auth:identify') {
          meta.email = String(msg.email || '');
          meta.name = String(msg.name || 'همکار');
        } else if (msg.type === 'voice:join') {
          const activeCount = getVoiceParticipants().filter((p) => p.peerId !== peerId).length;
          if (activeCount >= 6) {
            ws.send(JSON.stringify({ type: 'voice:error', message: 'ظرفیت جلسه ۶ نفر است' }));
            return;
          }
          meta.inVoiceRoom = true;
          meta.muted = Boolean(msg.muted);
          meta.email = String(msg.email || meta.email);
          meta.name = String(msg.name || meta.name);
          broadcastJson({
            type: 'voice:participants',
            participants: getVoiceParticipants(),
            pinnedContactId: pinnedContactIdInRoom,
          });
          broadcastJson(
            { type: 'voice:peer_joined', peerId, name: meta.name, email: meta.email },
            peerId
          );
        } else if (msg.type === 'voice:leave') {
          meta.inVoiceRoom = false;
          broadcastJson({
            type: 'voice:participants',
            participants: getVoiceParticipants(),
            pinnedContactId: pinnedContactIdInRoom,
          });
          broadcastJson({ type: 'voice:peer_left', peerId }, peerId);
        } else if (msg.type === 'voice:mute') {
          meta.muted = Boolean(msg.muted);
          broadcastJson({
            type: 'voice:participants',
            participants: getVoiceParticipants(),
            pinnedContactId: pinnedContactIdInRoom,
          });
        } else if (msg.type === 'voice:pin_contact') {
          pinnedContactIdInRoom = msg.contactId ? String(msg.contactId) : null;
          broadcastJson({
            type: 'voice:participants',
            participants: getVoiceParticipants(),
            pinnedContactId: pinnedContactIdInRoom,
          });
        } else if (msg.type === 'voice:signal' && msg.targetPeerId) {
          const target = clients.get(String(msg.targetPeerId));
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(
              JSON.stringify({
                type: 'voice:signal',
                fromPeerId: peerId,
                fromName: meta.name,
                signal: msg.signal,
              })
            );
          }
        }
      } catch {
        // ignore malformed ws frames
      }
    });

    ws.on('close', () => {
      const wasInVoice = meta.inVoiceRoom;
      clients.delete(peerId);
      if (wasInVoice) {
        broadcastJson({
          type: 'voice:participants',
          participants: getVoiceParticipants(),
          pinnedContactId: pinnedContactIdInRoom,
        });
        broadcastJson({ type: 'voice:peer_left', peerId });
      }
    });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'خطای داخلی سرور';
    res.status(500).json({ error: message });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Poyara CRM server running on http://127.0.0.1:${PORT}`);
  });
}

startServer();
