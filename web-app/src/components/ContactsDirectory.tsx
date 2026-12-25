import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  Clock,
  FolderPlus,
  Lock,
  MapPin,
  Mic,
  Phone,
  Plus,
  Search,
} from 'lucide-react';
import type { Contact, Notebook, Project } from '../types/crm';
import { canWrite,type AccessMap } from '../hooks/useCrmSync';
import { SelectedContactImport } from './SelectedContactImport';
import {
  computeInteractionScore,
  evaluateCallableStatus,
  normalizePersianText,
} from '../utils/persianParser';

interface ContactsDirectoryProps {
  notebooks: Notebook[];
  projects: Project[];
  contacts: Contact[];
  activeNotebookId: string;
  activeProjectId: string;
  onSelectNotebook: (id: string) => void;
  onSelectProject: (id: string) => void;
  onOpenContact: (contact: Contact) => void;
  onStartCall: (contact: Contact) => void;
  onShowOnMap: (contact: Contact) => void;
  onOpenQuickCapture: () => void;
  actorEmail: string;
  actorName: string;
  access:AccessMap;
  isOwner:boolean;
  onRefresh: () => Promise<void>;
}

export function ContactsDirectory({
  notebooks,
  projects,
  contacts,
  activeNotebookId,
  activeProjectId,
  onSelectNotebook,
  onSelectProject,
  onOpenContact,
  onStartCall,
  onShowOnMap,
  onOpenQuickCapture,
  actorEmail,
  actorName,
  access,
  isOwner,
  onRefresh,
}: ContactsDirectoryProps) {
  const [importContacts,setImportContacts]=useState(false);
  const [feedback,setFeedback]=useState('');
  const hasWrite=Object.values(access.notebookRoles).some(canWrite)||Object.values(access.projectRoles).some(canWrite);
  const [groupByCompany, setGroupByCompany] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [transferMode, setTransferMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetNotebookId, setTargetNotebookId] = useState(notebooks[0]?.id || 'nb-building');
  const [targetProjectId, setTargetProjectId] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);

  const [showNewNotebook, setShowNewNotebook] = useState(false);
  const [newNbName, setNewNbName] = useState('');
  const [newNbPrivate, setNewNbPrivate] = useState(!isOwner);
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');

  const notebookMap = useMemo(() => new Map(notebooks.map((n) => [n.id, n])), [notebooks]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const visibleNotebooks = useMemo(
    () => notebooks.filter((n) => !n.isPrivate || n.ownerEmail === actorEmail),
    [notebooks, actorEmail]
  );

  useEffect(() => {
    if (visibleNotebooks.length > 0 && !visibleNotebooks.some((n) => n.id === targetNotebookId)) {
      setTargetNotebookId(visibleNotebooks[0].id);
    }
  }, [visibleNotebooks, targetNotebookId]);

  const activeProjects = useMemo(
    () =>
      activeNotebookId === 'all'
        ? []
        : projects.filter((p) => p.notebookId === activeNotebookId),
    [projects, activeNotebookId]
  );

  const filteredContacts = useMemo(() => {
    const q = normalizePersianText(searchQuery).toLowerCase();
    return contacts.filter((c) => {
      const nb = notebookMap.get(c.notebookId);
      if (nb?.isPrivate && nb.ownerEmail !== actorEmail) return false;
      if (activeNotebookId !== 'all' && c.notebookId !== activeNotebookId) return false;
      if (activeProjectId !== 'all' && c.projectId !== activeProjectId) return false;
      if (!q) return true;
      const haystack = normalizePersianText(
        [c.name, c.companyName, c.role, c.phone, ...c.extraPhones, c.address, c.note]
          .filter(Boolean)
          .join(' ')
      ).toLowerCase();
      return haystack.includes(q);
    });
  }, [contacts, notebookMap, actorEmail, activeNotebookId, activeProjectId, searchQuery]);

  const { activeRanked, staleRanked } = useMemo(() => {
    const scored = filteredContacts
      .map((contact) => ({ contact, meta: computeInteractionScore(contact) }))
      .sort((a, b) => {
        if (b.meta.score !== a.meta.score) return b.meta.score - a.meta.score;
        return b.contact.lastInteractionAt - a.contact.lastInteractionAt;
      });
    return {
      activeRanked: scored.filter((s) => !s.meta.isStale),
      staleRanked: scored.filter((s) => s.meta.isStale),
    };
  }, [filteredContacts]);

  const companyGroups = useMemo(() => {
    const map = new Map<string, { company: string; members: Contact[]; maxScore: number }>();
    for (const contact of filteredContacts) {
      const key = contact.companyName.trim() || 'مخاطبین مستقل';
      const score = computeInteractionScore(contact).score;
      const existing = map.get(key);
      if (existing) {
        existing.members.push(contact);
        existing.maxScore = Math.max(existing.maxScore, score);
      } else {
        map.set(key, { company: key, members: [contact], maxScore: score });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.maxScore - a.maxScore);
  }, [filteredContacts]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreateNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNbName.trim()) return;
    const res = await fetch('/api/notebooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newNbName.trim(),
        isPrivate: isOwner ? newNbPrivate : true,
        ownerEmail: actorEmail,
      }),
    });
    if (res.ok) {
      const { notebook } = (await res.json()) as { notebook: Notebook };
      setNewNbName('');
      setNewNbPrivate(!isOwner);
      setShowNewNotebook(false);
      await onRefresh();
      onSelectNotebook(notebook.id);onSelectProject('all');
    } else setFeedback((await res.json()).error||'ساخت دفترچه انجام نشد');
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim() || activeNotebookId === 'all') return;
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notebookId: activeNotebookId, name: newProjName.trim() }),
    });
    if (res.ok) {
      const { project } = (await res.json()) as { project: Project };
      setNewProjName('');
      setShowNewProject(false);
      await onRefresh();
      onSelectProject(project.id);
    } else setFeedback((await res.json()).error||'ساخت پروژه انجام نشد');
  };

  const handleBatchTransfer = async () => {
    if (!selectedIds.length || !targetNotebookId) return;
    setTransferBusy(true);
    try {
      const res = await fetch('/api/contacts/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactIds: selectedIds,
          targetNotebookId,
          targetProjectId: targetProjectId || null,
          actorEmail,
          actorName,
        }),
      });
      if (res.ok) {
        setSelectedIds([]);
        setTransferMode(false);
        await onRefresh();
      } else setFeedback((await res.json()).error||'انتقال انجام نشد');
    } finally {
      setTransferBusy(false);
    }
  };

  const renderCompactCard = (contact: Contact) => {
    const callable = evaluateCallableStatus(contact.workingHours);
    const pr = contact.projectId ? projectMap.get(contact.projectId) : null;
    const nb = notebookMap.get(contact.notebookId);
    const isChecked = selectedIds.includes(contact.id);

    return (
      <div
        key={contact.id}
        data-testid={`contact-card-${contact.id}`}
        className={`rounded-2xl bg-white p-3.5 shadow-xs ring-1 transition-colors ${
          isChecked ? 'ring-[#08685F] bg-[#D8F3E9]/25' : 'ring-[#E2E9E8] hover:ring-[#08685F]/45'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            {transferMode && (
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggleSelect(contact.id)}
                className="mt-1 h-4 w-4 accent-[#08685F]"
              />
            )}
            <button
              type="button"
              onClick={() => onOpenContact(contact)}
              data-testid={`open-profile-${contact.id}`}
              className="min-w-0 flex-1 text-right"
            >
              <div className="truncate text-sm font-bold text-[#1C3038]">
                {contact.name || 'مخاطب بدون نام'}
              </div>
              <div className="mt-0.5 truncate text-xs text-[#4F6573]">
                {[contact.companyName, contact.role, pr?.name || nb?.name].filter(Boolean).join(' · ')}
              </div>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {contact.latitude !== null && (
              <button
                type="button"
                onClick={() => onShowOnMap(contact)}
                data-testid={`map-jump-${contact.id}`}
                aria-label={`نمایش ${contact.name || 'مخاطب'} و اطرافیان روی نقشه`}
                title="نمایش موقعیت و افراد این محدوده روی نقشه"
                className="rounded-lg bg-[#D8F3E9]/70 p-1.5 text-[#08685F] hover:bg-[#D8F3E9]"
              >
                <MapPin className="h-3.5 w-3.5" />
              </button>
            )}
            {contact.phone && (
              <button
                type="button"
                onClick={() => onStartCall(contact)}
                data-testid={`call-btn-${contact.id}`}
                aria-label={`تماس با ${contact.name}`}
                className="inline-flex items-center gap-1 rounded-xl bg-[#08685F] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#06524b]"
              >
                <Phone className="h-3.5 w-3.5" />
                <span className="font-mono-num" dir="ltr">
                  {contact.phone}
                </span>
              </button>
            )}
          </div>
        </div>

        {(contact.note || contact.workingHours.enabled) && (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#E9EFF0] pt-2 text-[11px] text-[#4F6573]">
            <span className="truncate">{contact.note || 'بدون یادداشت'}</span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 ${
                callable.status === 'outside_hours'
                  ? 'text-[#CC3039]'
                  : callable.status === 'callable'
                  ? 'text-[#087866]'
                  : 'text-[#4F6573]'
              }`}
            >
              <Clock className="h-3 w-3" />
              <span>{contact.callCount} تماس</span>
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-3 pb-24">
      {/* Horizontal Compact Notebook Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => {
            onSelectNotebook('all');
            onSelectProject('all');
          }}
          data-testid="notebook-tab-all"
          className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${
            activeNotebookId === 'all'
              ? 'bg-[#1C3038] text-white'
              : 'bg-white text-[#4F6573] ring-1 ring-[#D7E0DF]'
          }`}
        >
          همه ({contacts.filter((c) => !notebookMap.get(c.notebookId)?.isPrivate || notebookMap.get(c.notebookId)?.ownerEmail === actorEmail).length})
        </button>

        {visibleNotebooks.map((nb) => {
          const active = activeNotebookId === nb.id;
          return (
            <button
              key={nb.id}
              type="button"
              onClick={() => {
                onSelectNotebook(nb.id);
                onSelectProject('all');
              }}
              data-testid={`notebook-tab-${nb.id}`}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                active
                  ? 'bg-[#08685F] text-white'
                  : 'bg-white text-[#1C3038] ring-1 ring-[#D7E0DF]'
              }`}
            >
              {nb.isPrivate && <Lock className="h-3 w-3" />}
              <span>{nb.name}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowNewNotebook((v) => !v)}
          aria-label="دفترچه جدید"
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#D8F3E9] px-2.5 py-1.5 text-xs font-bold text-[#08685F]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>دفترچه</span>
        </button>
      </div>

      {showNewNotebook && (
        <form onSubmit={handleCreateNotebook} className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2.5 ring-1 ring-[#D7E0DF]">
          <input
            type="text"
            value={newNbName}
            onChange={(e) => setNewNbName(e.target.value)}
            placeholder="نام دفترچه..."
            className="flex-1 rounded-lg border border-[#D7E0DF] px-2.5 py-1.5 text-xs"
          />
          <label className="flex items-center gap-1 text-xs text-[#4F6573]">
            <input
              type="checkbox"
              checked={isOwner ? newNbPrivate : true}
              disabled={!isOwner}
              onChange={(e) => setNewNbPrivate(e.target.checked)}
              className="accent-[#08685F]"
            />
            <span>شخصی</span>
          </label>
          <button type="submit" className="rounded-lg bg-[#08685F] px-3 py-1.5 text-xs font-semibold text-white">
            ساخت
          </button>
        </form>
      )}

      {/* Sub-projects row when inside a notebook */}
      {activeNotebookId !== 'all' && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => onSelectProject('all')}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
              activeProjectId === 'all' ? 'bg-[#1C3038] text-white' : 'bg-[#E9EFF0] text-[#4F6573]'
            }`}
          >
            همه پروژه‌ها
          </button>
          {activeProjects.map((pr) => (
            <button
              key={pr.id}
              type="button"
              onClick={() => onSelectProject(pr.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                activeProjectId === pr.id ? 'bg-[#08685F] text-white' : 'bg-white text-[#1C3038] ring-1 ring-[#D7E0DF]'
              }`}
            >
              {pr.name}
            </button>
          ))}
          <button
            type="button"
            disabled={access.notebookRoles[activeNotebookId]!=='admin'}
            onClick={() => setShowNewProject((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-dashed border-[#08685F]/50 px-2.5 py-1 text-[11px] text-[#08685F]"
          >
            <FolderPlus className="h-3 w-3" />
            <span>پروژه</span>
          </button>
        </div>
      )}

      {showNewProject && (
        <form onSubmit={handleCreateProject} className="flex gap-2 rounded-xl bg-white p-2 ring-1 ring-[#D7E0DF]">
          <input
            type="text"
            value={newProjName}
            onChange={(e) => setNewProjName(e.target.value)}
            placeholder="نام پروژه جدید..."
            className="flex-1 rounded-lg border border-[#D7E0DF] px-2.5 py-1 text-xs"
          />
          <button type="submit" className="rounded-lg bg-[#08685F] px-3 py-1 text-xs font-semibold text-white">
            ثبت
          </button>
        </form>
      )}

      {hasWrite&&<button type="button" onClick={()=>setImportContacts(true)} className="flex items-center gap-2 rounded-xl bg-[#D8F3E9] px-3 py-3 text-base font-semibold text-[#08685F]"><Plus size={20}/> وارد کردن مخاطبان انتخابی</button>}
      {feedback&&<p role="alert" className="text-sm text-[#CC3039]">{feedback}</p>}
      {importContacts&&<SelectedContactImport notebooks={notebooks} projects={projects} access={access} activeNotebookId={activeNotebookId} activeProjectId={activeProjectId} onClose={()=>setImportContacts(false)} onRefresh={onRefresh}/>}
      {/* Search + Compact Company/Transfer Toggles */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-[#4F6573]" />
          <input
            type="search"
            data-testid="directory-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو..."
            className="w-full rounded-xl bg-white py-2 pr-9 pl-3 text-xs text-[#1C3038] ring-1 ring-[#D7E0DF] focus:ring-[#08685F] focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => setGroupByCompany((v) => !v)}
          data-testid="view-company-btn"
          aria-label="گروه‌بندی شرکتی"
          className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
            groupByCompany ? 'bg-[#08685F] text-white' : 'bg-white text-[#1C3038] ring-1 ring-[#D7E0DF]'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" />
          <span>شرکتی</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTransferMode((v) => !v);
            setSelectedIds([]);
          }}
          data-testid="toggle-transfer-mode-btn"
          aria-label="انتقال بین پروژه‌ها"
          className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
            transferMode ? 'bg-[#08685F] text-white' : 'bg-white text-[#1C3038] ring-1 ring-[#D7E0DF]'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          <span>انتقال</span>
        </button>
      </div>

      {/* Batch Transfer Strip */}
      {transferMode && (
        <div
          data-testid="batch-transfer-bar"
          className="flex flex-wrap items-center gap-2 rounded-xl bg-[#D8F3E9] p-2.5 text-xs"
        >
          <span className="font-bold text-[#08685F]">{selectedIds.length} انتخاب</span>
          <select
            value={targetNotebookId}
            onChange={(e) => {
              setTargetNotebookId(e.target.value);
              setTargetProjectId('');
            }}
            className="rounded-lg bg-white px-2 py-1 text-xs"
          >
            {visibleNotebooks.map((nb) => (
              <option key={nb.id} value={nb.id}>
                {nb.name}
              </option>
            ))}
          </select>
          <select
            value={targetProjectId}
            onChange={(e) => setTargetProjectId(e.target.value)}
            className="rounded-lg bg-white px-2 py-1 text-xs"
          >
            <option value="">بدون پروژه</option>
            {projects
              .filter((p) => p.notebookId === targetNotebookId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={!selectedIds.length || transferBusy}
            onClick={handleBatchTransfer}
            className="mr-auto rounded-lg bg-[#08685F] px-3 py-1 font-semibold text-white disabled:opacity-50"
          >
            انتقال
          </button>
        </div>
      )}

      {/* Contacts List */}
      {!groupByCompany ? (
        <div className="space-y-2.5">
          {activeRanked.map(({ contact }) => renderCompactCard(contact))}

          {staleRanked.length > 0 && (
            <div data-testid="stale-contacts-section" className="pt-3">
              <div className="mb-2 text-[11px] font-semibold text-[#4F6573]">
                قدیمی‌ترها (بیش از ۳۰ روز بدون تماس)
              </div>
              <div className="space-y-2 opacity-80">
                {staleRanked.map(({ contact }) => renderCompactCard(contact))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3" data-testid="company-grouped-view">
          {companyGroups.map((grp) => (
            <div key={grp.company} className="space-y-2 rounded-2xl bg-[#E9EFF0]/70 p-3">
              <div className="flex items-center justify-between text-xs font-bold text-[#08685F]">
                <span className="flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5" />
                  {grp.company}
                </span>
                <span>{grp.members.length} نفر</span>
              </div>
              <div className="space-y-2">{grp.members.map((m) => renderCompactCard(m))}</div>
            </div>
          ))}
        </div>
      )}

      {/* Floating Voice/Quick Capture Button */}
      <button
        type="button"
        disabled={!hasWrite}
        onClick={onOpenQuickCapture}
        data-testid="fab-quick-capture"
        aria-label="ثبت سریع صوتی"
        className="fixed bottom-20 left-5 z-20 inline-flex items-center gap-2 rounded-full bg-[#CC3039] px-4 py-3.5 text-sm font-bold text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
      >
        <Mic className="h-5 w-5" />
        <span>ثبت سریع</span>
      </button>
    </div>
  );
}
