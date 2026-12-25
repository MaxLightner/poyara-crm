import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  CallAnalyticsSummary,
  CallLog,
  Contact,
  FollowUp,
  InteractionLog,
  Notebook,
  PoyaraBundle,
  Project,
  ReceiptItem,
  TeamMember,
  WorkingHours,
} from '../src/types/crm.ts';
import { canonicalIranPhone, PERSIAN_WEEKDAYS } from '../src/utils/persianParser.ts';

const DATA_DIR = path.resolve(process.env.POYARA_DATA_DIR || path.join(process.cwd(), 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'poyara.db');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS team_members (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'همکار تیم',
    last_seen_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notebooks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#0F6E64',
    is_private INTEGER NOT NULL DEFAULT 0,
    owner_email TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    sync_id TEXT NOT NULL UNIQUE,
    team_id TEXT NOT NULL DEFAULT 'poyara-main',
    notebook_id TEXT NOT NULL,
    project_id TEXT,
    company_name TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    extra_phones_json TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    latitude REAL,
    longitude REAL,
    location_source TEXT,
    working_hours_json TEXT NOT NULL,
    is_incomplete INTEGER NOT NULL DEFAULT 0,
    interaction_count INTEGER NOT NULL DEFAULT 1,
    total_call_seconds INTEGER NOT NULL DEFAULT 0,
    call_count INTEGER NOT NULL DEFAULT 0,
    receipt_count INTEGER NOT NULL DEFAULT 0,
    last_interaction_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS interactions (
    id TEXT PRIMARY KEY,
    contact_id TEXT NOT NULL,
    author_email TEXT NOT NULL DEFAULT '',
    author_name TEXT NOT NULL DEFAULT 'همکار',
    type TEXT NOT NULL DEFAULT 'note',
    summary TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS call_logs (
    id TEXT PRIMARY KEY,
    contact_id TEXT NOT NULL,
    member_email TEXT NOT NULL DEFAULT '',
    member_name TEXT NOT NULL DEFAULT 'همکار',
    direction TEXT NOT NULL DEFAULT 'outgoing',
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    outcome TEXT NOT NULL DEFAULT '',
    started_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS follow_ups (
    id TEXT PRIMARY KEY,
    contact_id TEXT NOT NULL,
    title TEXT NOT NULL,
    due_at INTEGER NOT NULL,
    remind_days_before INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    outcome_note TEXT NOT NULL DEFAULT '',
    assigned_to TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS receipts (
    id TEXT PRIMARY KEY,
    contact_id TEXT,
    notebook_id TEXT,
    project_id TEXT,
    kind TEXT NOT NULL DEFAULT 'sms_receipt',
    title TEXT NOT NULL DEFAULT '',
    amount_toman INTEGER,
    direction TEXT NOT NULL DEFAULT 'نامشخص',
    tracking_code TEXT NOT NULL DEFAULT '',
    bank_name TEXT NOT NULL DEFAULT '',
    card_last4 TEXT NOT NULL DEFAULT '',
    raw_text TEXT NOT NULL DEFAULT '',
    file_data_url TEXT,
    receipt_date_text TEXT NOT NULL DEFAULT '',
    uploaded_by TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
`);

// Additive schema upgrade for the empty/local preview database. No live data is imported.
if (!(db.prepare('PRAGMA table_info(receipts)').all() as Array<{name:string}>).some(c=>c.name==='project_id')) {
  db.exec('ALTER TABLE receipts ADD COLUMN project_id TEXT');
}

const DEFAULT_WORKING_HOURS: WorkingHours = {
  enabled: false,
  startTime: '09:00',
  endTime: '18:00',
  workDays: [0, 1, 2, 3, 4, 5],
};

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToNotebook(row: Record<string, unknown>): Notebook {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: String(row.description || ''),
    color: String(row.color || '#0F6E64'),
    isPrivate: Number(row.is_private) === 1,
    ownerEmail: String(row.owner_email || ''),
    sortOrder: Number(row.sort_order || 0),
    createdAt: Number(row.created_at),
  };
}

function rowToProject(row: Record<string, unknown>): Project {
  return {
    id: String(row.id),
    notebookId: String(row.notebook_id),
    name: String(row.name),
    status: (String(row.status || 'active') as Project['status']),
    createdAt: Number(row.created_at),
  };
}

function rowToContact(row: Record<string, unknown>): Contact {
  return {
    id: String(row.id),
    syncId: String(row.sync_id),
    teamId: String(row.team_id || 'poyara-main'),
    notebookId: String(row.notebook_id),
    projectId: row.project_id ? String(row.project_id) : null,
    companyName: String(row.company_name || ''),
    name: String(row.name || ''),
    role: String(row.role || ''),
    phone: String(row.phone || ''),
    extraPhones: safeJsonParse<string[]>(row.extra_phones_json as string, []),
    note: String(row.note || ''),
    address: String(row.address || ''),
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    locationSource: row.location_source ? String(row.location_source) : null,
    workingHours: safeJsonParse<WorkingHours>(row.working_hours_json as string, DEFAULT_WORKING_HOURS),
    isIncomplete: Number(row.is_incomplete) === 1,
    interactionCount: Number(row.interaction_count || 1),
    totalCallSeconds: Number(row.total_call_seconds || 0),
    callCount: Number(row.call_count || 0),
    receiptCount: Number(row.receipt_count || 0),
    lastInteractionAt: Number(row.last_interaction_at),
    createdBy: String(row.created_by || ''),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function rowToInteraction(row: Record<string, unknown>): InteractionLog {
  return {
    id: String(row.id),
    contactId: String(row.contact_id),
    authorEmail: String(row.author_email || ''),
    authorName: String(row.author_name || ''),
    type: String(row.type || 'note') as InteractionLog['type'],
    summary: String(row.summary || ''),
    createdAt: Number(row.created_at),
  };
}

function rowToCallLog(row: Record<string, unknown>): CallLog {
  return {
    id: String(row.id),
    contactId: String(row.contact_id),
    memberEmail: String(row.member_email || ''),
    memberName: String(row.member_name || ''),
    direction: (String(row.direction || 'outgoing') as CallLog['direction']),
    durationSeconds: Number(row.duration_seconds || 0),
    outcome: String(row.outcome || ''),
    startedAt: Number(row.started_at),
  };
}

function rowToFollowUp(row: Record<string, unknown>): FollowUp {
  return {
    id: String(row.id),
    contactId: String(row.contact_id),
    title: String(row.title),
    dueAt: Number(row.due_at),
    remindDaysBefore: Number(row.remind_days_before || 0),
    status: String(row.status || 'pending') as FollowUp['status'],
    outcomeNote: String(row.outcome_note || ''),
    assignedTo: String(row.assigned_to || ''),
    createdAt: Number(row.created_at),
  };
}

function rowToReceipt(row: Record<string, unknown>): ReceiptItem {
  return {
    id: String(row.id),
    contactId: row.contact_id ? String(row.contact_id) : null,
    notebookId: row.notebook_id ? String(row.notebook_id) : null,
    projectId: row.project_id ? String(row.project_id) : null,
    kind: String(row.kind || 'sms_receipt') as ReceiptItem['kind'],
    title: String(row.title || ''),
    amountToman: row.amount_toman !== null && row.amount_toman !== undefined ? Number(row.amount_toman) : null,
    direction: String(row.direction || 'نامشخص') as ReceiptItem['direction'],
    trackingCode: String(row.tracking_code || ''),
    bankName: String(row.bank_name || ''),
    cardLast4: String(row.card_last4 || ''),
    rawText: String(row.raw_text || ''),
    fileDataUrl: row.file_data_url ? String(row.file_data_url) : null,
    receiptDateText: String(row.receipt_date_text || ''),
    uploadedBy: String(row.uploaded_by || ''),
    createdAt: Number(row.created_at),
  };
}

function seedIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM notebooks').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const now = Date.now();
  const add = db.prepare(
    'INSERT INTO notebooks (id, name, slug, description, color, is_private, owner_email, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  add.run('nb-building', 'ساختمان و اجرا', 'building', '', '#0F6E64', 0, '', 1, now);
  add.run('nb-furniture', 'مبلمان و چوب', 'furniture', '', '#B45309', 0, '', 2, now);
  add.run('nb-cabinet', 'کابینت و دکوراسیون', 'cabinet', '', '#1D4ED8', 0, '', 3, now);

}

seedIfEmpty();

export function listAllState() {
  const notebooks = (db.prepare('SELECT * FROM notebooks ORDER BY sort_order ASC, created_at ASC').all() as Record<string, unknown>[]).map(rowToNotebook);
  const projects = (db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(rowToProject);
  const contacts = (db.prepare('SELECT * FROM contacts ORDER BY last_interaction_at DESC').all() as Record<string, unknown>[]).map(rowToContact);
  const interactions = (db.prepare('SELECT * FROM interactions ORDER BY created_at DESC LIMIT 500').all() as Record<string, unknown>[]).map(rowToInteraction);
  const callLogs = (db.prepare('SELECT * FROM call_logs ORDER BY started_at DESC LIMIT 500').all() as Record<string, unknown>[]).map(rowToCallLog);
  const followUps = (db.prepare('SELECT * FROM follow_ups ORDER BY due_at ASC').all() as Record<string, unknown>[]).map(rowToFollowUp);
  const receipts = (db.prepare('SELECT * FROM receipts ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(rowToReceipt);
  const members = (db.prepare('SELECT * FROM team_members ORDER BY last_seen_at DESC').all() as Record<string, unknown>[]).map(
    (r): TeamMember => ({
      email: String(r.email),
      name: String(r.name),
      role: String(r.role),
      lastSeenAt: Number(r.last_seen_at),
    })
  );
  return { notebooks, projects, contacts, interactions, callLogs, followUps, receipts, members };
}

export function upsertMember(email: string, name: string, role = 'همکار تیم'): TeamMember {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim() || cleanEmail.split('@')[0];
  const now = Date.now();
  db.prepare(`
    INSERT INTO team_members (email, name, role, last_seen_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET name=excluded.name, last_seen_at=excluded.last_seen_at
  `).run(cleanEmail, cleanName, role, now);
  return { email: cleanEmail, name: cleanName, role, lastSeenAt: now };
}

export function createNotebook(input: { name: string; description?: string; color?: string; isPrivate?: boolean; ownerEmail?: string }): Notebook {
  const id = 'nb-' + crypto.randomUUID().slice(0, 8);
  const now = Date.now();
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM notebooks').get() as { m: number }).m;
  const slug = input.name.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 32) || id;
  db.prepare(
    'INSERT INTO notebooks (id, name, slug, description, color, is_private, owner_email, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, input.name.trim(), slug, (input.description || '').trim(), input.color || '#0F6E64', input.isPrivate ? 1 : 0, (input.ownerEmail || '').toLowerCase(), maxOrder + 1, now);
  return rowToNotebook(db.prepare('SELECT * FROM notebooks WHERE id=?').get(id) as Record<string, unknown>);
}

export function createProject(input: { notebookId: string; name: string }): Project {
  const id = 'proj-' + crypto.randomUUID().slice(0, 8);
  const now = Date.now();
  db.prepare('INSERT INTO projects (id, notebook_id, name, status, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    input.notebookId,
    input.name.trim(),
    'active',
    now
  );
  return rowToProject(db.prepare('SELECT * FROM projects WHERE id=?').get(id) as Record<string, unknown>);
}

export function updateProjectStatus(id: string, status: Project['status']): Project | null {
  db.prepare('UPDATE projects SET status=? WHERE id=?').run(status, id);
  const row = db.prepare('SELECT * FROM projects WHERE id=?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToProject(row) : null;
}

export function upsertContact(
  input: Partial<Contact> & { id?: string; actorEmail?: string; actorName?: string; interactionSummary?: string }
): Contact {
  const now = Date.now();
  const existing = input.id
    ? (db.prepare('SELECT * FROM contacts WHERE id=?').get(input.id) as Record<string, unknown> | undefined)
    : undefined;

  const id = existing ? String(existing.id) : 'c-' + crypto.randomUUID().slice(0, 10);
  const syncId = existing ? String(existing.sync_id) : input.syncId || crypto.randomUUID();

  const requestedNb = input.notebookId || (existing ? String(existing.notebook_id) : '');
  const nbExists = db.prepare('SELECT id FROM notebooks WHERE id=?').get(requestedNb) as { id: string } | undefined;
  if (!nbExists) throw new Error('دفترچه نامعتبر');
  const notebookId = nbExists.id;

  const projectId = input.projectId !== undefined ? input.projectId : existing?.project_id ? String(existing.project_id) : null;

  if (projectId && !db.prepare('SELECT id FROM projects WHERE id=? AND notebook_id=?').get(projectId,notebookId)) throw new Error('پروژه نامعتبر');

  const cleanPhone = input.phone !== undefined ? (canonicalIranPhone(input.phone) || input.phone.trim()) : String(existing?.phone || '');
  const cleanName = input.name !== undefined ? input.name.trim() : String(existing?.name || '');
  const cleanCompany = input.companyName !== undefined ? input.companyName.trim() : String(existing?.company_name || '');
  const cleanRole = input.role !== undefined ? input.role.trim() : String(existing?.role || '');
  const cleanNote = input.note !== undefined ? input.note : String(existing?.note || '');
  const cleanAddress = input.address !== undefined ? input.address.trim() : String(existing?.address || '');
  const extraPhones = input.extraPhones !== undefined
    ? Array.from(new Set(input.extraPhones.map((p) => canonicalIranPhone(p) || p.trim()).filter((p) => p && p !== cleanPhone)))
    : safeJsonParse<string[]>(existing?.extra_phones_json as string, []);

  const latitude = input.latitude !== undefined ? input.latitude : (existing?.latitude !== null && existing?.latitude !== undefined ? Number(existing.latitude) : null);
  const longitude = input.longitude !== undefined ? input.longitude : (existing?.longitude !== null && existing?.longitude !== undefined ? Number(existing.longitude) : null);
  const locationSource = input.locationSource !== undefined ? input.locationSource : (existing?.location_source ? String(existing.location_source) : null);

  const workingHours = input.workingHours !== undefined
    ? input.workingHours
    : safeJsonParse<WorkingHours>(existing?.working_hours_json as string, DEFAULT_WORKING_HOURS);

  const isIncomplete = !cleanName || !cleanPhone ? 1 : 0;

  if (existing) {
    db.prepare(`
      UPDATE contacts SET
        notebook_id=?, project_id=?, company_name=?, name=?, role=?, phone=?, extra_phones_json=?,
        note=?, address=?, latitude=?, longitude=?, location_source=?, working_hours_json=?,
        is_incomplete=?, interaction_count=interaction_count+1, last_interaction_at=?, updated_at=?
      WHERE id=?
    `).run(
      notebookId, projectId, cleanCompany, cleanName, cleanRole, cleanPhone, JSON.stringify(extraPhones),
      cleanNote, cleanAddress, latitude, longitude, locationSource, JSON.stringify(workingHours),
      isIncomplete, now, now, id
    );
    db.prepare('UPDATE receipts SET notebook_id=?, project_id=? WHERE contact_id=?').run(notebookId,projectId,id);
  } else {
    db.prepare(`
      INSERT INTO contacts (
        id, sync_id, team_id, notebook_id, project_id, company_name, name, role,
        phone, extra_phones_json, note, address, latitude, longitude, location_source,
        working_hours_json, is_incomplete, interaction_count, total_call_seconds,
        call_count, receipt_count, last_interaction_at, created_by, created_at, updated_at
      ) VALUES (?, ?, 'poyara-main', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?, ?, ?)
    `).run(
      id, syncId, notebookId, projectId, cleanCompany, cleanName, cleanRole, cleanPhone,
      JSON.stringify(extraPhones), cleanNote, cleanAddress, latitude, longitude, locationSource,
      JSON.stringify(workingHours), isIncomplete, now, input.actorEmail || 'demo@example.invalid', now, now
    );
  }

  const summary = input.interactionSummary?.trim();
  if (summary) {
    db.prepare(
      'INSERT INTO interactions (id, contact_id, author_email, author_name, type, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('int-' + crypto.randomUUID().slice(0, 10), id, input.actorEmail || '', input.actorName || 'همکار', 'note', summary, now);
  }

  // Inherit location to same-company teammates lacking coordinates
  if (cleanCompany && latitude !== null && longitude !== null) {
    db.prepare(
      'UPDATE contacts SET latitude=?, longitude=?, location_source=? WHERE company_name=? AND notebook_id=? AND project_id IS ? AND latitude IS NULL AND longitude IS NULL'
    ).run(latitude, longitude, 'inherited', cleanCompany,notebookId,projectId);
  }

  return rowToContact(db.prepare('SELECT * FROM contacts WHERE id=?').get(id) as Record<string, unknown>);
}

export function deleteContact(id: string) {
  db.prepare('DELETE FROM interactions WHERE contact_id=?').run(id);
  db.prepare('DELETE FROM call_logs WHERE contact_id=?').run(id);
  db.prepare('DELETE FROM follow_ups WHERE contact_id=?').run(id);
  db.prepare('DELETE FROM receipts WHERE contact_id=?').run(id);
  db.prepare('DELETE FROM contacts WHERE id=?').run(id);
}

export function addInteraction(input: {
  contactId: string;
  authorEmail?: string;
  authorName?: string;
  type: InteractionLog['type'];
  summary: string;
}): InteractionLog {
  const id = 'int-' + crypto.randomUUID().slice(0, 10);
  const now = Date.now();
  db.prepare(
    'INSERT INTO interactions (id, contact_id, author_email, author_name, type, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, input.contactId, input.authorEmail || '', input.authorName || 'همکار', input.type, input.summary.trim(), now);
  db.prepare('UPDATE contacts SET interaction_count=interaction_count+1, last_interaction_at=?, updated_at=? WHERE id=?').run(
    now,
    now,
    input.contactId
  );
  return rowToInteraction(db.prepare('SELECT * FROM interactions WHERE id=?').get(id) as Record<string, unknown>);
}

export function logCall(input: {
  contactId: string;
  memberEmail?: string;
  memberName?: string;
  direction: 'outgoing' | 'incoming';
  durationSeconds: number;
  outcome?: string;
}): { callLog: CallLog; contact: Contact } {
  const id = 'cl-' + crypto.randomUUID().slice(0, 10);
  const now = Date.now();
  const secs = Math.max(1, Math.round(input.durationSeconds || 0));
  db.prepare(
    'INSERT INTO call_logs (id, contact_id, member_email, member_name, direction, duration_seconds, outcome, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, input.contactId, input.memberEmail || '', input.memberName || 'همکار', input.direction, secs, (input.outcome || '').trim(), now);

  db.prepare(`
    UPDATE contacts SET
      call_count = call_count + 1,
      total_call_seconds = total_call_seconds + ?,
      interaction_count = interaction_count + 1,
      last_interaction_at = ?,
      updated_at = ?
    WHERE id = ?
  `).run(secs, now, now, input.contactId);

  if (input.outcome?.trim()) {
    addInteraction({
      contactId: input.contactId,
      authorEmail: input.memberEmail,
      authorName: input.memberName,
      type: 'call',
      summary: `تماس ${Math.max(1, Math.round(secs / 60))} دقیقه‌ای: ${input.outcome.trim()}`,
    });
  }

  return {
    callLog: rowToCallLog(db.prepare('SELECT * FROM call_logs WHERE id=?').get(id) as Record<string, unknown>),
    contact: rowToContact(db.prepare('SELECT * FROM contacts WHERE id=?').get(input.contactId) as Record<string, unknown>),
  };
}

export function createFollowUp(input: {
  contactId: string;
  title: string;
  dueAt: number;
  remindDaysBefore?: number;
  assignedTo?: string;
}): FollowUp {
  const id = 'fu-' + crypto.randomUUID().slice(0, 10);
  const now = Date.now();
  db.prepare(
    'INSERT INTO follow_ups (id, contact_id, title, due_at, remind_days_before, status, outcome_note, assigned_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, input.contactId, input.title.trim(), input.dueAt, input.remindDaysBefore ?? 0, 'pending', '', input.assignedTo || '', now);
  db.prepare('UPDATE contacts SET interaction_count=interaction_count+1, last_interaction_at=? WHERE id=?').run(now, input.contactId);
  return rowToFollowUp(db.prepare('SELECT * FROM follow_ups WHERE id=?').get(id) as Record<string, unknown>);
}

export function updateFollowUpStatus(id: string, status: FollowUp['status'], outcomeNote = ''): FollowUp | null {
  db.prepare('UPDATE follow_ups SET status=?, outcome_note=? WHERE id=?').run(status, outcomeNote, id);
  const row = db.prepare('SELECT * FROM follow_ups WHERE id=?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToFollowUp(row) : null;
}

export function deleteFollowUp(id: string) {
  db.prepare('DELETE FROM follow_ups WHERE id=?').run(id);
}

export function createReceipt(input: {
  contactId?: string | null;
  notebookId?: string | null;
  projectId?: string | null;
  kind: ReceiptItem['kind'];
  title: string;
  amountToman?: number | null;
  direction?: ReceiptItem['direction'];
  trackingCode?: string;
  bankName?: string;
  cardLast4?: string;
  rawText?: string;
  fileDataUrl?: string | null;
  receiptDateText?: string;
  uploadedBy?: string;
}): ReceiptItem {
  const id = 'rc-' + crypto.randomUUID().slice(0, 10);
  const now = Date.now();
  db.prepare(`
    INSERT INTO receipts (
      id, contact_id, notebook_id, project_id, kind, title, amount_toman, direction,
      tracking_code, bank_name, card_last4, raw_text, file_data_url,
      receipt_date_text, uploaded_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.contactId || null,
    input.notebookId || null,
    input.projectId || null,
    input.kind,
    input.title.trim() || 'سند / رسید پرداخت',
    input.amountToman ?? null,
    input.direction || 'نامشخص',
    input.trackingCode || '',
    input.bankName || '',
    input.cardLast4 || '',
    input.rawText || '',
    input.fileDataUrl || null,
    input.receiptDateText || '',
    input.uploadedBy || 'همکار',
    now
  );

  if (input.contactId) {
    db.prepare(
      'UPDATE contacts SET receipt_count=receipt_count+1, interaction_count=interaction_count+1, last_interaction_at=?, updated_at=? WHERE id=?'
    ).run(now, now, input.contactId);
  }
  return rowToReceipt(db.prepare('SELECT * FROM receipts WHERE id=?').get(id) as Record<string, unknown>);
}

export function assignReceiptToContact(receiptId: string, contactId: string): ReceiptItem | null {
  const contact = db.prepare('SELECT * FROM contacts WHERE id=?').get(contactId) as Record<string, unknown> | undefined;
  const current = db.prepare('SELECT * FROM receipts WHERE id=?').get(receiptId) as Record<string, unknown> | undefined;
  if (!contact || !current) return null;

  const previousContactId = current.contact_id ? String(current.contact_id) : null;
  if (previousContactId === contactId) {
    return rowToReceipt(current);
  }

  db.prepare('UPDATE receipts SET contact_id=?, notebook_id=?, project_id=? WHERE id=?').run(contactId, String(contact.notebook_id), contact.project_id ? String(contact.project_id) : null, receiptId);
  const now = Date.now();
  if (previousContactId) {
    db.prepare('UPDATE contacts SET receipt_count=MAX(0, receipt_count-1) WHERE id=?').run(previousContactId);
  }
  db.prepare('UPDATE contacts SET receipt_count=receipt_count+1, last_interaction_at=? WHERE id=?').run(now, contactId);
  const row = db.prepare('SELECT * FROM receipts WHERE id=?').get(receiptId) as Record<string, unknown> | undefined;
  return row ? rowToReceipt(row) : null;
}

export function transferContacts(input: {
  contactIds: string[];
  targetNotebookId: string;
  targetProjectId: string | null;
  actorEmail?: string;
  actorName?: string;
}): Contact[] {
  const now = Date.now();
  const nb = db.prepare('SELECT name FROM notebooks WHERE id=?').get(input.targetNotebookId) as { name: string } | undefined;
  const proj = input.targetProjectId
    ? (db.prepare('SELECT name FROM projects WHERE id=?').get(input.targetProjectId) as { name: string } | undefined)
    : undefined;
  const label = [nb?.name, proj?.name].filter(Boolean).join(' / ') || 'دسته جدید';

  db.exec('BEGIN');
  try {
    const updateStmt = db.prepare('UPDATE contacts SET notebook_id=?, project_id=?, updated_at=? WHERE id=?');
    for (const cid of input.contactIds) {
      updateStmt.run(input.targetNotebookId, input.targetProjectId, now, cid);
      db.prepare('UPDATE receipts SET notebook_id=?, project_id=? WHERE contact_id=?').run(input.targetNotebookId,input.targetProjectId,cid);
      addInteraction({
        contactId: cid,
        authorEmail: input.actorEmail,
        authorName: input.actorName,
        type: 'transfer',
        summary: `انتقال گروهی به «${label}»`,
      });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return input.contactIds
    .map((id) => db.prepare('SELECT * FROM contacts WHERE id=?').get(id) as Record<string, unknown> | undefined)
    .filter((r): r is Record<string, unknown> => Boolean(r))
    .map(rowToContact);
}

export function getCallAnalytics(notebookId?: string, allowedContactIds?: Set<string>): CallAnalyticsSummary {
  let rows = notebookId
    ? (db.prepare(`
        SELECT cl.*, c.name as contact_name, c.company_name, c.phone
        FROM call_logs cl
        JOIN contacts c ON c.id = cl.contact_id
        WHERE c.notebook_id = ?
        ORDER BY cl.started_at DESC
      `).all(notebookId) as Record<string, unknown>[])
    : (db.prepare(`
        SELECT cl.*, c.name as contact_name, c.company_name, c.phone
        FROM call_logs cl
        JOIN contacts c ON c.id = cl.contact_id
        ORDER BY cl.started_at DESC
      `).all() as Record<string, unknown>[]);

  if (allowedContactIds) rows = rows.filter(r=>allowedContactIds.has(String(r.contact_id)));
  const byContact = new Map<
    string,
    { contactId: string; name: string; companyName: string; phone: string; callCount: number; totalSeconds: number; lastCallAt: number }
  >();
  const weekdayMap = new Map<number, { calls: number; seconds: number }>();
  const hourMap = new Map<number, number>();
  for (let d = 0; d < 7; d++) weekdayMap.set(d, { calls: 0, seconds: 0 });
  for (let h = 0; h < 24; h++) hourMap.set(h, 0);

  let totalSeconds = 0;
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    weekday: 'short',
    hour: '2-digit',
    hour12: false,
  });
  const dayMap: Record<string, number> = { Sat: 0, Sun: 1, Mon: 2, Tue: 3, Wed: 4, Thu: 5, Fri: 6 };

  for (const r of rows) {
    const cid = String(r.contact_id);
    const secs = Number(r.duration_seconds || 0);
    const startedAt = Number(r.started_at);
    totalSeconds += secs;

    const prev = byContact.get(cid) || {
      contactId: cid,
      name: String(r.contact_name || 'بدون نام'),
      companyName: String(r.company_name || ''),
      phone: String(r.phone || ''),
      callCount: 0,
      totalSeconds: 0,
      lastCallAt: 0,
    };
    prev.callCount += 1;
    prev.totalSeconds += secs;
    prev.lastCallAt = Math.max(prev.lastCallAt, startedAt);
    byContact.set(cid, prev);

    const parts = fmt.formatToParts(new Date(startedAt));
    const wd = dayMap[parts.find((p) => p.type === 'weekday')?.value || 'Sat'] ?? 0;
    const hr = Number(parts.find((p) => p.type === 'hour')?.value || '12') % 24;
    const wdStat = weekdayMap.get(wd)!;
    wdStat.calls += 1;
    wdStat.seconds += secs;
    hourMap.set(hr, (hourMap.get(hr) || 0) + 1);
  }

  return {
    totalCalls: rows.length,
    totalMinutes: Math.round(totalSeconds / 60),
    topContacts: Array.from(byContact.values())
      .map((item) => ({
        contactId: item.contactId,
        name: item.name,
        companyName: item.companyName,
        phone: item.phone,
        callCount: item.callCount,
        totalMinutes: Math.max(1, Math.round(item.totalSeconds / 60)),
        lastCallAt: item.lastCallAt,
      }))
      .sort((a, b) => b.totalMinutes - a.totalMinutes || b.callCount - a.callCount),
    byWeekday: PERSIAN_WEEKDAYS.map((dayName, dayIndex) => {
      const s = weekdayMap.get(dayIndex)!;
      return { dayIndex, dayName, calls: s.calls, minutes: Math.round(s.seconds / 60) };
    }),
    byHour: Array.from(hourMap.entries()).map(([hour, calls]) => ({ hour, calls })),
  };
}

export function exportBundle(input: { scopeType: 'all' | 'notebook' | 'project' | 'contact'; scopeId?: string; actorEmail: string }): PoyaraBundle {
  const state = listAllState();
  let contacts = state.contacts;
  let scopeLabel = 'کل دفترچه‌ها';

  if (input.scopeType === 'notebook' && input.scopeId) {
    contacts = contacts.filter((c) => c.notebookId === input.scopeId);
    scopeLabel = state.notebooks.find((n) => n.id === input.scopeId)?.name || 'دفترچه';
  } else if (input.scopeType === 'project' && input.scopeId) {
    contacts = contacts.filter((c) => c.projectId === input.scopeId);
    scopeLabel = state.projects.find((p) => p.id === input.scopeId)?.name || 'پروژه';
  } else if (input.scopeType === 'contact' && input.scopeId) {
    contacts = contacts.filter((c) => c.id === input.scopeId);
    scopeLabel = contacts[0]?.name || 'مخاطب';
  }

  const contactIds = new Set(contacts.map((c) => c.id));
  const notebookIds = new Set(contacts.map((c) => c.notebookId));
  const projectIds = new Set(contacts.map((c) => c.projectId).filter((v): v is string => Boolean(v)));

  return {
    format: 'poyara-bundle-v2',
    exportedAt: Date.now(),
    exportedBy: input.actorEmail,
    scopeLabel,
    notebooks: state.notebooks.filter((n) => notebookIds.has(n.id)),
    projects: state.projects.filter((p) => projectIds.has(p.id)),
    contacts,
    interactions: state.interactions.filter((i) => contactIds.has(i.contactId)),
    followUps: state.followUps.filter((f) => contactIds.has(f.contactId)),
    receipts: state.receipts.filter((r) => r.contactId && contactIds.has(r.contactId)),
  };
}

export function importBundle(bundle: PoyaraBundle, actorEmail: string, actorName: string): { created: number; merged: number; receiptsAdded: number } {
  if (bundle?.format !== 'poyara-bundle-v2' || !Array.isArray(bundle.contacts)) {
    throw new Error('فرمت فایل پویارا معتبر نیست');
  }
  let created = 0;
  let merged = 0;
  let receiptsAdded = 0;
  const now = Date.now();

  const existingNotebooks = listAllState().notebooks;
  const nbMap = new Map<string, string>();
  for (const nb of bundle.notebooks || []) {
    const match = existingNotebooks.find((n) => n.id === nb.id || n.name === nb.name);
    if (match) nbMap.set(nb.id, match.id);
    else {
      const createdNb = createNotebook({ name: nb.name, description: nb.description, color: nb.color, isPrivate: false, ownerEmail: actorEmail });
      nbMap.set(nb.id, createdNb.id);
    }
  }

  const existingProjects = listAllState().projects;
  const projMap = new Map<string, string>();
  for (const pr of bundle.projects || []) {
    const mappedNb = nbMap.get(pr.notebookId) || existingNotebooks[0]?.id || 'nb-building';
    const match = existingProjects.find((p) => p.id === pr.id || (p.name === pr.name && p.notebookId === mappedNb));
    if (match) projMap.set(pr.id, match.id);
    else {
      const createdProj = createProject({ notebookId: mappedNb, name: pr.name });
      projMap.set(pr.id, createdProj.id);
    }
  }

  const contactIdMap = new Map<string, string>();
  const allCurrent = listAllState().contacts;

  for (const incoming of bundle.contacts) {
    const normPhone = canonicalIranPhone(incoming.phone) || incoming.phone;
    const match = allCurrent.find(
      (c) => c.syncId === incoming.syncId || (normPhone && (canonicalIranPhone(c.phone) === normPhone || c.extraPhones.includes(normPhone)))
    );
    const targetNb = nbMap.get(incoming.notebookId) || existingNotebooks[0]?.id || 'nb-building';
    const targetProj = incoming.projectId ? projMap.get(incoming.projectId) || null : null;

    if (match) {
      merged++;
      contactIdMap.set(incoming.id, match.id);
      const mergedNote = incoming.note && !match.note.includes(incoming.note)
        ? [match.note, incoming.note].filter(Boolean).join('\n\n')
        : match.note;
      upsertContact({
        id: match.id,
        name: match.name || incoming.name,
        companyName: match.companyName || incoming.companyName,
        role: match.role || incoming.role,
        phone: match.phone || normPhone,
        extraPhones: Array.from(new Set([...match.extraPhones, ...(incoming.extraPhones || []), ...(normPhone && normPhone !== match.phone ? [normPhone] : [])])),
        note: mergedNote,
        address: match.address || incoming.address,
        latitude: match.latitude ?? incoming.latitude,
        longitude: match.longitude ?? incoming.longitude,
        actorEmail,
        actorName,
      });
    } else {
      created++;
      const saved = upsertContact({
        syncId: incoming.syncId,
        notebookId: targetNb,
        projectId: targetProj,
        companyName: incoming.companyName,
        name: incoming.name,
        role: incoming.role,
        phone: normPhone,
        extraPhones: incoming.extraPhones,
        note: incoming.note,
        address: incoming.address,
        latitude: incoming.latitude,
        longitude: incoming.longitude,
        locationSource: incoming.locationSource,
        workingHours: incoming.workingHours,
        actorEmail,
        actorName,
      });
      contactIdMap.set(incoming.id, saved.id);
      addInteraction({
        contactId: saved.id,
        authorEmail: actorEmail,
        authorName: actorName,
        type: 'system',
        summary: `دریافت‌شده از فایل اشتراک‌گذاری (${bundle.scopeLabel})`,
      });
    }
  }

  for (const rc of bundle.receipts || []) {
    const targetCid = rc.contactId ? contactIdMap.get(rc.contactId) || null : null;
    if (!targetCid) continue;
    const dup = db.prepare('SELECT id FROM receipts WHERE contact_id=? AND tracking_code=? AND tracking_code != ""').get(targetCid, rc.trackingCode);
    if (dup) continue;
    createReceipt({
      contactId: targetCid,
      kind: rc.kind,
      title: rc.title,
      amountToman: rc.amountToman,
      direction: rc.direction,
      trackingCode: rc.trackingCode,
      bankName: rc.bankName,
      cardLast4: rc.cardLast4,
      rawText: rc.rawText,
      fileDataUrl: rc.fileDataUrl,
      receiptDateText: rc.receiptDateText,
      uploadedBy: rc.uploadedBy || actorName,
    });
    receiptsAdded++;
  }

  for (const fu of bundle.followUps || []) {
    const targetCid = contactIdMap.get(fu.contactId);
    if (!targetCid || fu.dueAt <= now) continue;
    createFollowUp({
      contactId: targetCid,
      title: fu.title,
      dueAt: fu.dueAt,
      remindDaysBefore: fu.remindDaysBefore,
      assignedTo: actorEmail,
    });
  }

  return { created, merged, receiptsAdded };
}
