import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalIranPhone,
  computeFollowUpTimestamp,
  computeInteractionScore,
  evaluateCallableStatus,
  extractIranPhones,
  filterNearbyContacts,
  getTehranTimeParts,
  haversineDistanceMeters,
  normalizePersianText,
  parseBankSms,
  parsePersianVoiceCommand,
  searchAddressAndAreaContacts,
} from './persianParser';
import type { Contact, WorkingHours } from '../types/crm';

test('normalizes Persian/Arabic digits and Yeh/Kaf', () => {
  assert.equal(normalizePersianText('آقاي كريمي ۰۹۱۵۰۰۰۰۰۰۱'), 'آقای کریمی 09150000001');
});

test('extracts spoken Persian numbers and reversed 11-digit numbers', () => {
  const spoken = 'نام مشتری آقای احمدی شماره تلفن صفر نهصد و پانزده صفر صفر صفر صفر صفر صفر یک';
  assert.deepEqual(extractIranPhones(spoken), ['09150000001']);
  assert.equal(canonicalIranPhone('+98 912 345 6789'), '09123456789');
  const reversed = 'شماره تماس 10000005190';
  assert.deepEqual(extractIranPhones(reversed), ['09150000001']);
});

test('parses Persian voice commands for contact, company, role, notebook, and follow-up', () => {
  const parsed = parsePersianVoiceCommand(
    'آقای رضایی مدیر فروش مجموعه مبلمان نمونه شماره ۰۹۱۵۰۰۰۰۰۰۲ فردا ساعت ۴ عصر جلسه داریم'
  );
  assert.equal(parsed.name, 'آقای رضایی');
  assert.equal(parsed.companyName, 'مجموعه مبلمان نمونه');
  assert.equal(parsed.role, 'مدیر فروش');
  assert.deepEqual(parsed.phones, ['09150000002']);
  assert.equal(parsed.notebookHint, 'مبلمان');
  assert.equal(parsed.followUpOffsetDays, 1);
  assert.equal(parsed.followUpTime, '16:00');
});

test('stops company name cleanly before temporal cue words like فردا and ساعت', () => {
  const parsed = parsePersianVoiceCommand('پروژه نمونه فردا ساعت ۱۱ پیش‌فاکتور بفرست');
  assert.equal(parsed.companyName, 'پروژه نمونه');
  assert.equal(parsed.followUpOffsetDays, 1);
  assert.equal(parsed.followUpTime, '11:00');
});

test('computes exact Tehran follow-up timestamp preserving extracted HH:mm', () => {
  // 2026-11-16 10:00 Tehran = 06:30 UTC
  const now = Date.parse('2026-11-16T06:30:00Z');
  const due = computeFollowUpTimestamp(1, '11:30', now);
  const parts = getTehranTimeParts(new Date(due));
  assert.equal(parts.hhmm, '11:30');
  // Next day -> ~25.5 hours later
  assert.equal(Math.round((due - now) / 60_000), 25 * 60 + 30);
});

test('parses Iranian bank SMS payment receipts accurately', () => {
  const sms = 'بانک ملت\nواریز به حساب *1234\nمبلغ: 45,000,000 ریال\nکارت مبدا: 6104****0000\nکد پیگیری: 0000000\n1405/08/25 14:20';
  const result = parseBankSms(sms);
  assert.equal(result.isLikelyReceipt, true);
  assert.equal(result.bankName, 'ملت');
  assert.equal(result.direction, 'واریز');
  assert.equal(result.amountToman, 4_500_000);
  assert.equal(result.trackingCode, '0000000');
  assert.equal(result.cardLast4, '0000');
});

test('ranks frequent recent contacts higher than stale contacts regardless of alphabet', () => {
  const now = 1_794_900_000_000;
  const active = computeInteractionScore(
    { callCount: 12, totalCallSeconds: 1800, receiptCount: 3, interactionCount: 15, lastInteractionAt: now - 3600_000 },
    now
  );
  const stale = computeInteractionScore(
    { callCount: 2, totalCallSeconds: 120, receiptCount: 0, interactionCount: 2, lastInteractionAt: now - 45 * 86_400_000 },
    now
  );
  assert.ok(active.score > stale.score);
  assert.equal(active.isStale, false);
  assert.equal(stale.isStale, true);
});

test('evaluates callable hours in Asia/Tehran', () => {
  const wh: WorkingHours = {
    enabled: true,
    startTime: '09:00',
    endTime: '18:00',
    breakStart: '13:30',
    breakEnd: '14:30',
    workDays: [0, 1, 2, 3, 4, 5], // Sat-Thu
  };
  const inside = evaluateCallableStatus(wh, new Date('2026-11-16T07:00:00Z'));
  assert.equal(inside.status, 'callable');

  const onBreak = evaluateCallableStatus(wh, new Date('2026-11-16T10:30:00Z'));
  assert.equal(onBreak.status, 'outside_hours');

  const friday = evaluateCallableStatus(wh, new Date('2026-11-20T07:00:00Z'));
  assert.equal(friday.status, 'outside_hours');
});

test('filters nearby contacts within radius and matches written street addresses without GPS', () => {
  const base = {
    syncId: 's', teamId: 't', notebookId: 'n', projectId: null, companyName: '',
    role: '', extraPhones: [], note: '', locationSource: null,
    workingHours: { enabled: false, startTime: '09:00', endTime: '18:00', workDays: [0,1,2,3,4,5] },
    isIncomplete: false, interactionCount: 1, totalCallSeconds: 0, callCount: 0, receiptCount: 0,
    lastInteractionAt: 1, createdBy: 'u', createdAt: 1, updatedAt: 1,
  };
  const near: Contact = { ...base, id: '1', name: 'نزدیک', phone: '09150000001', address: 'مشهد، بلوار سجاد', latitude: 36.298, longitude: 59.590 };
  const textOnly: Contact = { ...base, id: '3', name: 'آدرس متنی', phone: '09150000003', address: 'بلوار سجاد، بهارستان ۱۰', latitude: null, longitude: null };
  const far: Contact = { ...base, id: '2', name: 'دور', phone: '09150000002', address: 'جاده شاندیز', latitude: 36.380, longitude: 59.650 };
  const dist = haversineDistanceMeters(36.297, 59.589, near.latitude!, near.longitude!);
  assert.ok(dist < 500);

  const res = filterNearbyContacts([far, near, textOnly], 36.297, 59.589, 2000);
  assert.equal(res.length, 1);
  assert.equal(res[0].contact.id, '1');

  const combined = searchAddressAndAreaContacts([far, near, textOnly], {
    addressQuery: 'بلوار سجاد',
    centerLat: 36.297,
    centerLon: 59.589,
    radiusMeters: 2000,
  });
  assert.deepEqual(combined.map((x) => x.contact.id), ['1', '3']);
});

