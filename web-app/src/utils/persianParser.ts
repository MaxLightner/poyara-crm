import type { Contact, WorkingHours } from '../types/crm';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

const SPOKEN_DIGITS: Record<string, number> = {
  'صفر': 0,
  'یک': 1, 'یه': 1,
  'دو': 2,
  'سه': 3,
  'چهار': 4, 'چار': 4,
  'پنج': 5,
  'شش': 6, 'شیش': 6,
  'هفت': 7,
  'هشت': 8,
  'نه': 9, 'نُه': 9,
  'ده': 10,
  'یازده': 11,
  'دوازده': 12,
  'سیزده': 13,
  'چهارده': 14,
  'پانزده': 15, 'پونزده': 15,
  'شانزده': 16, 'شونزده': 16,
  'هفده': 17, 'هیفده': 17,
  'هجده': 18, 'هیجده': 18,
  'نوزده': 19,
  'بیست': 20,
  'سی': 30,
  'چهل': 40,
  'پنجاه': 50,
  'شصت': 60,
  'هفتاد': 70,
  'هشتاد': 80,
  'نود': 90,
  'صد': 100, 'یکصد': 100,
  'دویست': 200,
  'سیصد': 300,
  'چهارصد': 400,
  'پانصد': 500, 'پونصد': 500,
  'ششصد': 600,
  'هفتصد': 700,
  'هشتصد': 800,
  'نهصد': 900,
};

export const PERSIAN_WEEKDAYS = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
];

export function normalizePersianText(input: string): string {
  let out = '';
  const cleaned = (input || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ');
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const fa = PERSIAN_DIGITS.indexOf(ch);
    const ar = ARABIC_DIGITS.indexOf(ch);
    if (fa >= 0) out += String(fa);
    else if (ar >= 0) out += String(ar);
    else out += ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function canonicalIranPhone(raw: string): string | null {
  const digits = normalizePersianText(raw).replace(/[^\d]/g, '');
  if (/^09\d{9}$/.test(digits)) return digits;
  if (/^989\d{9}$/.test(digits)) return '0' + digits.slice(2);
  if (/^00989\d{9}$/.test(digits)) return '0' + digits.slice(4);
  if (/^9\d{9}$/.test(digits)) return '0' + digits;
  if (/^0[1-8]\d{8,9}$/.test(digits)) return digits;
  return null;
}

function extractSpokenMobile(normal: string): string | null {
  const cueMatches = Array.from(
    normal.matchAll(/(?:شماره(?: تلفن| موبایل| تماس| همراه)?|تلفنش|موبایلش|شماره اش|شماره‌اش)/g)
  );
  if (cueMatches.length === 0) return null;
  const lastCue = cueMatches[cueMatches.length - 1];
  const tail = normal.slice((lastCue.index ?? 0) + lastCue[0].length, (lastCue.index ?? 0) + lastCue[0].length + 190);
  const words = Array.from(tail.matchAll(/[\p{L}0-9]+/gu)).map((m) => m[0]).slice(0, 38);
  let digits = '';
  let started = false;
  let i = 0;
  while (i < words.length && digits.length < 14) {
    const w = words[i];
    const numFromWord = SPOKEN_DIGITS[w];
    const numFromDigits = /^\d{1,3}$/.test(w) ? Number(w) : undefined;
    const val = numFromWord !== undefined ? numFromWord : numFromDigits;
    if (val === undefined) {
      if (w === 'و' && started) {
        i++;
        continue;
      }
      if (started) break;
      i++;
      continue;
    }
    started = true;
    let merged = val;
    let skip = 0;
    if ((val >= 100 && val <= 900 && val % 100 === 0) || (val >= 20 && val <= 90 && val % 10 === 0)) {
      const nextOffset = words[i + 1] === 'و' ? 2 : 1;
      const nextWord = words[i + nextOffset];
      const nextVal = nextWord ? SPOKEN_DIGITS[nextWord] : undefined;
      const cap = val >= 100 ? 99 : 9;
      if (nextVal !== undefined && nextVal >= 1 && nextVal <= cap) {
        merged += nextVal;
        skip = nextOffset;
        if (val >= 100 && nextVal >= 20 && nextVal <= 90 && nextVal % 10 === 0) {
          const k = i + skip + 1;
          const lastOffset = words[k] === 'و' ? 1 : 0;
          const unitWord = words[k + lastOffset];
          const unitVal = unitWord ? SPOKEN_DIGITS[unitWord] : undefined;
          if (unitVal !== undefined && unitVal >= 1 && unitVal <= 9) {
            merged += unitVal;
            skip += 1 + lastOffset;
          }
        }
      }
    }
    digits += String(merged);
    i += 1 + skip;
    if (/^(?:09\d{9}|989\d{9}|00989\d{9}|9\d{9})$/.test(digits)) {
      return canonicalIranPhone(digits);
    }
  }
  return canonicalIranPhone(digits);
}

export function extractIranPhones(text: string): string[] {
  const normal = normalizePersianText(text);
  const direct = Array.from(
    normal.matchAll(/(?<!\d)(?:\+98|0098|98|0)?9(?:[\s\-]*\d){9}(?!\d)|(?<!\d)0[1-8]\d(?:[\s\-]*\d){7,8}(?!\d)/g)
  )
    .map((m) => canonicalIranPhone(m[0]))
    .filter((v): v is string => Boolean(v));

  const phoneHint = /(?:شماره|تلفن|موبایل|تماس|همراه)/.test(normal);
  const spoken = phoneHint ? extractSpokenMobile(normal) : null;
  const reversed = phoneHint
    ? Array.from(normal.matchAll(/(?<!\d)\d{11}(?!\d)/g))
        .map((m) => (canonicalIranPhone(m[0]) ? null : canonicalIranPhone(m[0].split('').reverse().join(''))))
        .filter((v): v is string => Boolean(v))
    : [];

  return Array.from(new Set([...direct, ...(spoken ? [spoken] : []), ...reversed]));
}

export interface LocalVoiceParseResult {
  name: string | null;
  companyName: string | null;
  role: string | null;
  phones: string[];
  notebookHint: string | null;
  correctName: boolean;
  correctPhone: boolean;
  correctCompany: boolean;
  followUpTitle: string | null;
  followUpOffsetDays: number | null;
  followUpTime: string | null;
}

const STOP_WORDS_AFTER_NAME = new Set([
  'مدیر', 'مدیرعامل', 'مسئول', 'مالک', 'معمار', 'طراح', 'نصاب', 'نجار', 'پیمانکار',
  'مجموعه', 'شرکت', 'فروشگاه', 'مبلمان', 'کابینت', 'ساختمان', 'پروژه',
  'شماره', 'تلفن', 'موبایل', 'تماس', 'فردا', 'امروز', 'سمت', 'شغل',
]);

export function parsePersianVoiceCommand(rawText: string): LocalVoiceParseResult {
  const text = normalizePersianText(rawText);
  const correcting = /(?:اشتباه|اصلاح|غلط|عوض کن|تغییر بده|صحیح|درست(?:ش)?)/.test(text);
  const phoneHint = /(?:شماره|تلفن|موبایل|تماس|همراه)/.test(text);

  const people = Array.from(text.matchAll(/(?:آقای|خانم|مهندس|استاد)\s+([\p{L}]{2,24})(?:\s+([\p{L}]{2,24}))?/gu))
    .map((m) => {
      const title = m[0].split(/\s+/)[0];
      const first = m[1];
      const second = m[2] && !STOP_WORDS_AFTER_NAME.has(m[2]) ? ` ${m[2]}` : '';
      return `${title} ${first}${second}`.trim();
    })
    .filter((p) => !/(?:شماره|مجموعه|فروشگاه|شرکت|فردا)$/.test(p));

  const companies = Array.from(
    text.matchAll(/(?:مبلمان|کابینت|فروشگاه|شرکت|مجموعه|گروه|برند|کارخانه|دفتر معماری|ساختمان|پروژه)\s+([\p{L}\d]{2,25})(?:\s+([\p{L}\d]{2,20}))?/gu)
  )
    .map((m) => {
      const firstPart = `${m[0].split(/\s+/)[0]} ${m[1]}`;
      const secondWord = m[2];
      if (!secondWord || STOP_WORDS_AFTER_NAME.has(secondWord) || /^(?:ساعت|برای|تا|از|در|با)$/.test(secondWord)) {
        return firstPart.trim();
      }
      return `${firstPart} ${secondWord}`.trim();
    })
    .filter((c) => !/(?:شماره|آقای|خانم)$/.test(c));

  const roleMatch = text.match(/(?:سمت(?:ش)?|شغل(?:ش)?)\s+([\p{L}\s]{2,30})|(مدیرعامل|مدیر فروش|مدیر پروژه|مالک|معمار|طراح|نصاب|نجار|پیمانکار|مسئول خرید)/u);
  const role = (roleMatch?.[1] || roleMatch?.[2] || '').trim() || null;

  const phones = extractIranPhones(text);

  let notebookHint: string | null = null;
  if (/ساختمان|پروژه|برج|آرماتور|بتن|تاسیسات|پیمانکار/.test(text)) notebookHint = 'ساختمان';
  else if (/مبل|مبلمان|سرویس خواب|راحتی|کلاف/.test(text)) notebookHint = 'مبلمان';
  else if (/کابینت|ام دی اف|mdf|کمد|آشپزخانه/.test(text)) notebookHint = 'کابینت';
  else if (/معمار|طراحی داخلی|دکوراسیون/.test(text)) notebookHint = 'معماری';

  const correctCompany = correcting && /(?:مجموعه|فروشگاه|شرکت|برند)/.test(text);
  const correctName = correcting && /(?:اسم|نام|آقای|خانم|مشتری)/.test(text) && !correctCompany;
  const correctPhone = correcting && phoneHint;

  // Follow-up time detection
  let followUpOffsetDays: number | null = null;
  if (/پس ?فردا/.test(text)) followUpOffsetDays = 2;
  else if (/فردا/.test(text)) followUpOffsetDays = 1;
  else if (/امروز/.test(text)) followUpOffsetDays = 0;

  let followUpTime: string | null = null;
  const timeMatch = text.match(/ساعت\s*(\d{1,2})(?::(\d{2})|\s*و\s*نیم)?\s*(صبح|ظهر|بعدازظهر|عصر|شب)?/);
  if (timeMatch) {
    let h = Number(timeMatch[1]);
    const m = timeMatch[2] ? Number(timeMatch[2]) : /نیم/.test(timeMatch[0]) ? 30 : 0;
    const period = timeMatch[3] || '';
    if ((period === 'عصر' || period === 'بعدازظهر' || period === 'شب') && h < 12) h += 12;
    if (!period && h >= 1 && h <= 6) h += 12; // Business afternoon heuristic
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      followUpTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  const followUpTitle =
    /(?:جلسه|قرار|پیگیری|تماس|بازدید|ملاقات)/.test(text)
      ? (text.match(/(?:جلسه|قرار|پیگیری|بازدید)[^.!؟\n]{0,60}/)?.[0]?.trim() || 'پیگیری مشتری')
      : null;

  return {
    name: correctName ? people[people.length - 1] ?? null : people[0] ?? null,
    companyName: correctCompany ? companies[companies.length - 1] ?? null : companies[0] ?? null,
    role,
    phones,
    notebookHint,
    correctName,
    correctPhone,
    correctCompany,
    followUpTitle,
    followUpOffsetDays,
    followUpTime,
  };
}

export interface ParsedBankSms {
  isLikelyReceipt: boolean;
  amountToman: number | null;
  direction: 'واریز' | 'برداشت' | 'نامشخص';
  trackingCode: string;
  bankName: string;
  cardLast4: string;
  receiptDateText: string;
}

const KNOWN_BANKS = [
  'ملت', 'ملی', 'صادرات', 'تجارت', 'سپه', 'پاسارگاد', 'سامان', 'پارسیان',
  'کشاورزی', 'مسکن', 'رفاه', 'شهر', 'سینا', 'اقتصاد نوین', 'آینده', 'بلوبانک', 'رسالت', 'مهر ایران',
];

export function parseBankSms(rawText: string): ParsedBankSms {
  const text = normalizePersianText(rawText);
  const hasBankCue = /(?:واریز|انتقال|برداشت|کارت به کارت|شبا|پایا|ساتنا|پیگیری|مانده|حساب|تومان|ریال|بانک)/.test(text);

  let direction: 'واریز' | 'برداشت' | 'نامشخص' = 'نامشخص';
  if (/واریز|بستانکار|دریافت وجه|\+[\d,]+/.test(text)) direction = 'واریز';
  else if (/برداشت|انتقال وجه|خرید|بدهکار|کسر|-[\d,]+/.test(text)) direction = 'برداشت';

  let amountToman: number | null = null;
  const explicitCurrencyMatch = text.match(/(?:مبلغ[:\s]*|[+-]\s*)?([\d,٬]{4,18})\s*(تومان|ریال)/);
  if (explicitCurrencyMatch) {
    const numeric = Number(explicitCurrencyMatch[1].replace(/[,٬]/g, ''));
    if (Number.isFinite(numeric) && numeric >= 1000) {
      amountToman = explicitCurrencyMatch[2] === 'ریال' ? Math.round(numeric / 10) : numeric;
    }
  } else {
    const labeledAmountMatch = text.match(/(?:مبلغ|واریز|انتقال|برداشت)[:\s+-]*([\d,٬]{5,18})(?!\s*\*)/);
    if (labeledAmountMatch) {
      const numeric = Number(labeledAmountMatch[1].replace(/[,٬]/g, ''));
      if (Number.isFinite(numeric) && numeric >= 10_000) {
        amountToman = /ریال/.test(text) ? Math.round(numeric / 10) : numeric;
      }
    }
  }

  const trackingMatch = text.match(/(?:کد ?پیگیری|شماره ?پیگیری|شماره ?ارجاع|پیگیری|مرجع|رهگیری)[:\s#-]*([A-Za-z0-9]{5,20})/);
  const trackingCode = trackingMatch?.[1] || '';

  const cardMatch = text.match(/(?:کارت|شماره کارت|حساب)[^\d]{0,16}(?:\d{4}[*\-xX]{4,8}|\*{4,8})(\d{4})|(\d{4})\*{4,8}\d{4}/);
  const cardLast4 = cardMatch?.[1] || (cardMatch?.[2] ? text.match(/\*{4,8}(\d{4})/)?.[1] || '' : '');

  const bankName = KNOWN_BANKS.find((b) => text.includes(b)) || '';

  const dateMatch = text.match(/(\d{4}\/\d{1,2}\/\d{1,2}(?:\s+\d{1,2}:\d{2})?|\d{2}\/\d{1,2}\/\d{1,2})/);
  const timeMatch = text.match(/(\d{1,2}:\d{2})/);
  const receiptDateText = dateMatch?.[1] || timeMatch?.[1] || '';

  return {
    isLikelyReceipt: hasBankCue && (amountToman !== null || Boolean(trackingCode) || Boolean(bankName)),
    amountToman,
    direction,
    trackingCode,
    bankName,
    cardLast4,
    receiptDateText,
  };
}

export interface InteractionScoreResult {
  score: number;
  daysSinceLast: number;
  isStale: boolean;
}

export function computeInteractionScore(
  contact: Pick<Contact, 'callCount' | 'totalCallSeconds' | 'receiptCount' | 'interactionCount' | 'lastInteractionAt'>,
  nowMs: number = Date.now()
): InteractionScoreResult {
  const daysSinceLast = Math.max(0, (nowMs - (contact.lastInteractionAt || nowMs)) / 86_400_000);
  const callMinutes = (contact.totalCallSeconds || 0) / 60;
  const activityWeight =
    1 +
    (contact.callCount || 0) * 4 +
    callMinutes * 0.6 +
    (contact.receiptCount || 0) * 4.5 +
    (contact.interactionCount || 0) * 2;
  const decay = 1 / (1 + daysSinceLast * 0.14);
  const score = Math.round(activityWeight * decay * 100) / 100;
  return {
    score,
    daysSinceLast: Math.floor(daysSinceLast),
    isStale: daysSinceLast >= 30,
  };
}

export interface CallableEvaluation {
  status: 'callable' | 'closing_soon' | 'outside_hours' | 'unconfigured';
  label: string;
  windowText: string;
}

function parseMinutesOfDay(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function getTehranTimeParts(date: Date = new Date()): { persianDayIndex: number; minutesOfDay: number; hhmm: string } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value || 'Sat';
  const hourStr = parts.find((p) => p.type === 'hour')?.value || '12';
  const minStr = parts.find((p) => p.type === 'minute')?.value || '00';
  const map: Record<string, number> = { Sat: 0, Sun: 1, Mon: 2, Tue: 3, Wed: 4, Thu: 5, Fri: 6 };
  const h = Number(hourStr) % 24;
  const m = Number(minStr);
  return {
    persianDayIndex: map[weekdayStr] ?? 0,
    minutesOfDay: h * 60 + m,
    hhmm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
  };
}

export function evaluateCallableStatus(workingHours: WorkingHours | undefined | null, now: Date = new Date()): CallableEvaluation {
  if (!workingHours || !workingHours.enabled) {
    return {
      status: 'unconfigured',
      label: 'ساعت تماس آزاد',
      windowText: 'ساعت اختصاصی ثبت نشده',
    };
  }
  const start = parseMinutesOfDay(workingHours.startTime);
  const end = parseMinutesOfDay(workingHours.endTime);
  if (start === null || end === null || end <= start) {
    return {
      status: 'unconfigured',
      label: 'ساعت نامعتبر',
      windowText: 'بازه ساعتی را بررسی کنید',
    };
  }
  const windowText = `${workingHours.startTime} تا ${workingHours.endTime}`;
  const { persianDayIndex, minutesOfDay } = getTehranTimeParts(now);

  if (!workingHours.workDays.includes(persianDayIndex)) {
    return {
      status: 'outside_hours',
      label: `امروز (${PERSIAN_WEEKDAYS[persianDayIndex]}) خارج از برنامه کاری`,
      windowText,
    };
  }

  const breakStart = workingHours.breakStart ? parseMinutesOfDay(workingHours.breakStart) : null;
  const breakEnd = workingHours.breakEnd ? parseMinutesOfDay(workingHours.breakEnd) : null;
  if (breakStart !== null && breakEnd !== null && minutesOfDay >= breakStart && minutesOfDay < breakEnd) {
    return {
      status: 'outside_hours',
      label: `زمان استراحت (${workingHours.breakStart} تا ${workingHours.breakEnd})`,
      windowText,
    };
  }

  if (minutesOfDay < start || minutesOfDay >= end) {
    return {
      status: 'outside_hours',
      label: `خارج از ساعت تماس (${windowText})`,
      windowText,
    };
  }

  if (end - minutesOfDay <= 30) {
    return {
      status: 'closing_soon',
      label: `نزدیک پایان ساعت تماس (${windowText})`,
      windowText,
    };
  }

  return {
    status: 'callable',
    label: `الان مناسب تماس است (${windowText})`,
    windowText,
  };
}

export function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export interface NearbyContactItem {
  contact: Contact;
  distanceMeters: number;
}

export function filterNearbyContacts(
  contacts: Contact[],
  userLat: number,
  userLon: number,
  radiusMeters: number
): NearbyContactItem[] {
  return contacts
    .filter((c): c is Contact & { latitude: number; longitude: number } =>
      typeof c.latitude === 'number' && typeof c.longitude === 'number'
    )
    .map((contact) => ({
      contact,
      distanceMeters: haversineDistanceMeters(userLat, userLon, contact.latitude, contact.longitude),
    }))
    .filter((item) => item.distanceMeters <= radiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

export function formatDistanceFa(meters: number): string {
  if (meters < 1000) return `${meters} متر`;
  return `${(meters / 1000).toFixed(1)} کیلومتر`;
}

export function formatDurationFa(totalSeconds: number): string {
  if (totalSeconds <= 0) return '۰ دقیقه';
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs} ثانیه`;
  if (secs === 0) return `${mins} دقیقه`;
  return `${mins} دقیقه و ${secs} ثانیه`;
}

export function computeFollowUpTimestamp(
  offsetDays: number,
  timeHHmm: string | null | undefined,
  nowMs: number = Date.now()
): number {
  const safeOffset = Number.isFinite(offsetDays) ? Math.max(0, Math.round(offsetDays)) : 1;
  const parsed = timeHHmm ? parseMinutesOfDay(timeHHmm) : null;
  const targetMinutes = parsed !== null ? parsed : 10 * 60; // default 10:00
  const hour = Math.floor(targetMinutes / 60);
  const minute = targetMinutes % 60;

  // Compute Tehran (+03:30) wall-clock target date accurately in UTC
  const tehranOffsetMs = (3 * 60 + 30) * 60_000;
  const tehranNow = new Date(nowMs + tehranOffsetMs);
  const year = tehranNow.getUTCFullYear();
  const month = tehranNow.getUTCMonth();
  const day = tehranNow.getUTCDate() + safeOffset;

  const targetUtcMs = Date.UTC(year, month, day, hour, minute, 0, 0) - tehranOffsetMs;
  if (targetUtcMs <= nowMs && safeOffset === 0 && parsed === null) {
    return targetUtcMs + 2 * 3600_000;
  }
  return targetUtcMs;
}

const GENERIC_ADDRESS_WORDS = new Set([
  'خیابان', 'بلوار', 'کوچه', 'پلاک', 'واحد', 'طبقه', 'ساختمان', 'نبش',
  'ابتدای', 'بین', 'تقاطع', 'میدان', 'چهارراه', 'سه راه', 'مشهد', 'تهران', 'ایران',
]);

export interface AreaContactMatch {
  contact: Contact;
  distanceMeters: number | null;
  matchedByText: boolean;
}

export function searchAddressAndAreaContacts(
  contacts: Contact[],
  options: {
    addressQuery?: string;
    centerLat?: number | null;
    centerLon?: number | null;
    radiusMeters?: number;
  }
): AreaContactMatch[] {
  const rawQuery = normalizePersianText(options.addressQuery || '').toLowerCase();
  const tokens = rawQuery
    .split(/[\s,،\-/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !GENERIC_ADDRESS_WORDS.has(t));

  const hasCenter =
    typeof options.centerLat === 'number' &&
    typeof options.centerLon === 'number' &&
    Number.isFinite(options.centerLat) &&
    Number.isFinite(options.centerLon);
  const radius = options.radiusMeters ?? 2000;

  const results: AreaContactMatch[] = [];
  for (const contact of contacts) {
    const distance =
      hasCenter && typeof contact.latitude === 'number' && typeof contact.longitude === 'number'
        ? haversineDistanceMeters(options.centerLat!, options.centerLon!, contact.latitude, contact.longitude)
        : null;

    const inRadius = distance !== null && distance <= radius;
    const searchable = normalizePersianText(
      [contact.address, contact.note, contact.companyName, contact.name].filter(Boolean).join(' ')
    ).toLowerCase();

    const matchedByText =
      rawQuery.length >= 2 &&
      (searchable.includes(rawQuery) || (tokens.length > 0 && tokens.every((tok) => searchable.includes(tok))));

    if (inRadius || matchedByText) {
      results.push({
        contact,
        distanceMeters: distance,
        matchedByText,
      });
    }
  }

  return results.sort((a, b) => {
    if (a.matchedByText !== b.matchedByText && rawQuery.length >= 2) {
      return a.matchedByText ? -1 : 1;
    }
    if (a.distanceMeters !== null && b.distanceMeters !== null) {
      return a.distanceMeters - b.distanceMeters;
    }
    if (a.distanceMeters !== null) return -1;
    if (b.distanceMeters !== null) return 1;
    return b.contact.lastInteractionAt - a.contact.lastInteractionAt;
  });
}

