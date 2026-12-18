// Staff API for in-app trip chat: master Live/Off switch, rules and reported messages. Mounted at /api/chat/admin.
import api from './index';
const d = <T>(p: Promise<any>): Promise<T> => p.then((r) => r.data.data as T);

export interface ChatSettings { enabled: boolean; readOnlyMinutes: number; retentionDays: number; perMinute: number; phoneHandling: 'FLAG' | 'BLOCK' }
export interface ChatReport { id: string; reason: string | null; createdAt: string; reporterId: string; message: { id: string; kind: string; tripId: string; senderId: string; body: string; createdAt: string } }

export const chatAdminAPI = {
  settings: () => d<ChatSettings>(api.get('/chat/admin/settings')),
  save: (body: Partial<ChatSettings>) => d<ChatSettings>(api.put('/chat/admin/settings', body)),
  reports: () => d<{ reports: ChatReport[] }>(api.get('/chat/admin/reports')).then((r) => r.reports),
};
