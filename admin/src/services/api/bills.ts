// Staff API for bill payments (airtime, data, electricity, cable TV): settings + earnings. Mounted at /api/bills/admin.
import api from './index';
const d = <T>(p: Promise<any>): Promise<T> => p.then((r) => r.data.data as T);

export interface FeeRule { flat: number; pct: number; min: number; max: number }
export interface BillCategorySetting { id: string; enabled: boolean; supported: boolean; fee: FeeRule }
export interface BillSettings {
  enabled: boolean;            // live for customers right now
  switchedOn: boolean;         // what the Live/Off switch says (may be blocked by the two flags below)
  envLocked: boolean;          // server has BILLS_ENABLED=false: the switch cannot turn bills on
  providerConfigured: boolean; // the payment provider has credentials
  limits: { min: number; max: number };
  categories: BillCategorySetting[];
}
export interface BillEarnings {
  since: string; completed: number; failed: number; open: number; volume: number; fees: number;
  byCategory: { category: string; orders: number; volume: number; fees: number }[];
}

export const billsAdminAPI = {
  settings: () => d<BillSettings>(api.get('/bills/admin/settings')),
  save: (body: { enabled?: boolean; fees?: Record<string, FeeRule>; categories?: string[] }) => d<BillSettings>(api.put('/bills/admin/settings', body)),
  earnings: (since?: string) => d<BillEarnings>(api.get('/bills/admin/earnings', { params: { since } })),
};
