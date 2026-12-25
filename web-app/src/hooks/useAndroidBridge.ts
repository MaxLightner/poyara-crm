import { useEffect } from 'react';
import type { Contact } from '../types/crm';

export interface PoyaraAndroidBridgeApi {
  syncContactsJson?: (contactsJson: string) => void;
  dialNumber?: (phone: string) => void;
  requestCallerIdRole?: () => void;
  getPwaUrl?: () => string;
  setPwaUrl?: (url: string) => void;
  isNativeShell?: () => boolean;
}

declare global {
  interface Window {
    PoyaraAndroidBridge?: PoyaraAndroidBridgeApi;
  }
}

export function isRunningInAndroidShell(): boolean {
  return typeof window !== 'undefined' && Boolean(window.PoyaraAndroidBridge);
}

export function useAndroidNativeSync(contacts: Contact[]) {
  useEffect(() => {
    const bridge = window.PoyaraAndroidBridge;
    if (!bridge?.syncContactsJson || contacts.length === 0) return;

    try {
      const compact = contacts.map((c) => ({
        syncId: c.syncId || c.id,
        name: c.name,
        phone: c.phone,
        extraPhones: c.extraPhones,
        company: c.companyName,
        role: c.role,
        note: c.note,
        latitude: c.latitude,
        longitude: c.longitude,
        updatedAt: c.updatedAt,
      }));
      bridge.syncContactsJson(JSON.stringify(compact));
    } catch {
      // ignore bridge errors outside native WebView
    }
  }, [contacts]);
}
