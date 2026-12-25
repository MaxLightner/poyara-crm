import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import {
  addInteraction,
  assignReceiptToContact,
  createFollowUp,
  createNotebook,
  createProject,
  createReceipt,
  deleteContact,
  deleteFollowUp,
  getCallAnalytics,
  logCall,
  transferContacts,
  updateFollowUpStatus,
  updateProjectStatus,
  upsertContact,
} from './server/db.ts';
import { extractCrmWithGemini } from './server/ai.ts';
import { parseBankSms, parsePersianVoiceCommand } from './src/utils/persianParser.ts';
import { HttpError, authenticate, createAccount, currentUser, endSession, listAccounts, sessionUser, startSession } from './server/auth.ts';
import { changeGrant, exportScopedBundle, importSelectedContacts, listGrants, requireContact, requireFollowUp, requireProject, requireReceipt, requireScope, sameScope, scopedState } from './server/access.ts';

const PORT = Number(process.env.PORT || 3000);
// Always bind loopback. A configured owned HTTPS reverse proxy may forward the exact origin.
const publicOriginRaw = process.env.POYARA_PUBLIC_ORIGIN?.trim() || '';
const publicOrigin = publicOriginRaw ? new URL(publicOriginRaw) : null;
if (publicOrigin && (publicOrigin.protocol !== 'https:' || publicOrigin.origin !== publicOriginRaw || publicOrigin.username || publicOrigin.password)) {
  throw new Error('POYARA_PUBLIC_ORIGIN must be an exact owned HTTPS origin, without trailing slash');
}
const allowedHosts = publicOrigin ? [publicOrigin.host] : ['localhost:' + PORT, '127.0.0.1:' + PORT];
const allowedOrigins = publicOrigin ? [publicOrigin.origin] : ['http://localhost:' + PORT, 'http://127.0.0.1:' + PORT];
const hostAllowed = (host?:string) => !!host && allowedHosts.includes(host.toLowerCase());
const originAllowed = (origin?:string) => !origin || allowedOrigins.includes(origin);
const secureCookie = !!publicOrigin;
const app = express();
app.disable('x-powered-by');
app.use((req,res,next)=>{
  if (!hostAllowed(req.headers.host) || !originAllowed(req.headers.origin)) return res.status(403).json({error:'Origin not allowed'});
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'");
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control','no-store');
  next();
});
app.use(express.json({limit:'16mb'}));

// Authenticated polling replaces the prototype global WebSocket broadcast.
// Per-project group voice signalling is deliberately deferred.
function notifyStateUpdated(_reason:string) { /* clients refresh on save and every 12s */ }

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'poyara-crm-server', time: Date.now() });
});

app.post('/api/auth/login',(req,res)=>{
  const user=authenticate(req.body?.email,req.body?.password,req.socket.remoteAddress || 'local');
  startSession(req,res,user,secureCookie);
  return res.json({user});
});
app.post('/api/auth/logout',(req,res)=>{
  endSession(req,res,secureCookie);return res.json({ok:true});
});
app.use('/api',(req,res,next)=>{
  const user=sessionUser(req.headers.cookie);
  if (!user) return res.status(401).json({error:'ابتدا وارد شوید'});
  res.locals.user=user;next();
});
app.get('/api/auth/session',(_req,res)=>res.json({user:currentUser(res)}));

app.get('/api/state',(_req,res)=>{
  const state=scopedState(currentUser(res));
  return res.json({...state,voiceRoom:{participants:[],pinnedContactId:null}});
});
app.get('/api/admin/accounts',(_req,res)=>{
  if(currentUser(res).role!=='owner')throw new HttpError(403,'فقط مالک تیم');
  return res.json({accounts:listAccounts(),grants:listGrants(currentUser(res))});
});
app.post('/api/admin/accounts',(req,res)=>{
  if(currentUser(res).role!=='owner')throw new HttpError(403,'فقط مالک تیم');
  const account=createAccount({...req.body,role:'member'});
  return res.status(201).json({account});
});
app.patch('/api/admin/grants',(req,res)=>{
  changeGrant(currentUser(res),req.body || {});
  return res.json({ok:true});
});

app.post('/api/notebooks', (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'نام دفترچه الزامی است' });
  const user=currentUser(res);
  if (!req.body?.isPrivate && user.role!=='owner') throw new HttpError(403,'فقط مالک تیم دفترچه مشترک می‌سازد');
  const notebook = createNotebook({
    name,
    description: req.body?.description,
    color: req.body?.color,
    isPrivate: Boolean(req.body?.isPrivate),
    ownerEmail: user.email,
  });
  notifyStateUpdated('notebook');
  return res.status(201).json({ notebook });
});

app.post('/api/projects', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const notebookId = String(req.body?.notebookId || '').trim();
  if (!name || !notebookId) return res.status(400).json({ error: 'نام پروژه و دفترچه الزامی است' });
  requireScope(currentUser(res),notebookId,null,'admin');
  const project = createProject({ notebookId, name });
  notifyStateUpdated('project');
  return res.status(201).json({ project });
});

app.patch('/api/projects/:id', (req, res) => {
  const status = req.body?.status;
  if (!['active', 'completed', 'archived'].includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' });
  }
  requireProject(currentUser(res),req.params.id,'admin');
  const project = updateProjectStatus(req.params.id, status);
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' });
  notifyStateUpdated('project');
  return res.json({ project });
});

app.post('/api/contacts', (req, res) => {
  const user=currentUser(res);
  const b=req.body || {};
  const old=b.id ? requireContact(user,String(b.id)) : null;
  const scope=requireScope(user,b.notebookId ?? old?.notebookId,b.projectId === undefined ? old?.projectId || null : b.projectId);
  const contact = upsertContact({...b,id:old ? String(b.id) : undefined,syncId:undefined,actorEmail:user.email,actorName:user.name,...scope});
  notifyStateUpdated('contact');
  return res.json({ contact });
});

app.delete('/api/contacts/:id', (req, res) => {
  requireContact(currentUser(res),req.params.id);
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
  const user=currentUser(res);
  requireScope(user,targetNotebookId,targetProjectId);
  for(const id of contactIds) requireContact(user,id);
  const updated = transferContacts({
    contactIds,
    targetNotebookId,
    targetProjectId,
    actorEmail: user.email,
    actorName: user.name,
  });
  notifyStateUpdated('transfer');
  return res.json({ contacts: updated });
});

app.post('/api/contacts/:id/interactions', (req, res) => {
  const summary = String(req.body?.summary || '').trim();
  if (!summary) return res.status(400).json({ error: 'متن یادداشت خالی است' });
  const user=currentUser(res);
  requireContact(user,req.params.id);
  const interaction = addInteraction({
    contactId: req.params.id,
    authorEmail: user.email,
    authorName: user.name,
    type: req.body?.type || 'note',
    summary,
  });
  notifyStateUpdated('interaction');
  return res.status(201).json({ interaction });
});

app.post('/api/contacts/:id/calls', (req, res) => {
  const user=currentUser(res);
  requireContact(user,req.params.id);
  const result = logCall({
    contactId: req.params.id,
    memberEmail: user.email,
    memberName: user.name,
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
  const user=currentUser(res);
  requireContact(user,contactId);
  const followUp = createFollowUp({
    contactId,
    title,
    dueAt,
    remindDaysBefore: Number(req.body?.remindDaysBefore || 0),
    assignedTo: user.email,
  });
  notifyStateUpdated('followup');
  return res.status(201).json({ followUp });
});

app.patch('/api/followups/:id', (req, res) => {
  const status = req.body?.status;
  if (!['pending', 'done', 'snoozed'].includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' });
  }
  requireFollowUp(currentUser(res),req.params.id);
  const followUp = updateFollowUpStatus(req.params.id, status, String(req.body?.outcomeNote || ''));
  if (!followUp) return res.status(404).json({ error: 'پیگیری پیدا نشد' });
  notifyStateUpdated('followup');
  return res.json({ followUp });
});

app.delete('/api/followups/:id', (req, res) => {
  requireFollowUp(currentUser(res),req.params.id);
  deleteFollowUp(req.params.id);
  notifyStateUpdated('followup');
  return res.json({ ok: true });
});

app.post('/api/receipts', (req, res) => {
  const rawText = String(req.body?.rawText || '');
  const autoSms = rawText ? parseBankSms(rawText) : null;
  const user=currentUser(res);
  const contactId=req.body?.contactId ? String(req.body.contactId) : null;
  const scope=contactId ? requireContact(user,contactId) : requireScope(user,req.body?.notebookId,req.body?.projectId || null);
  const fileDataUrl=req.body?.fileDataUrl ? String(req.body.fileDataUrl) : null;
  if (fileDataUrl && (fileDataUrl.length>14_000_000 || !/^data:(?:image\/(?:png|jpeg|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(fileDataUrl))) throw new HttpError(400,'فایل نامعتبر یا بزرگ است');
  const receipt = createReceipt({
    contactId,
    ...scope,
    kind: req.body?.kind || (req.body?.fileDataUrl ? 'photo_receipt' : 'sms_receipt'),
    title: req.body?.title || (autoSms?.bankName ? `رسید بانک ${autoSms.bankName}` : 'رسید پرداخت / سند'),
    amountToman: req.body?.amountToman ?? autoSms?.amountToman ?? null,
    direction: req.body?.direction || autoSms?.direction || 'نامشخص',
    trackingCode: req.body?.trackingCode || autoSms?.trackingCode || '',
    bankName: req.body?.bankName || autoSms?.bankName || '',
    cardLast4: req.body?.cardLast4 || autoSms?.cardLast4 || '',
    rawText,
    fileDataUrl,
    receiptDateText: req.body?.receiptDateText || autoSms?.receiptDateText || '',
    uploadedBy: user.email,
  });
  notifyStateUpdated('receipt');
  return res.status(201).json({ receipt });
});

app.patch('/api/receipts/:id/assign', (req, res) => {
  const contactId = String(req.body?.contactId || '').trim();
  if (!contactId) return res.status(400).json({ error: 'مخاطب الزامی است' });
  const user=currentUser(res);
  if(!sameScope(requireReceipt(user,req.params.id),requireContact(user,contactId))) throw new HttpError(403,'اتصال رسید فقط در همان پروژه مجاز است');
  const receipt = assignReceiptToContact(req.params.id, contactId);
  if (!receipt) return res.status(404).json({ error: 'رسید یا مخاطب پیدا نشد' });
  notifyStateUpdated('receipt');
  return res.json({ receipt });
});

app.get('/api/analytics/calls', (req, res) => {
  const notebookId = req.query.notebookId ? String(req.query.notebookId) : undefined;
  const allowedIds=new Set(scopedState(currentUser(res)).contacts.map(c=>c.id));
  return res.json(getCallAnalytics(notebookId,allowedIds));
});

app.post('/api/contacts/import-selected',(req,res)=>{
  const user=currentUser(res);
  const scope=requireScope(user,req.body?.notebookId,req.body?.projectId || null);
  return res.json(importSelectedContacts(user,scope,req.body?.contacts));
});
app.post('/api/bundle/export',(req,res)=>{
  const scopeType=(req.body?.scopeType || 'all') as 'all'|'notebook'|'project'|'contact';
  const scopeId=req.body?.scopeId ? String(req.body.scopeId) : undefined;
  return res.json({bundle:exportScopedBundle(currentUser(res),scopeType,scopeId)});
});
app.post('/api/bundle/import',(_req,res)=>{
  // A whole imported bundle can otherwise overwrite hidden projects via guessed IDs.
  return res.status(409).json({error:'ورود فایل کامل تا زمان طراحی مهاجرت امن غیرفعال است؛ از ورود انتخابی مخاطبان استفاده کنید'});
});

app.post('/api/ai/extract', async (req, res) => {
  const text = String(req.body?.text || '');
  const localVoice = text ? parsePersianVoiceCommand(text) : null;
  const localSms = text ? parseBankSms(text) : null;

  try {
    if (process.env.POYARA_ALLOW_CLOUD_AI !== '1' || req.body?.allowCloud !== true) throw new Error('تحلیل محلی فعال است؛ ارسال ابری نیازمند انتخاب صریح است.');
    const aiResult = await extractCrmWithGemini({
      text,
      audioBase64: req.body?.audioBase64,
      audioMimeType: req.body?.audioMimeType,
      imageBase64: req.body?.imageBase64,
      imageMimeType: req.body?.imageMimeType,
      currentContactName: req.body?.currentContactName,
      notebookNames: scopedState(currentUser(res)).notebooks.map(n=>n.name),
    });
    return res.json({ source: 'gemini', extraction: aiResult, localVoice, localSms });
  } catch (err) {
    // Graceful local deterministic extraction when Gemini key isn't set or offline
    return res.json({
      source: 'local',
      warning: 'استخراج ابری انجام نشد؛ پارسر محلی اعمال شد.',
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
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({error:err.message});
    const status=(err as {status?:number})?.status;
    if(status===400 || status===413) return res.status(status).json({error:'درخواست نامعتبر یا بزرگ است'});
    return res.status(500).json({error:'خطای داخلی سرور'});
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
