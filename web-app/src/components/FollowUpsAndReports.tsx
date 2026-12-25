import { useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Phone,
  Plus,
  Trash2,
} from 'lucide-react';
import type { CallAnalyticsSummary, Contact, FollowUp } from '../types/crm';
import { formatDurationFa } from '../utils/persianParser';

interface FollowUpsAndReportsProps {
  followUps: FollowUp[];
  contacts: Contact[];
  analytics: CallAnalyticsSummary | null;
  actorEmail: string;
  onOpenContact: (contact: Contact) => void;
  onStartCall: (contact: Contact) => void;
  onRefresh: () => Promise<void>;
}

export function FollowUpsAndReports({
  followUps,
  contacts,
  analytics,
  actorEmail,
  onOpenContact,
  onStartCall,
  onRefresh,
}: FollowUpsAndReportsProps) {
  const [subTab, setSubTab] = useState<'followups' | 'reports'>('followups');
  const [newContactId, setNewContactId] = useState(contacts[0]?.id || '');
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [newTime, setNewTime] = useState('10:30');
  const [remindDaysBefore, setRemindDaysBefore] = useState(1);
  const [outcomeNotes, setOutcomeNotes] = useState<Record<string, string>>({});

  const contactMap = new Map(contacts.map((c) => [c.id, c]));
  const now = Date.now();
  const pendingFollowUps = followUps
    .filter((f) => f.status !== 'done')
    .sort((a, b) => a.dueAt - b.dueAt);
  const doneFollowUps = followUps.filter((f) => f.status === 'done');

  const handleCreateFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = newContactId || contacts[0]?.id;
    if (!targetId || !newTitle.trim()) return;
    const dueAt = new Date(`${newDate}T${newTime}:00`).getTime();
    await fetch('/api/followups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId: targetId,
        title: newTitle.trim(),
        dueAt: Number.isFinite(dueAt) ? dueAt : Date.now() + 86_400_000,
        remindDaysBefore,
        assignedTo: actorEmail,
      }),
    });
    setNewTitle('');
    await onRefresh();
  };

  const handleMarkDone = async (fu: FollowUp) => {
    await fetch(`/api/followups/${encodeURIComponent(fu.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'done',
        outcomeNote: outcomeNotes[fu.id] || 'پیگیری انجام شد',
      }),
    });
    await onRefresh();
  };

  const handleDeleteFollowUp = async (id: string) => {
    await fetch(`/api/followups/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await onRefresh();
  };

  const maxWeekdayCalls = Math.max(1, ...(analytics?.byWeekday.map((d) => d.calls) || [1]));
  const maxHourCalls = Math.max(1, ...(analytics?.byHour.map((h) => h.calls) || [1]));

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#D7E0DF] bg-white p-2">
        <button
          type="button"
          onClick={() => setSubTab('followups')}
          data-testid="subtab-followups"
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            subTab === 'followups' ? 'bg-[#08685F] text-white' : 'text-[#4F6573] hover:bg-[#F4F7F8]'
          }`}
        >
          <CalendarClock className="h-4 w-4" />
          <span>پیگیری‌ها و قرارهای مشتریان ({pendingFollowUps.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('reports')}
          data-testid="subtab-reports"
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            subTab === 'reports' ? 'bg-[#08685F] text-white' : 'text-[#4F6573] hover:bg-[#F4F7F8]'
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          <span>گزارش‌گیری تماس‌ها و زمان‌ها</span>
        </button>
      </div>

      {subTab === 'followups' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Add follow-up form */}
          <form
            onSubmit={handleCreateFollowUp}
            className="h-fit space-y-3 rounded-xl border border-[#E2E5E0] bg-white p-4 lg:col-span-4"
          >
            <h3 className="border-b border-[#E2E5E0] pb-2.5 text-sm font-bold text-[#141816]">
              ثبت پیگیری یا قرار جدید
            </h3>
            <div>
              <label className="mb-1 block text-xs text-[#5A635E]">مخاطب</label>
              <select
                value={newContactId || contacts[0]?.id || ''}
                onChange={(e) => setNewContactId(e.target.value)}
                className="w-full rounded-lg border border-[#E2E5E0] bg-white px-3 py-2 text-xs"
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || c.companyName || c.phone}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#5A635E]">موضوع پیگیری / قرار</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثلاً پیگیری تایید نقشه کابینت"
                className="w-full rounded-lg border border-[#E2E5E0] px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="rounded-lg border border-[#E2E5E0] px-2.5 py-2 text-xs"
              />
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="rounded-lg border border-[#E2E5E0] px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#5A635E]">یادآوری زودتر</label>
              <select
                value={remindDaysBefore}
                onChange={(e) => setRemindDaysBefore(Number(e.target.value))}
                className="w-full rounded-lg border border-[#E2E5E0] bg-white px-3 py-2 text-xs"
              >
                <option value={0}>در روز موعد</option>
                <option value={1}>۱ روز قبل</option>
                <option value={2}>۲ روز قبل</option>
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F6E64] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c5951]"
            >
              <Plus className="h-4 w-4" />
              <span>افزودن به برنامه پیگیری</span>
            </button>
          </form>

          {/* Pending & Done Follow-ups */}
          <div className="space-y-4 lg:col-span-8">
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-4">
              <h3 className="mb-3 border-b border-[#E2E5E0] pb-2 text-sm font-bold text-[#141816]">
                پیگیری‌های در انتظار اقدام ({pendingFollowUps.length})
              </h3>
              {pendingFollowUps.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5A635E]">
                  همه پیگیری‌ها انجام شده است.
                </p>
              ) : (
                <div className="space-y-3">
                  {pendingFollowUps.map((fu) => {
                    const contact = contactMap.get(fu.contactId);
                    const overdue = fu.dueAt < now;
                    return (
                      <div
                        key={fu.id}
                        className={`rounded-xl border p-3.5 ${
                          overdue ? 'border-[#B43C2E]/40 bg-[#B43C2E]/[0.03]' : 'border-[#E2E5E0] bg-[#F6F7F5]/50'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-[#141816]">{fu.title}</div>
                            <div className="mt-0.5 text-xs text-[#5A635E]">
                              {contact ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenContact(contact)}
                                  className="font-medium text-[#0F6E64] hover:underline"
                                >
                                  {contact.name || contact.companyName}
                                </button>
                              ) : (
                                'مخاطب'
                              )}
                              <span className="mx-1.5">·</span>
                              <span className={overdue ? 'font-semibold text-[#B43C2E]' : ''}>
                                {overdue ? 'عقب‌افتاده · ' : ''}
                                {new Date(fu.dueAt).toLocaleString('fa-IR', {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>

                          {contact?.phone && (
                            <button
                              type="button"
                              onClick={() => onStartCall(contact)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0F6E64] px-2.5 py-1.5 text-xs font-medium text-white"
                            >
                              <Phone className="h-3 w-3" />
                              <span>تماس و ثبت</span>
                            </button>
                          )}
                        </div>

                        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={outcomeNotes[fu.id] || ''}
                            onChange={(e) =>
                              setOutcomeNotes((prev) => ({ ...prev, [fu.id]: e.target.value }))
                            }
                            placeholder="نتیجه پیگیری (اختیاری)..."
                            className="min-w-0 flex-1 rounded-lg border border-[#D7E0DF] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex shrink-0 items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleMarkDone(fu)}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#08685F] px-3 py-1.5 text-xs font-medium text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>انجام شد</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteFollowUp(fu.id)}
                              aria-label="حذف پیگیری"
                              className="rounded-lg border border-[#D7E0DF] bg-white p-1.5 text-[#4F6573] hover:text-[#CC3039]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {doneFollowUps.length > 0 && (
              <div className="rounded-xl border border-[#E2E5E0] bg-white p-4">
                <h4 className="mb-2 text-xs font-semibold text-[#5A635E]">
                  پیگیری‌های انجام‌شده ({doneFollowUps.length})
                </h4>
                <div className="space-y-1.5 text-xs">
                  {doneFollowUps.slice(0, 6).map((fu) => (
                    <div key={fu.id} className="flex items-center justify-between text-[#5A635E]">
                      <span>
                        ✓ {fu.title} — {contactMap.get(fu.contactId)?.name || 'مخاطب'}
                      </span>
                      <span className="text-[11px]">{fu.outcomeNote}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'reports' && (
        <div className="space-y-4" data-testid="call-analytics-report">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-4">
              <div className="text-xs text-[#5A635E]">مجموع تماس‌های ثبت‌شده</div>
              <div className="mt-1 font-mono-num text-2xl font-bold text-[#141816]">
                {analytics?.totalCalls ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-4">
              <div className="text-xs text-[#5A635E]">جمع مکالمات (دقیقه)</div>
              <div className="mt-1 font-mono-num text-2xl font-bold text-[#0F6E64]">
                {analytics?.totalMinutes ?? 0} دقیقه
              </div>
            </div>
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-4">
              <div className="text-xs text-[#5A635E]">پرتماس‌ترین مخاطب</div>
              <div className="mt-1 text-base font-bold text-[#141816]">
                {analytics?.topContacts[0]?.name || '—'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Top-called contacts leaderboard */}
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-4 lg:col-span-6">
              <h3 className="mb-3 border-b border-[#E2E5E0] pb-2 text-sm font-bold text-[#141816]">
                بیشترین تماس‌ها و مدت مکالمه بر اساس مخاطب
              </h3>
              {!analytics || analytics.topContacts.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5A635E]">هنوز تماسی ثبت نشده است.</p>
              ) : (
                <div className="space-y-2.5">
                  {analytics.topContacts.map((item, idx) => (
                    <div
                      key={item.contactId}
                      className="flex items-center justify-between rounded-lg border border-[#E2E5E0] bg-[#F6F7F5]/60 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="ml-2 font-mono-num font-bold text-[#0F6E64]">#{idx + 1}</span>
                        <span className="font-semibold text-[#141816]">{item.name}</span>
                        {item.companyName && (
                          <span className="mr-1.5 text-[#5A635E]">· {item.companyName}</span>
                        )}
                      </div>
                      <div className="font-mono-num text-[#141816]">
                        <strong>{item.callCount} تماس</strong> ·{' '}
                        <span className="text-[#0F6E64]">{formatDurationFa(item.totalMinutes * 60)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Calls by weekday */}
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-4 lg:col-span-6">
              <h3 className="mb-3 border-b border-[#E2E5E0] pb-2 text-sm font-bold text-[#141816]">
                پراکندگی تماس‌ها در روزهای هفته
              </h3>
              <div className="space-y-2.5">
                {analytics?.byWeekday.map((day) => {
                  const pct = Math.round((day.calls / maxWeekdayCalls) * 100);
                  return (
                    <div key={day.dayIndex} className="flex items-center gap-3 text-xs">
                      <span className="w-16 font-medium text-[#141816]">{day.dayName}</span>
                      <div className="h-3 flex-1 overflow-hidden rounded-full bg-[#EAECE8]">
                        <div
                          className="h-full rounded-full bg-[#0F6E64]"
                          style={{ width: `${day.calls > 0 ? Math.max(8, pct) : 0}%` }}
                        />
                      </div>
                      <span className="w-24 text-left font-mono-num text-[#5A635E]">
                        {day.calls} تماس ({day.minutes} د)
                      </span>
                    </div>
                  );
                })}
              </div>

              <h4 className="mb-2 mt-5 border-t border-[#E2E5E0] pt-3 text-xs font-semibold text-[#141816]">
                ساعات پرترافیک تماس در روز
              </h4>
              <div className="flex h-24 items-end gap-1.5 pt-2">
                {analytics?.byHour.slice(7, 22).map((h) => {
                  const heightPct = h.calls > 0 ? Math.max(20, Math.round((h.calls / maxHourCalls) * 100)) : 8;
                  return (
                    <div key={h.hour} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                      <div className="flex w-full flex-1 items-end">
                        <div
                          title={`ساعت ${h.hour}: ${h.calls} تماس`}
                          className={`w-full rounded-t transition-all ${
                            h.calls > 0 ? 'bg-[#0F6E64]' : 'bg-[#EAECE8]'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span className="font-mono-num text-[10px] text-[#5A635E]">{h.hour}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
