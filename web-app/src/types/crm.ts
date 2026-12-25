export interface WorkingHours {
  enabled: boolean;
  startTime: string; // "09:00"
  endTime: string;   // "18:00"
  breakStart?: string; // "13:30"
  breakEnd?: string;   // "15:00"
  /** 0=Saturday, 1=Sunday, 2=Monday, 3=Tuesday, 4=Wednesday, 5=Thursday, 6=Friday */
  workDays: number[];
  note?: string;
}

export interface Notebook {
  id: string;
  name: string;
  slug: string;
  description: string;
  color: string;
  isPrivate: boolean;
  ownerEmail: string;
  sortOrder: number;
  createdAt: number;
}

export interface Project {
  id: string;
  notebookId: string;
  name: string;
  status: 'active' | 'completed' | 'archived';
  createdAt: number;
}

export interface Contact {
  id: string;
  syncId: string;
  teamId: string;
  notebookId: string;
  projectId: string | null;
  companyName: string;
  name: string;
  role: string;
  phone: string;
  extraPhones: string[];
  note: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  locationSource: string | null;
  workingHours: WorkingHours;
  isIncomplete: boolean;
  interactionCount: number;
  totalCallSeconds: number;
  callCount: number;
  receiptCount: number;
  lastInteractionAt: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface InteractionLog {
  id: string;
  contactId: string;
  authorEmail: string;
  authorName: string;
  type: 'note' | 'voice' | 'transfer' | 'call' | 'receipt' | 'system';
  summary: string;
  createdAt: number;
}

export interface CallLog {
  id: string;
  contactId: string;
  memberEmail: string;
  memberName: string;
  direction: 'outgoing' | 'incoming';
  durationSeconds: number;
  outcome: string;
  startedAt: number;
}

export interface FollowUp {
  id: string;
  contactId: string;
  title: string;
  dueAt: number;
  remindDaysBefore: number;
  status: 'pending' | 'done' | 'snoozed';
  outcomeNote: string;
  assignedTo: string;
  createdAt: number;
}

export interface ReceiptItem {
  id: string;
  contactId: string | null;
  notebookId: string | null;
  projectId?: string | null;
  kind: 'sms_receipt' | 'photo_receipt' | 'document';
  title: string;
  amountToman: number | null;
  direction: 'واریز' | 'برداشت' | 'نامشخص';
  trackingCode: string;
  bankName: string;
  cardLast4: string;
  rawText: string;
  fileDataUrl: string | null;
  receiptDateText: string;
  uploadedBy: string;
  createdAt: number;
}

export interface TeamMember {
  email: string;
  name: string;
  role: string;
  online?: boolean;
  lastSeenAt?: number;
}

export interface CallAnalyticsSummary {
  totalCalls: number;
  totalMinutes: number;
  topContacts: Array<{
    contactId: string;
    name: string;
    companyName: string;
    phone: string;
    callCount: number;
    totalMinutes: number;
    lastCallAt: number;
  }>;
  byWeekday: Array<{ dayIndex: number; dayName: string; calls: number; minutes: number }>;
  byHour: Array<{ hour: number; calls: number }>;
}

export interface PoyaraBundle {
  format: 'poyara-bundle-v2';
  exportedAt: number;
  exportedBy: string;
  scopeLabel: string;
  notebooks: Notebook[];
  projects: Project[];
  contacts: Contact[];
  interactions: InteractionLog[];
  followUps: FollowUp[];
  receipts: ReceiptItem[];
}
