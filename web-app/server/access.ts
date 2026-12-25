import { db, listAllState, upsertContact } from './db.ts';
import { HttpError, getAccount, listAccounts, normalizeEmail, type User } from './auth.ts';
import { canonicalIranPhone } from '../src/utils/persianParser.ts';

export type Role = 'viewer' | 'editor' | 'admin';
export type ScopeType = 'notebook' | 'project';
export type Scope = { notebookId: string; projectId: string | null };
type Row = Record<string, unknown>;
const level: Record<Role,number> = { viewer:1, editor:2, admin:3 };
export function scopeRole(user: User, notebookId: string, projectId: string | null = null): Role | null {
  const nb = db.prepare('SELECT * FROM notebooks WHERE id=?').get(notebookId) as Row | undefined;
  if (!nb) return null;
  if (projectId && !db.prepare('SELECT id FROM projects WHERE id=? AND notebook_id=?').get(projectId,notebookId)) return null;
  // Private notebooks can never be seen via a team grant or owner account.
  if (Number(nb.is_private)) return normalizeEmail(nb.owner_email) === user.email ? 'admin' : null;
  if (user.role === 'owner') return 'admin';
  const n = db.prepare("SELECT role FROM scope_grants WHERE email=? AND scope_type='notebook' AND scope_id=?").get(user.email,notebookId) as {role?:Role} | undefined;
  const p = projectId ? db.prepare("SELECT role FROM scope_grants WHERE email=? AND scope_type='project' AND scope_id=?").get(user.email,projectId) as {role?:Role} | undefined : undefined;
  return [n?.role,p?.role].filter((x): x is Role => x != null).sort((a,b)=>level[b]-level[a])[0] || null;
}
export function canAccess(user: User, scope: Scope, minimum: Role='viewer') {
  const role = scopeRole(user,scope.notebookId,scope.projectId);
  return role != null && level[role] >= level[minimum];
}
export function requireScope(user: User, notebookId: string, projectId: string | null, minimum: Role='editor'): Scope {
  const scope = { notebookId:String(notebookId || ''), projectId:projectId ? String(projectId) : null };
  if (!canAccess(user,scope,minimum)) throw new HttpError(403,'دسترسی به این پروژه یا دفترچه ندارید');
  return scope;
}
export function requireProject(user: User, projectId: string, minimum: Role='editor'): Scope {
  const row = db.prepare('SELECT id,notebook_id FROM projects WHERE id=?').get(projectId) as Row | undefined;
  if (!row) throw new HttpError(404,'پروژه پیدا نشد');
  return requireScope(user,String(row.notebook_id),String(row.id),minimum);
}
function contactScope(id: string): Scope | null {
  const row = db.prepare('SELECT notebook_id,project_id FROM contacts WHERE id=?').get(id) as Row | undefined;
  return row ? { notebookId:String(row.notebook_id), projectId:row.project_id ? String(row.project_id) : null } : null;
}
export function requireContact(user: User, id: string, minimum: Role='editor'): Scope {
  const scope = contactScope(id);
  if (!scope || !canAccess(user,scope,minimum)) throw new HttpError(403,'مخاطب در محدوده دسترسی شما نیست');
  return scope;
}
export function requireFollowUp(user: User, id: string, minimum: Role='editor') {
  const row = db.prepare('SELECT contact_id FROM follow_ups WHERE id=?').get(id) as Row | undefined;
  if (!row) throw new HttpError(403,'پیگیری در محدوده دسترسی شما نیست');
  return requireContact(user,String(row.contact_id),minimum);
}
export function getReceiptScope(id: string): Scope | null {
  const row = db.prepare('SELECT contact_id,notebook_id,project_id FROM receipts WHERE id=?').get(id) as Row | undefined;
  if (!row) return null;
  return row.contact_id ? contactScope(String(row.contact_id)) : row.notebook_id ? { notebookId:String(row.notebook_id),projectId:row.project_id ? String(row.project_id) : null } : null;
}
export function requireReceipt(user: User, id: string, minimum: Role='editor'): Scope {
  const scope = getReceiptScope(id);
  if (!scope || !canAccess(user,scope,minimum)) throw new HttpError(403,'رسید در محدوده دسترسی شما نیست');
  return scope;
}
export const sameScope = (a: Scope,b: Scope) => a.notebookId === b.notebookId && a.projectId === b.projectId;

export function scopedState(user: User) {
  const state = listAllState();
  const projects = state.projects.filter(p=> canAccess(user,{notebookId:p.notebookId,projectId:p.id}));
  const projectParents = new Set(projects.map(p=>p.notebookId));
  const notebooks = state.notebooks.filter(n=>canAccess(user,{notebookId:n.id,projectId:null}) || projectParents.has(n.id));
  const contacts = state.contacts.filter(c=>canAccess(user,{notebookId:c.notebookId,projectId:c.projectId}));
  const contactIds = new Set(contacts.map(c=>c.id));
  const receipts = state.receipts.filter(r=>r.contactId ? contactIds.has(r.contactId) : !!r.notebookId && canAccess(user,{notebookId:r.notebookId,projectId:r.projectId || null}));
  return {
    notebooks, projects, contacts, receipts,
    interactions:state.interactions.filter(i=>contactIds.has(i.contactId)),
    callLogs:state.callLogs.filter(i=>contactIds.has(i.contactId)),
    followUps:state.followUps.filter(i=>contactIds.has(i.contactId)),
    members:user.role==='owner' ? listAccounts() : [user],
    access:{
      notebookRoles:Object.fromEntries(notebooks.map(n=>[n.id,scopeRole(user,n.id)])),
      projectRoles:Object.fromEntries(projects.map(p=>[p.id,scopeRole(user,p.notebookId,p.id)])),
    },
  };
}
export function exportScopedBundle(user: User, scopeType: 'all'|'notebook'|'project'|'contact', scopeId?: string) {
  const s = scopedState(user);
  if (scopeType !== 'all' && !scopeId) throw new HttpError(400,'محدوده را انتخاب کنید');
  if (!['all','notebook','project','contact'].includes(scopeType)) throw new HttpError(400,'محدوده نامعتبر');
  // Exports are restricted to the exact authorized view and never contain accounts/passwords.
  const contacts = s.contacts.filter(c=>scopeType==='all' || (scopeType==='notebook' && c.notebookId===scopeId) || (scopeType==='project' && c.projectId===scopeId) || (scopeType==='contact' && c.id===scopeId));
  const contactIds=new Set(contacts.map(c=>c.id));
  const receipts=s.receipts.filter(r=>r.contactId ? contactIds.has(r.contactId) : scopeType==='all' || (scopeType==='notebook' && r.notebookId===scopeId) || (scopeType==='project' && r.projectId===scopeId));
  const projectIds=new Set([...contacts.map(c=>c.projectId),...receipts.map(r=>r.projectId)]);
  const notebookIds=new Set([...contacts.map(c=>c.notebookId),...receipts.map(r=>r.notebookId)]);
  return { format:'poyara-bundle-v2', exportedAt:Date.now(),exportedBy:user.email,
    scopeLabel:scopeType==='all'?'محدوده مجاز شما':s.notebooks.find(n=>n.id===scopeId)?.name || s.projects.find(p=>p.id===scopeId)?.name || contacts[0]?.name || 'محدوده',
    notebooks:s.notebooks.filter(n=>notebookIds.has(n.id)),projects:s.projects.filter(p=>projectIds.has(p.id)),
    contacts,receipts,interactions:s.interactions.filter(i=>contactIds.has(i.contactId)),followUps:s.followUps.filter(i=>contactIds.has(i.contactId)) };
}
export function listGrants(user: User) {
  if (user.role !== 'owner') throw new HttpError(403,'فقط مالک تیم');
  return db.prepare('SELECT email,scope_type AS scopeType,scope_id AS scopeId,role FROM scope_grants ORDER BY email,scope_type,scope_id').all();
}
export function changeGrant(user: User, input: { email: unknown; scopeType: unknown; scopeId: unknown; role: unknown }) {
  if (user.role !== 'owner') throw new HttpError(403,'فقط مالک تیم');
  const email=normalizeEmail(input.email);
  const account=getAccount(email);
  if (!account || account.role==='owner') throw new HttpError(400,'عضو معتبر انتخاب کنید');
  const scopeType=String(input.scopeType);
  const scopeId=String(input.scopeId);
  const role=String(input.role);
  if (scopeType==='notebook') {
    const row=db.prepare('SELECT is_private FROM notebooks WHERE id=?').get(scopeId) as Row | undefined;
    if (!row || Number(row.is_private)) throw new HttpError(403,'دفترچه شخصی قابل اشتراک نیست');
  } else if (scopeType==='project') {
    const row=db.prepare('SELECT n.is_private FROM projects p JOIN notebooks n ON n.id=p.notebook_id WHERE p.id=?').get(scopeId) as Row | undefined;
    if (!row || Number(row.is_private)) throw new HttpError(403,'پروژه شخصی قابل اشتراک نیست');
  } else throw new HttpError(400,'نوع محدوده نامعتبر');
  if (role==='none') {
    db.prepare('DELETE FROM scope_grants WHERE email=? AND scope_type=? AND scope_id=?').run(email,scopeType,scopeId);
  } else {
    if (!['viewer','editor','admin'].includes(role)) throw new HttpError(400,'نقش نامعتبر');
    db.prepare('INSERT INTO scope_grants(email,scope_type,scope_id,role) VALUES (?,?,?,?) ON CONFLICT(email,scope_type,scope_id) DO UPDATE SET role=excluded.role').run(email,scopeType,scopeId,role);
  }
}
export function importSelectedContacts(user: User, scope: Scope, contacts: unknown) {
  requireScope(user,scope.notebookId,scope.projectId,'editor');
  if (!Array.isArray(contacts) || !contacts.length || contacts.length>200) throw new HttpError(400,'حداکثر ۲۰۰ مخاطب انتخاب کنید');
  // Duplicates are compared ONLY within the explicit destination (Never disclose or modify another project).
  const existing=listAllState().contacts.filter(c=>sameScope(c,scope));
  const known=new Set(existing.flatMap(c=>[c.phone,...c.extraPhones]).map(canonicalIranPhone).filter(Boolean));
  const normalized=contacts.map(c=>{
    const name=String(c?.name || '').trim().slice(0,150);
    const phone=canonicalIranPhone(String(c?.phone||''));
    return { name,phone };
  });
  let created=0,skipped=0,invalid=0;
  db.exec('BEGIN');
  try {
    for (const c of normalized) {
      if (!c.phone || !c.name) { invalid++;continue; }
      if (known.has(c.phone)) { skipped++;continue; }
      upsertContact({ notebookId:scope.notebookId,projectId:scope.projectId,name:c.name,phone:c.phone,actorEmail:user.email,actorName:user.name });
      known.add(c.phone);created++;
    }
    db.exec('COMMIT');
  } catch(e) { db.exec('ROLLBACK');throw e; }
  return {created,skipped,invalid};
}
