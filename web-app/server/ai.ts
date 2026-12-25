import { GoogleGenAI, Type } from '@google/genai';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface AiCrmExtraction {
  name: string | null;
  companyName: string | null;
  role: string | null;
  phones: string[];
  notebookSuggestion: string | null;
  address: string | null;
  noteSummary: string | null;
  workingHoursText: string | null;
  followUp: {
    title: string;
    dateIso: string | null;
    timeLocal: string | null;
    remindDaysBefore: number;
  } | null;
  receipt: {
    isReceipt: boolean;
    amountToman: number | null;
    direction: 'واریز' | 'برداشت' | 'نامشخص';
    trackingCode: string | null;
    bankName: string | null;
    cardLast4: string | null;
    receiptDateText: string | null;
  } | null;
  questions: string[];
}

export async function extractCrmWithGemini(params: {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  imageBase64?: string;
  imageMimeType?: string;
  currentContactName?: string;
  notebookNames?: string[];
}): Promise<AiCrmExtraction> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('کلید Gemini در تنظیمات محیطی تنظیم نشده است؛ پردازش محلی استفاده شد.');
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.audioBase64 && params.audioMimeType) {
    parts.push({ inlineData: { mimeType: params.audioMimeType, data: params.audioBase64 } });
  }
  if (params.imageBase64 && params.imageMimeType) {
    parts.push({ inlineData: { mimeType: params.imageMimeType, data: params.imageBase64 } });
  }

  const nowTehran = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Tehran' });
  parts.push({
    text: JSON.stringify({
      current_tehran_datetime: nowTehran,
      current_contact_name: params.currentContactName || null,
      available_notebooks: params.notebookNames || ['ساختمان و اجرا', 'مبلمان و چوب', 'کابینت و دکوراسیون'],
      user_input: params.text || '',
    }),
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction: [
        'You are the Persian CRM extraction assistant for Poyara CRM.',
        'Extract ALL structured details from unstructured Persian voice notes, business card photos, or Iranian bank SMS / transfer receipts.',
        'Convert Persian/Arabic digits to ASCII. Normalize Iranian mobile phones to 09xxxxxxxxx.',
        'If input is a bank receipt or payment SMS, convert Rial to Toman (divide by 10) when labeled ریال, and fill receipt fields accurately.',
        'Never invent unknown names, numbers, or dates. Return null for unknown fields.',
        'For follow-up reminders, use Gregorian YYYY-MM-DD and 24-hour HH:mm relative to current_tehran_datetime.',
      ].join('\n'),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, nullable: true },
          companyName: { type: Type.STRING, nullable: true },
          role: { type: Type.STRING, nullable: true },
          phones: { type: Type.ARRAY, items: { type: Type.STRING } },
          notebookSuggestion: { type: Type.STRING, nullable: true },
          address: { type: Type.STRING, nullable: true },
          noteSummary: { type: Type.STRING, nullable: true },
          workingHoursText: { type: Type.STRING, nullable: true },
          followUp: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              title: { type: Type.STRING },
              dateIso: { type: Type.STRING, nullable: true },
              timeLocal: { type: Type.STRING, nullable: true },
              remindDaysBefore: { type: Type.INTEGER },
            },
          },
          receipt: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              isReceipt: { type: Type.BOOLEAN },
              amountToman: { type: Type.INTEGER, nullable: true },
              direction: { type: Type.STRING },
              trackingCode: { type: Type.STRING, nullable: true },
              bankName: { type: Type.STRING, nullable: true },
              cardLast4: { type: Type.STRING, nullable: true },
              receiptDateText: { type: Type.STRING, nullable: true },
            },
          },
          questions: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as Partial<AiCrmExtraction>;
  return {
    name: parsed.name ?? null,
    companyName: parsed.companyName ?? null,
    role: parsed.role ?? null,
    phones: Array.isArray(parsed.phones) ? parsed.phones : [],
    notebookSuggestion: parsed.notebookSuggestion ?? null,
    address: parsed.address ?? null,
    noteSummary: parsed.noteSummary ?? null,
    workingHoursText: parsed.workingHoursText ?? null,
    followUp: parsed.followUp ?? null,
    receipt: parsed.receipt
      ? {
          isReceipt: Boolean(parsed.receipt.isReceipt),
          amountToman: parsed.receipt.amountToman ?? null,
          direction: (['واریز', 'برداشت', 'نامشخص'].includes(parsed.receipt.direction)
            ? parsed.receipt.direction
            : 'نامشخص') as 'واریز' | 'برداشت' | 'نامشخص',
          trackingCode: parsed.receipt.trackingCode ?? null,
          bankName: parsed.receipt.bankName ?? null,
          cardLast4: parsed.receipt.cardLast4 ?? null,
          receiptDateText: parsed.receipt.receiptDateText ?? null,
        }
      : null,
    questions: Array.isArray(parsed.questions) ? parsed.questions : [],
  };
}
