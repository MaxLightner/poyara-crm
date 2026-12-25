import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  MapPin,
  Mic,
  Sparkles,
  Square,
} from 'lucide-react';
import { canWrite, type AccessMap } from '../hooks/useCrmSync';
import type { Contact, Notebook, Project } from '../types/crm';
import { readAndCompressFileDataUrl } from '../utils/imageCompress';
import {
  computeFollowUpTimestamp,
  parseBankSms,
  parsePersianVoiceCommand,
} from '../utils/persianParser';
import { MapExplorer } from './MapExplorer';

interface QuickCapturePanelProps {
  access: AccessMap;
  notebooks: Notebook[];
  projects: Project[];
  contacts: Contact[];
  activeNotebookId: string;
  activeProjectId: string;
  actorEmail: string;
  actorName: string;
  initialSharedText?: string;
  onClearSharedText?: () => void;
  onRefresh: () => Promise<void>;
  onBack: () => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function QuickCapturePanel({
  access,
  notebooks,
  projects,
  contacts,
  activeNotebookId,
  activeProjectId,
  actorEmail,
  actorName,
  initialSharedText = '',
  onClearSharedText,
  onRefresh,
  onBack,
}: QuickCapturePanelProps) {
  // Single primary free-form input — just speak or write freely ("خردرچمنی")
  const [rawInput, setRawInput] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [address, setAddress] = useState('');
  const [locationSource, setLocationSource] = useState<'gps' | 'map' | null>(null);
  const [showLocationPicker, setShowLocationPicker] = useState(false);

  // Optional collapsed drawer overrides (hidden by default so UI stays clean)
  const [showManualDrawer, setShowManualDrawer] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualCompany, setManualCompany] = useState('');
  const [manualRole, setManualRole] = useState('');
  const [selectedNotebookId, setSelectedNotebookId] = useState(
    activeNotebookId !== 'all' ? activeNotebookId : notebooks[0]?.id || 'nb-building'
  );
  const [selectedProjectId, setSelectedProjectId] = useState(
    activeProjectId !== 'all' ? activeProjectId : ''
  );
  const [smsTargetContactId, setSmsTargetContactId] = useState('');
  const [aiExtracted, setAiExtracted] = useState<{
    name?: string | null;
    companyName?: string | null;
    role?: string | null;
    phones?: string[];
    notebookSuggestion?: string | null;
    followUpTitle?: string | null;
    followUpTime?: string | null;
    followUpDateIso?: string | null;
  } | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const speechRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!initialSharedText) return;
    setRawInput(initialSharedText);
    onClearSharedText?.();
  }, [initialSharedText, onClearSharedText]);

  // Live automatic local parsing as user types or speaks
  const autoVoice = useMemo(
    () => (rawInput.trim() ? parsePersianVoiceCommand(rawInput) : null),
    [rawInput]
  );
  const autoSms = useMemo(
    () => (rawInput.trim() ? parseBankSms(rawInput) : null),
    [rawInput]
  );

  const resolvedName = manualName.trim() || aiExtracted?.name || autoVoice?.name || '';
  const resolvedPhone = manualPhone.trim() || aiExtracted?.phones?.[0] || autoVoice?.phones?.[0] || '';
  const resolvedCompany = manualCompany.trim() || aiExtracted?.companyName || autoVoice?.companyName || '';
  const resolvedRole = manualRole.trim() || aiExtracted?.role || autoVoice?.role || '';
  const writableProjects = projects.filter(p => canWrite(access.projectRoles[p.id]));
  const writableNotebooks = notebooks.filter(n => canWrite(access.notebookRoles[n.id]) || writableProjects.some(p => p.notebookId === n.id));
  const resolvedNotebook = writableNotebooks.find(n => n.id === selectedNotebookId);
  const canSave = !!resolvedNotebook && (selectedProjectId
    ? writableProjects.some(p => p.id === selectedProjectId && p.notebookId === selectedNotebookId)
    : canWrite(access.notebookRoles[selectedNotebookId]));
  useEffect(() => {
    if (!resolvedNotebook) {
      const next = writableNotebooks[0];
      setSelectedNotebookId(next?.id || '');
      setSelectedProjectId(next && !canWrite(access.notebookRoles[next.id]) ? writableProjects.find(p=>p.notebookId===next.id)?.id || '' : '');
    } else if (!canSave) {
      setSelectedProjectId(canWrite(access.notebookRoles[selectedNotebookId]) ? '' : writableProjects.find(p=>p.notebookId===selectedNotebookId)?.id || '');
    }
  }, [notebooks, projects, access, selectedNotebookId, selectedProjectId]);

  const resolvedFollowUpTitle = aiExtracted?.followUpTitle || autoVoice?.followUpTitle || '';
  const resolvedFollowUpTime = aiExtracted?.followUpTime || autoVoice?.followUpTime || null;

  const runSmartExtract = async (textOverride?: string, imgData?: string, audioData?: string) => {
    const txt = (textOverride ?? rawInput).trim();
    if (!txt && !imgData && !audioData) return;
    setAnalyzing(true);
    try {
      const res = await fetch('/api/ai/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: txt,
          imageBase64: imgData ? imgData.split(',')[1] : undefined,
          imageMimeType: imgData ? imgData.split(';')[0].replace('data:', '') : undefined,
          audioBase64: audioData ? audioData.split(',')[1] : undefined,
          audioMimeType: audioData ? audioData.split(';')[0].replace('data:', '') : undefined,
          notebookNames: notebooks.map((n) => n.name),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const ext = data.extraction;
        if (ext) {
          setAiExtracted({
            name: ext.name,
            companyName: ext.companyName,
            role: ext.role,
            phones: ext.phones,
            notebookSuggestion: ext.notebookSuggestion,
            followUpTitle: ext.followUp?.title,
            followUpTime: ext.followUp?.timeLocal,
            followUpDateIso: ext.followUp?.dateIso,
          });
        }
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleVoiceCapture = async () => {
    if (isRecording) {
      speechRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    setSavedNotice('');
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance; webkitSpeechRecognition?: new () => SpeechRecognitionInstance })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance }).webkitSpeechRecognition;

    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.lang = 'fa-IR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        let combined = '';
        for (let i = 0; i < e.results.length; i++) {
          combined += e.results[i][0].transcript + ' ';
        }
        setRawInput(combined.trim());
      };
      rec.onerror = () => setIsRecording(false);
      rec.onend = () => setIsRecording(false);
      speechRef.current = rec;
      rec.start();
      setIsRecording(true);
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          const reader = new FileReader();
          reader.onloadend = () => {
            if (typeof reader.result === 'string' && !rawInput.trim()) {
              runSmartExtract(rawInput, undefined, reader.result);
            }
          };
          reader.readAsDataURL(blob);
        };
        mediaRecorderRef.current = recorder;
        recorder.start();
        setIsRecording(true);
      } catch {
        if (!SpeechRec) {
          setSavedNotice('میکروفون در دسترس نیست؛ آزادانه تایپ کن و خودش مرتب می‌کنه.');
        }
      }
    }
  };

  const handleImagePick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readAndCompressFileDataUrl(file);
      setImagePreview(dataUrl);
      runSmartExtract(rawInput, dataUrl);
    } catch {
      setSavedNotice('خواندن تصویر ناموفق بود');
    }
  };

  const handleSave = async () => {
    if (!canSave) { setSavedNotice("مقصد مجاز را انتخاب کنید"); return; }
    if (!rawInput.trim() && !manualName.trim() && !manualPhone.trim() && !imagePreview) return;
    setSaving(true);
    setSavedNotice('');
    try {
      // If bank SMS detected and target selected (or standalone), archive directly as receipt
      if (autoSms?.isLikelyReceipt) {
        const receiptRes = await fetch('/api/receipts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contactId: smsTargetContactId || null,
            notebookId: selectedNotebookId,
            projectId: selectedProjectId || null,
            kind: 'sms_receipt',
            rawText: rawInput.trim(),
            uploadedBy: actorName,
          }),
        });
        if (!receiptRes.ok) throw new Error('receipt failed');
        setRawInput('');
        setSmsTargetContactId('');
        await onRefresh();
        setSavedNotice('رسید بانکی استخراج و آرشیو شد ✓');
        return;
      }

      const res = await fetch('/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notebookId: resolvedNotebook?.id || selectedNotebookId,
          projectId: selectedProjectId || null,
          name: resolvedName,
          companyName: resolvedCompany,
          role: resolvedRole,
          phone: resolvedPhone,
          address: address.trim(),
          note: rawInput.trim(),
          latitude,
          longitude,
          locationSource: latitude !== null ? (locationSource || 'map') : null,
          createdBy: actorEmail,
          actorName,
          interactionSummary: rawInput.trim()
            ? rawInput.trim().slice(0, 180)
            : `ثبت ${resolvedName || resolvedPhone || 'مخاطب'}`,
        }),
      });
      if (!res.ok) throw new Error('save failed');
      const { contact } = (await res.json()) as { contact: Contact };

      if (imagePreview) {
        await fetch('/api/receipts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contactId: contact.id,
            notebookId: contact.notebookId,
            kind: 'document',
            title: 'تصویر ثبت سریع',
            fileDataUrl: imagePreview,
            uploadedBy: actorName,
          }),
        });
      }

      if (resolvedFollowUpTitle) {
        const daysOffset = autoVoice?.followUpOffsetDays ?? 1;
        const baseDate = aiExtracted?.followUpDateIso
          ? new Date(`${aiExtracted.followUpDateIso}T${resolvedFollowUpTime || '10:00'}:00`).getTime()
          : computeFollowUpTimestamp(daysOffset, resolvedFollowUpTime);
        await fetch('/api/followups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contactId: contact.id,
            title: resolvedFollowUpTitle,
            dueAt: Number.isFinite(baseDate) ? baseDate : Date.now() + 86_400_000,
            remindDaysBefore: 0,
            assignedTo: actorEmail,
          }),
        });
      }

      setRawInput('');
      setManualName('');
      setManualPhone('');
      setManualCompany('');
      setManualRole('');
      setAddress('');
      setLocationSource(null);
      setImagePreview(null);
      setLatitude(null);
      setLongitude(null);
      setAiExtracted(null);
      await onRefresh();
      setSavedNotice('پرونده مرتب و ذخیره شد ✓');
    } catch {
      setSavedNotice('ذخیره کامل نشد؛ دسترسی و اتصال را بررسی کنید.');
    } finally {
      setSaving(false);
    }
  };

  const hasContent = Boolean(rawInput.trim() || manualName.trim() || manualPhone.trim() || imagePreview);

  return (
    <div className="mx-auto max-w-2xl pb-28">
      {/* Top Bar with explicit Back Button + Scan Card */}
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          data-testid="capture-back-btn"
          className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-bold text-[#1C3038] shadow-xs ring-1 ring-[#D7E0DF] hover:bg-[#E9EFF0]"
        >
          <ArrowRight className="h-4 w-4 text-[#08685F]" />
          <span>برگشت</span>
        </button>

        <span className="text-sm font-bold text-[#1C3038]">ثبت صوتی و سریع</span>

        <label
          title="اسکن کارت ویزیت یا رسید"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#D8F3E9] px-3 py-2 text-xs font-bold text-[#08685F] hover:bg-[#c8ebde]"
        >
          <Camera className="h-4 w-4" />
          <span>اسکن / فیش</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleImagePick(e.target.files?.[0])}
          />
        </label>
      </div>

      {/* Single Main Free-Form Card */}
      <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-[#D7E0DF]">
        <textarea
          id="quick-raw-input"
          data-testid="quick-raw-input"
          rows={5}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder="چه چیزی درباره مجموعه می‌دونی؟ راحت بگو یا بنویس... (مثلاً: مهندس شریفی ۰۹۱۵۱۲۳۴۵۶۷ برای برج آفتاب فردا ساعت ۱۱ پیش‌فاکتور می‌خواد — یا پیامک بانکی رو پیست کن)"
          className="w-full resize-none rounded-xl border border-[#D7E0DF] bg-[#F4F7F8] p-3.5 text-sm leading-7 text-[#1C3038] placeholder:text-[#4F6573]/80 focus:border-[#08685F] focus:bg-white focus:outline-none"
        />

        {/* Quick compact tools strip */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowLocationPicker(true)}
              data-testid="quick-location-btn"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                latitude !== null || address.trim()
                  ? 'bg-[#D8F3E9] text-[#08685F]'
                  : 'bg-[#F4F7F8] text-[#4F6573]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>{latitude !== null ? 'موقعیت روی نقشه ثبت شد' : 'لوکیشن روی نقشه'}</span>
            </button>

            <button
              type="button"
              disabled={analyzing || !rawInput.trim()}
              onClick={() => runSmartExtract()}
              data-testid="quick-analyze-btn"
              className="inline-flex items-center gap-1 rounded-lg bg-[#F4F7F8] px-2.5 py-1.5 text-xs font-medium text-[#08685F] disabled:opacity-40"
            >
              {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              <span>تحلیل هوشمند</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowManualDrawer((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#4F6573] hover:text-[#1C3038]"
          >
            <span>تغییر دستی</span>
            {showManualDrawer ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Auto-organized summary preview (NO separate input fields cluttering screen) */}
        {(resolvedName || resolvedPhone || resolvedCompany || resolvedFollowUpTitle || autoSms?.isLikelyReceipt) && (
          <div
            data-testid="auto-organized-preview"
            className="mt-3 rounded-xl bg-[#D8F3E9]/65 px-3 py-2.5 text-xs text-[#1C3038]"
          >
            {autoSms?.isLikelyReceipt ? (
              <div className="space-y-2">
                <div className="font-bold text-[#08685F]">
                  رسید بانکی شناسایی شد ·{' '}
                  {autoSms.amountToman ? `${autoSms.amountToman.toLocaleString('fa-IR')} تومان` : 'مبلغ نامشخص'}
                  {autoSms.bankName ? ` · بانک ${autoSms.bankName}` : ''}
                  {autoSms.trackingCode ? ` · پیگیری ${autoSms.trackingCode}` : ''}
                </div>
                <select
                  value={smsTargetContactId}
                  onChange={(e) => setSmsTargetContactId(e.target.value)}
                  data-testid="sms-contact-select"
                  className="w-full rounded-lg border border-[#08685F]/25 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">اتصال به کدام مخاطب؟ (اختیاری)</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || c.companyName || c.phone}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-bold text-[#08685F]">مرتب‌سازی خودکار:</span>
                {[
                  resolvedName && `نام: ${resolvedName}`,
                  resolvedPhone && `شماره: ${resolvedPhone}`,
                  resolvedCompany && `شرکت: ${resolvedCompany}`,
                  resolvedRole && `سمت: ${resolvedRole}`,
                  resolvedNotebook && `دفترچه: ${resolvedNotebook.name}`,
                  resolvedFollowUpTitle && `پیگیری: ${resolvedFollowUpTitle}`,
                ]
                  .filter(Boolean)
                  .map((part, idx) => (
                    <span key={idx}>{idx > 0 ? `· ${part}` : part}</span>
                  ))}
              </div>
            )}
          </div>
        )}

        {imagePreview && (
          <div className="mt-3 flex items-center justify-between rounded-xl bg-[#F4F7F8] p-2">
            <img src={imagePreview} alt="پیش‌نمایش" className="h-12 w-16 rounded-lg object-cover" />
            <button
              type="button"
              onClick={() => setImagePreview(null)}
              className="text-xs font-medium text-[#CC3039]"
            >
              حذف تصویر
            </button>
          </div>
        )}

        {/* Collapsed Optional Manual Drawer (only opens if user taps تغییر دستی) */}
        {showManualDrawer && (
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E9EFF0] pt-3">
            <input
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder={resolvedName || 'نام'}
              className="rounded-lg border border-[#D7E0DF] px-2.5 py-1.5 text-xs"
            />
            <input
              type="tel"
              dir="ltr"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              placeholder={resolvedPhone || 'شماره'}
              className="rounded-lg border border-[#D7E0DF] px-2.5 py-1.5 text-left text-xs"
            />
            <input
              type="text"
              value={manualCompany}
              onChange={(e) => setManualCompany(e.target.value)}
              placeholder={resolvedCompany || 'شرکت'}
              className="rounded-lg border border-[#D7E0DF] px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={manualRole}
              onChange={(e) => setManualRole(e.target.value)}
              placeholder={resolvedRole || 'سمت'}
              className="rounded-lg border border-[#D7E0DF] px-2.5 py-1.5 text-xs"
            />
            <select
              value={selectedNotebookId}
              onChange={(e) => {
                setSelectedNotebookId(e.target.value);
                setSelectedProjectId('');
              }}
              className="rounded-lg border border-[#D7E0DF] bg-white px-2 py-1.5 text-xs"
            >
              {writableNotebooks.map((nb) => (
                <option key={nb.id} value={nb.id}>
                  {nb.name}
                </option>
              ))}
            </select>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="rounded-lg border border-[#D7E0DF] bg-white px-2 py-1.5 text-xs"
            >
              {canWrite(access.notebookRoles[selectedNotebookId]) && <option value="">بدون پروژه</option>}
              {writableProjects
                .filter((p) => p.notebookId === selectedNotebookId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
        )}

        {savedNotice && (
          <div
            data-testid="quick-save-status"
            className="mt-3 rounded-xl bg-[#D8F3E9] px-3 py-2 text-center text-xs font-bold text-[#08685F]"
          >
            {savedNotice}
          </div>
        )}
      </div>

      {/* Signature Floating Action Buttons: Red Mic + Green Checkmark Save */}
      <div className="fixed inset-x-0 bottom-16 z-20 mx-auto flex max-w-2xl items-center justify-between px-6 pointer-events-none">
        <button
          type="button"
          onClick={toggleVoiceCapture}
          aria-label={isRecording ? 'توقف ضبط صدا' : 'ضبط صدا'}
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#CC3039] text-white shadow-lg transition-transform active:scale-95"
        >
          {isRecording ? <Square className="h-5 w-5 fill-current" /> : <Mic className="h-6 w-6" />}
        </button>

        {hasContent ? (
          <button
            type="button"
            disabled={saving || !canSave}
            onClick={handleSave}
            data-testid="quick-save-btn"
            aria-label="ذخیره پرونده"
            className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#087866] text-white shadow-lg transition-transform active:scale-95 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-6 w-6 animate-spin" /> : <Check className="h-7 w-7" />}
          </button>
        ) : (
          <div className="h-14 w-14" />
        )}
      </div>

      {/* Interactive Map Picker Modal inside Quick Capture */}
      {showLocationPicker && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="quick-location-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C3038]/55 p-3 backdrop-blur-xs"
        >
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-[#D7E0DF]">
            <div className="flex items-center justify-between border-b border-[#E9EFF0] bg-[#F4F7F8] px-4 py-3">
              <button
                type="button"
                onClick={() => setShowLocationPicker(false)}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[#1C3038] ring-1 ring-[#D7E0DF]"
              >
                → برگشت
              </button>
              <span className="text-sm font-bold text-[#1C3038]">انتخاب لوکیشن روی نقشه</span>
              <button
                type="button"
                onClick={() => setShowLocationPicker(false)}
                data-testid="quick-location-confirm"
                className="rounded-xl bg-[#08685F] px-3 py-1.5 text-xs font-bold text-white"
              >
                تایید
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="نشانی متنی (مثلاً مشهد، بلوار سجاد، پلاک ۱۲)..."
                className="w-full rounded-xl border border-[#D7E0DF] bg-[#F4F7F8] px-3 py-2 text-xs text-[#1C3038] focus:border-[#08685F] focus:bg-white focus:outline-none"
              />
              <MapExplorer
                contacts={contacts}
                onOpenContact={() => {}}
                onStartCall={() => {}}
                pickMode
                initialLat={latitude}
                initialLon={longitude}
                onPickLocation={(lat, lon, suggestedAddress) => {
                  setLatitude(lat);
                  setLongitude(lon);
                  setLocationSource('map');
                  if (suggestedAddress && !address.trim()) {
                    setAddress(suggestedAddress);
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
