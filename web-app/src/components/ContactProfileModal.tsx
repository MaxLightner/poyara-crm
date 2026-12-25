import { useState } from 'react';
import {
  Clock,
  CreditCard,
  Download,
  FileImage,
  MapPin,
  Phone,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Contact,
  FollowUp,
  InteractionLog,
  Notebook,
  Project,
  ReceiptItem,
  WorkingHours,
} from '../types/crm';
import { readAndCompressFileDataUrl } from '../utils/imageCompress';
import { evaluateCallableStatus, PERSIAN_WEEKDAYS } from '../utils/persianParser';
import { MapExplorer } from './MapExplorer';

interface ContactProfileModalProps {
  contact: Contact;
  notebooks: Notebook[];
  projects: Project[];
  interactions: InteractionLog[];
  followUps: FollowUp[];
  receipts: ReceiptItem[];
  actorEmail: string;
  actorName: string;
  onClose: () => void;
  onStartCall: (contact: Contact) => void;
  onRefresh: () => Promise<void>;
}

type ModalTab = 'details' | 'gallery' | 'location' | 'hours';

export function ContactProfileModal({
  contact,
  notebooks,
  projects,
  interactions,
  followUps,
  receipts,
  actorEmail,
  actorName,
  onClose,
  onStartCall,
  onRefresh,
}: ContactProfileModalProps) {
  const [tab, setTab] = useState<ModalTab>('details');
  const [name, setName] = useState(contact.name);
  const [companyName, setCompanyName] = useState(contact.companyName);
  const [role, setRole] = useState(contact.role);
  const [phone, setPhone] = useState(contact.phone);
  const [extraPhonesText, setExtraPhonesText] = useState(contact.extraPhones.join('، '));
  const [address, setAddress] = useState(contact.address);
  const [note, setNote] = useState(contact.note);
  const [notebookId, setNotebookId] = useState(contact.notebookId);
  const [projectId, setProjectId] = useState(contact.projectId || '');
  const [latitude, setLatitude] = useState<number | null>(contact.latitude);
  const [longitude, setLongitude] = useState<number | null>(contact.longitude);
  const [workingHours, setWorkingHours] = useState<WorkingHours>(contact.workingHours);

  const [newNote, setNewNote] = useState('');
  const [smsDraft, setSmsDraft] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const contactInteractions = interactions.filter((i) => i.contactId === contact.id);
  const contactReceipts = receipts.filter((r) => r.contactId === contact.id);
  const contactFollowUps = followUps.filter((f) => f.contactId === contact.id);
  const callable = evaluateCallableStatus(workingHours);

  const handleSaveChanges = async () => {
    setSaving(true);
    setFeedback('');
    try {
      const extraPhones = extraPhonesText
        .split(/[,،\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: contact.id,
          syncId: contact.syncId,
          notebookId,
          projectId: projectId || null,
          name,
          companyName,
          role,
          phone,
          extraPhones,
          address,
          note,
          latitude,
          longitude,
          locationSource: latitude ? 'map_pin' : null,
          workingHours,
          createdBy: actorEmail,
          actorName,
          interactionSummary: 'به‌روزرسانی پرونده مخاطب',
        }),
      });
      if (res.ok) {
        await onRefresh();
        setFeedback('تغییرات پرونده با موفقیت ذخیره شد.');
      } else {
        setFeedback('خطا در ذخیره تغییرات؛ لطفاً دوباره تلاش کنید.');
      }
    } catch {
      setFeedback('خطا در ارتباط با سرور هنگام ذخیره.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddNote = async () => {
    if (!newNote.trim()) return;
    await fetch(`/api/contacts/${encodeURIComponent(contact.id)}/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authorEmail: actorEmail,
        authorName: actorName,
        type: 'note',
        summary: newNote.trim(),
      }),
    });
    setNewNote('');
    await onRefresh();
  };

  const handleAddSmsReceipt = async () => {
    if (!smsDraft.trim()) return;
    await fetch('/api/receipts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId: contact.id,
        notebookId,
        kind: 'sms_receipt',
        rawText: smsDraft.trim(),
        uploadedBy: actorName,
      }),
    });
    setSmsDraft('');
    await onRefresh();
  };

  const handleUploadGalleryFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readAndCompressFileDataUrl(file);
      await fetch('/api/receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactId: contact.id,
          notebookId,
          kind: 'photo_receipt',
          title: docTitle.trim() || file.name,
          fileDataUrl: dataUrl,
          uploadedBy: actorName,
        }),
      });
      setDocTitle('');
      await onRefresh();
    } catch {
      setFeedback('آپلود سند ناموفق بود.');
    }
  };

  const handleExportSingleBundle = async () => {
    const res = await fetch('/api/bundle/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scopeType: 'contact',
        scopeId: contact.id,
        actorEmail,
      }),
    });
    if (!res.ok) return;
    const { bundle } = await res.json();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `poyara-${(contact.name || contact.companyName || 'contact').replace(/\s+/g, '-')}.poyara.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async () => {
    await fetch(`/api/contacts/${encodeURIComponent(contact.id)}`, { method: 'DELETE' });
    await onRefresh();
    onClose();
  };

  const toggleWorkDay = (dayIdx: number) => {
    setWorkingHours((prev) => ({
      ...prev,
      workDays: prev.workDays.includes(dayIdx)
        ? prev.workDays.filter((d) => d !== dayIdx)
        : [...prev.workDays, dayIdx].sort((a, b) => a - b),
    }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="contact-profile-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#141816]/55 p-3 backdrop-blur-xs sm:p-5"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-[#D7E0DF]">
        {/* Header with explicit Back button */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9EFF0] bg-[#F4F7F8] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="برگشت"
              data-testid="profile-back-btn"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-white px-2.5 py-1.5 text-xs font-bold text-[#1C3038] ring-1 ring-[#D7E0DF] hover:bg-[#E9EFF0]"
            >
              <span>→ برگشت</span>
            </button>
            <div>
              <h2 className="text-sm font-bold text-[#1C3038]">
                {name || 'مخاطب بدون نام'} {companyName ? `— ${companyName}` : ''}
              </h2>
              <div className="text-[11px] text-[#4F6573]">
                <span className="font-mono-num" dir="ltr">
                  {phone || 'بدون شماره'}
                </span>
                <span className="mx-1.5">·</span>
                <span>{callable.label}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportSingleBundle}
              className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C3038] ring-1 ring-[#D7E0DF]"
            >
              <Download className="h-3.5 w-3.5 text-[#08685F]" />
              <span>ایتا</span>
            </button>
            {phone && (
              <button
                type="button"
                onClick={() => onStartCall(contact)}
                className="inline-flex items-center gap-1 rounded-xl bg-[#08685F] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>تماس</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[#E2E5E0] bg-white px-5 py-2 text-xs">
          <button
            type="button"
            onClick={() => setTab('details')}
            className={`rounded-md px-3 py-1.5 font-medium ${
              tab === 'details' ? 'bg-[#141816] text-white' : 'text-[#5A635E] hover:bg-[#F6F7F5]'
            }`}
          >
            مشخصات و سوابق
          </button>
          <button
            type="button"
            onClick={() => setTab('gallery')}
            data-testid="profile-tab-gallery"
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-medium ${
              tab === 'gallery' ? 'bg-[#141816] text-white' : 'text-[#5A635E] hover:bg-[#F6F7F5]'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" />
            <span>گالری رسید و اسناد ({contactReceipts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('location')}
            data-testid="profile-tab-location"
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-medium ${
              tab === 'location' ? 'bg-[#141816] text-white' : 'text-[#5A635E] hover:bg-[#F6F7F5]'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>ثبت روی نقشه</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('hours')}
            data-testid="profile-tab-hours"
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-medium ${
              tab === 'hours' ? 'bg-[#141816] text-white' : 'text-[#5A635E] hover:bg-[#F6F7F5]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>ساعات مجاز تماس</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {tab === 'details' && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
              <div className="space-y-3 md:col-span-7">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5A635E]">نام و نام خانوادگی</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5A635E]">شماره اصلی</label>
                    <input
                      type="tel"
                      dir="ltr"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-left font-mono-num text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5A635E]">شرکت / مجموعه</label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5A635E]">سمت</label>
                    <input
                      type="text"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5A635E]">دفترچه</label>
                    <select
                      value={notebookId}
                      onChange={(e) => {
                        setNotebookId(e.target.value);
                        setProjectId('');
                      }}
                      className="w-full rounded-lg border border-[#E2E5E0] bg-white px-3 py-2 text-sm"
                    >
                      {notebooks.map((nb) => (
                        <option key={nb.id} value={nb.id}>
                          {nb.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5A635E]">زیرپروژه</label>
                    <select
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E5E0] bg-white px-3 py-2 text-sm"
                    >
                      <option value="">بدون پروژه</option>
                      {projects
                        .filter((p) => p.notebookId === notebookId)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5A635E]">شماره‌های فرعی (با ویرگول جدا کنید)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={extraPhonesText}
                    onChange={(e) => setExtraPhonesText(e.target.value)}
                    placeholder="0513845..., 0915..."
                    className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-left font-mono-num text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5A635E]">آدرس محل کار / پروژه</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5A635E]">یادداشت کلیدی پرونده</label>
                  <textarea
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Timeline & Quick Note */}
              <div className="flex flex-col rounded-xl border border-[#E2E5E0] bg-[#F6F7F5]/60 p-4 md:col-span-5">
                <div className="mb-2 text-xs font-semibold text-[#141816]">تاریخچه تعاملات و انتقال پروژه</div>
                <div className="mb-3 flex gap-1.5">
                  <input
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="افزودن یادداشت جلسه یا تماس جدید..."
                    className="flex-1 rounded-lg border border-[#E2E5E0] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddNote}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#141816] px-2.5 py-1.5 text-xs font-medium text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>ثبت</span>
                  </button>
                </div>

                <div className="max-h-72 flex-1 space-y-2 overflow-y-auto">
                  {contactInteractions.length === 0 ? (
                    <p className="text-xs text-[#5A635E]">هنوز تعاملی ثبت نشده است.</p>
                  ) : (
                    contactInteractions.map((item) => (
                      <div key={item.id} className="rounded-lg border border-[#E2E5E0] bg-white p-2.5 text-xs">
                        <div className="leading-5 text-[#141816]">{item.summary}</div>
                        <div className="mt-1 text-[10px] text-[#5A635E]">
                          {item.authorName} · {new Date(item.createdAt).toLocaleString('fa-IR')}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {contactFollowUps.length > 0 && (
                  <div className="mt-3 border-t border-[#E2E5E0] pt-2.5">
                    <div className="mb-1 text-[11px] font-semibold text-[#141816]">پیگیری‌های این مخاطب</div>
                    {contactFollowUps.map((f) => (
                      <div key={f.id} className="text-[11px] text-[#5A635E]">
                        • {f.title} ({f.status === 'done' ? 'انجام شد' : new Date(f.dueAt).toLocaleDateString('fa-IR')})
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'gallery' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E2E5E0] bg-[#F6F7F5]/60 p-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141816]">ثبت رسید پیامکی جدید برای این مخاطب</label>
                  <textarea
                    rows={3}
                    value={smsDraft}
                    onChange={(e) => setSmsDraft(e.target.value)}
                    placeholder="متن پیامک واریز یا برداشت را اینجا قرار دهید..."
                    className="w-full rounded-lg border border-[#E2E5E0] bg-white px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddSmsReceipt}
                    disabled={!smsDraft.trim()}
                    className="mt-2 rounded-lg bg-[#0F6E64] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  >
                    استخراج و افزودن به گالری
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141816]">آپلود تصویر رسید، فاکتور یا سند مهم</label>
                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="عنوان سند (مثلاً فیش پیش‌پرداخت مرحله اول)"
                    className="mb-2 w-full rounded-lg border border-[#E2E5E0] bg-white px-3 py-2 text-xs"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#141816] hover:bg-[#EAECE8]">
                    <FileImage className="h-4 w-4 text-[#0F6E64]" />
                    <span>انتخاب تصویر رسید / سند</span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={(e) => handleUploadGalleryFile(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {contactReceipts.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#5A635E]">
                  هنوز رسید پیامکی یا سند تصویری در گالری این مخاطب ثبت نشده است.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {contactReceipts.map((r) => (
                    <div key={r.id} className="rounded-xl border border-[#E2E5E0] bg-white p-3.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-[#141816]">{r.title}</div>
                        <span className="font-mono-num font-bold text-[#0F6E64]">
                          {r.amountToman ? `${r.amountToman.toLocaleString('fa-IR')} تومان` : r.kind === 'sms_receipt' ? 'پیامک' : 'سند'}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[#5A635E]">
                        {[r.direction !== 'نامشخص' ? r.direction : '', r.bankName ? `بانک ${r.bankName}` : '', r.trackingCode ? `پیگیری ${r.trackingCode}` : '', r.receiptDateText]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {r.rawText && (
                        <p className="mt-2 rounded-md bg-[#F6F7F5] p-2 text-[11px] leading-5 text-[#141816]">
                          {r.rawText}
                        </p>
                      )}
                      {r.fileDataUrl && r.fileDataUrl.startsWith('data:image') && (
                        <img
                          src={r.fileDataUrl}
                          alt={r.title}
                          className="mt-2 max-h-40 w-full rounded-lg border border-[#E2E5E0] object-cover"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'location' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E5E0] bg-[#F6F7F5] px-3 py-2 text-xs">
                <span>
                  مختصات فعلی:{' '}
                  <strong className="font-mono-num" dir="ltr">
                    {latitude && longitude ? `${latitude}, ${longitude}` : 'ثبت نشده'}
                  </strong>
                </span>
                {latitude && (
                  <button
                    type="button"
                    onClick={() => {
                      setLatitude(null);
                      setLongitude(null);
                    }}
                    className="text-[#B43C2E]"
                  >
                    حذف موقعیت
                  </button>
                )}
              </div>
              <MapExplorer
                contacts={[contact]}
                onOpenContact={() => {}}
                onStartCall={() => {}}
                pickMode
                initialLat={latitude}
                initialLon={longitude}
                onPickLocation={(lat, lon) => {
                  setLatitude(lat);
                  setLongitude(lon);
                }}
              />
            </div>
          )}

          {tab === 'hours' && (
            <div className="space-y-4 rounded-xl border border-[#E2E5E0] bg-[#F6F7F5]/60 p-4">
              <label className="flex items-center gap-2 text-sm font-semibold text-[#141816]">
                <input
                  type="checkbox"
                  checked={workingHours.enabled}
                  onChange={(e) =>
                    setWorkingHours((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#0F6E64]"
                />
                <span>تنظیم ساعت کاری و بازه مناسب تماس برای این مخاطب</span>
              </label>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs text-[#5A635E]">شروع پاسخگویی</label>
                  <input
                    type="time"
                    value={workingHours.startTime}
                    onChange={(e) =>
                      setWorkingHours((prev) => ({ ...prev, startTime: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#E2E5E0] bg-white px-2.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#5A635E]">پایان پاسخگویی</label>
                  <input
                    type="time"
                    value={workingHours.endTime}
                    onChange={(e) =>
                      setWorkingHours((prev) => ({ ...prev, endTime: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#E2E5E0] bg-white px-2.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#5A635E]">شروع استراحت (اختیاری)</label>
                  <input
                    type="time"
                    value={workingHours.breakStart || ''}
                    onChange={(e) =>
                      setWorkingHours((prev) => ({ ...prev, breakStart: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#E2E5E0] bg-white px-2.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#5A635E]">پایان استراحت</label>
                  <input
                    type="time"
                    value={workingHours.breakEnd || ''}
                    onChange={(e) =>
                      setWorkingHours((prev) => ({ ...prev, breakEnd: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#E2E5E0] bg-white px-2.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-[#5A635E]">روزهای فعال کاری</div>
                <div className="flex flex-wrap gap-1.5">
                  {PERSIAN_WEEKDAYS.map((dayName, idx) => {
                    const active = workingHours.workDays.includes(idx);
                    return (
                      <button
                        key={dayName}
                        type="button"
                        onClick={() => toggleWorkDay(idx)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                          active
                            ? 'bg-[#0F6E64] text-white'
                            : 'border border-[#E2E5E0] bg-white text-[#5A635E]'
                        }`}
                      >
                        {dayName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-lg border border-[#E2E5E0] bg-white px-3 py-2 text-xs text-[#141816]">
                وضعیت فعلی به وقت تهران: <strong>{callable.label}</strong>
              </div>
            </div>
          )}

          {feedback && (
            <div className="rounded-lg bg-[#2D6A4F]/10 px-3 py-2 text-xs font-medium text-[#2D6A4F]">
              {feedback}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#E2E5E0] bg-[#F6F7F5] px-5 py-3">
          <button
            type="button"
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B43C2E]/30 bg-white px-3 py-2 text-xs font-medium text-[#B43C2E] hover:bg-[#B43C2E]/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>حذف مخاطب</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveChanges}
            data-testid="profile-save-btn"
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F6E64] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0c5951] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'در حال ذخیره...' : 'ذخیره تغییرات پرونده'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
