import { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Phone,
  PhoneOff,
  UserRound,
} from 'lucide-react';
import type { Contact, FollowUp, InteractionLog, ReceiptItem } from '../types/crm';
import { evaluateCallableStatus, formatDurationFa } from '../utils/persianParser';

interface CallContextOverlayProps {
  contact: Contact;
  interactions: InteractionLog[];
  followUps: FollowUp[];
  receipts: ReceiptItem[];
  memberEmail: string;
  memberName: string;
  onClose: () => void;
  onOpenProfile: (contact: Contact) => void;
  onRefresh: () => Promise<void>;
}

export function CallContextOverlay({
  contact,
  interactions,
  followUps,
  receipts,
  memberEmail,
  memberName,
  onClose,
  onOpenProfile,
  onRefresh,
}: CallContextOverlayProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [direction, setDirection] = useState<'outgoing' | 'incoming'>('outgoing');
  const [outcome, setOutcome] = useState('');
  const [nextFollowUpTitle, setNextFollowUpTitle] = useState('');
  const [nextFollowUpDays, setNextFollowUpDays] = useState(1);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const callable = evaluateCallableStatus(contact.workingHours);
  const recentNotes = interactions
    .filter((i) => i.contactId === contact.id)
    .slice(0, 4);
  const openFollowUps = followUps.filter(
    (f) => f.contactId === contact.id && f.status === 'pending'
  );
  const contactReceipts = receipts.filter((r) => r.contactId === contact.id);
  const totalToman = contactReceipts.reduce((sum, r) => sum + (r.amountToman || 0), 0);

  const handleCompleteAndLogCall = async () => {
    setSaving(true);
    try {
      await fetch(`/api/contacts/${encodeURIComponent(contact.id)}/calls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberEmail,
          memberName,
          direction,
          durationSeconds: Math.max(15, elapsedSeconds),
          outcome: outcome.trim() || 'تماس ثبت‌شده از صفحه تماس پویارا',
        }),
      });

      if (nextFollowUpTitle.trim()) {
        await fetch('/api/followups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contactId: contact.id,
            title: nextFollowUpTitle.trim(),
            dueAt: Date.now() + nextFollowUpDays * 86_400_000,
            remindDaysBefore: 0,
            assignedTo: memberEmail,
          }),
        });
      }

      await onRefresh();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="call-context-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141816]/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#2C3530] bg-[#141816] text-white shadow-2xl">
        {/* Call Header */}
        <div className="flex items-start justify-between border-b border-white/10 bg-[#08685F]/30 px-4 py-3.5">
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="برگشت"
              className="mt-0.5 shrink-0 whitespace-nowrap rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/20"
            >
              → برگشت
            </button>
            <div>
              <div className="flex items-center gap-2 text-xs text-[#9CD8CF]">
                <Phone className="h-3.5 w-3.5" />
                <span>تماس کاری پویارا</span>
                <span>·</span>
                <span className="font-mono-num">{formatDurationFa(elapsedSeconds)}</span>
              </div>
              <h2 className="mt-0.5 text-lg font-bold text-white">
                {contact.name || 'مخاطب بدون نام'}
              </h2>
              <p className="text-xs text-white/75">
                {[contact.companyName, contact.role].filter(Boolean).join(' · ') || 'ثبت در پویارا'}
                {contact.phone ? (
                  <span className="mr-2 font-mono-num text-[#9CD8CF]" dir="ltr">
                    {contact.phone}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {/* Callable Window Alert */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              callable.status === 'outside_hours'
                ? 'border-[#B43C2E]/60 bg-[#B43C2E]/15 text-[#F6B8B0]'
                : 'border-[#08685F]/60 bg-[#08685F]/20 text-[#B4EDE6]'
            }`}
          >
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 shrink-0" />
              <span>{callable.label}</span>
            </div>
            {contact.phone && (
              <button
                type="button"
                onClick={() => {
                  if (window.PoyaraAndroidBridge?.dialNumber) {
                    window.PoyaraAndroidBridge.dialNumber(contact.phone);
                  } else {
                    window.location.href = `tel:${contact.phone}`;
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#08685F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#06524b]"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>شماره‌گیری</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Recent Notes & History */}
            <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-white/85">
                <span>آخرین یادداشت‌ها و مذاکرات</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenProfile(contact);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[#9CD8CF] hover:underline"
                >
                  <UserRound className="h-3 w-3" />
                  <span>پرونده کامل</span>
                </button>
              </div>
              {recentNotes.length === 0 ? (
                <p className="text-xs text-white/50">یادداشت قبلی ثبت نشده است.</p>
              ) : (
                <ul className="space-y-2 text-xs text-white/80">
                  {recentNotes.map((item) => (
                    <li key={item.id} className="border-b border-white/10 pb-1.5 last:border-0 last:pb-0">
                      <div className="leading-5">{item.summary}</div>
                      <div className="mt-0.5 text-[10px] text-white/45">
                        {item.authorName} · {new Date(item.createdAt).toLocaleDateString('fa-IR')}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Open Follow-ups & Financials */}
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/85">
                  <CalendarClock className="h-3.5 w-3.5 text-[#9CD8CF]" />
                  <span>قرارها و پیگیری‌های باز ({openFollowUps.length})</span>
                </div>
                {openFollowUps.length === 0 ? (
                  <p className="text-xs text-white/50">پیگیری باز ثبت نشده است.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-white/80">
                    {openFollowUps.slice(0, 3).map((fu) => (
                      <li key={fu.id} className="flex items-center justify-between gap-2">
                        <span>{fu.title}</span>
                        <span className="font-mono-num text-[11px] text-[#9CD8CF]">
                          {new Date(fu.dueAt).toLocaleDateString('fa-IR')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-white/5 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-white/85">
                    <CreditCard className="h-3.5 w-3.5 text-[#9CD8CF]" />
                    <span>رسیدها و اسناد ({contactReceipts.length})</span>
                  </span>
                  <span className="font-mono-num font-bold text-[#9CD8CF]">
                    {totalToman > 0 ? `${totalToman.toLocaleString('fa-IR')} تومان` : 'بدون مبلغ ثبت‌شده'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Post-call logging */}
          <div className="space-y-3 rounded-xl border border-white/15 bg-white/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">ثبت نتیجه این تماس</span>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setDirection('outgoing')}
                  className={`rounded-md px-2.5 py-1 ${
                    direction === 'outgoing' ? 'bg-[#0F6E64] text-white' : 'bg-white/10 text-white/70'
                  }`}
                >
                  تماس خروجی
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('incoming')}
                  className={`rounded-md px-2.5 py-1 ${
                    direction === 'incoming' ? 'bg-[#0F6E64] text-white' : 'bg-white/10 text-white/70'
                  }`}
                >
                  تماس ورودی
                </button>
              </div>
            </div>

            <textarea
              rows={2}
              data-testid="call-outcome-input"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              placeholder="خلاصه صحبت و نتیجه تماس (مثلاً قرار شد فردا پیش‌فاکتور ارسال شود)..."
              className="w-full rounded-lg border border-white/15 bg-[#141816] px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-[#0F6E64] focus:outline-none"
            />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={nextFollowUpTitle}
                onChange={(e) => setNextFollowUpTitle(e.target.value)}
                placeholder="پیگیری بعدی (اختیاری)"
                className="rounded-lg border border-white/15 bg-[#141816] px-3 py-2 text-xs text-white placeholder:text-white/40 sm:col-span-2"
              />
              <select
                value={nextFollowUpDays}
                onChange={(e) => setNextFollowUpDays(Number(e.target.value))}
                className="rounded-lg border border-white/15 bg-[#141816] px-2.5 py-2 text-xs text-white"
              >
                <option value={1}>فردا</option>
                <option value={2}>پس‌فردا</option>
                <option value={3}>۳ روز دیگر</option>
                <option value={7}>هفته آینده</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/10 bg-[#141816] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3.5 py-2 text-xs text-white/80 hover:bg-white/10"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span>بستن بدون ثبت</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleCompleteAndLogCall}
            data-testid="call-finish-save-btn"
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F6E64] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0c5951] disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{saving ? 'در حال ثبت...' : 'پایان تماس و ثبت در گزارش'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
