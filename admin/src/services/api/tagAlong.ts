// Staff API for Tag Along (car owners who sell empty seats). Mounted at /api/admin/tag.
import api from './index';
const d = <T>(p: Promise<any>): Promise<T> => p.then((r) => r.data.data as T);

export type HostStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
export interface TagHostRow {
  id: string; userId: string; status: HostStatus; strikes: number; ratingAvg: number; ratingCount: number; completedTrips: number;
  rejectionReason: string | null; approvedAt: string | null; licenceNumber: string | null; licenceExpiry: string | null; createdAt: string;
  hasId: boolean; hasSelfie: boolean; hasLicence: boolean;
  user: { id: string; publicId: string | null; firstName: string; lastName: string; email: string; phone: string | null; countryCode: string };
  vehicles: { id: string; plate: string; make: string; model: string; colour: string; year: number | null; seatsOffered: number; photoUrls: string[] }[];
}
export interface TagHostList { hosts: TagHostRow[]; total: number; page: number; pages: number; counts: Partial<Record<HostStatus, number>> }

export const tagAdminAPI = {
  hosts: (params: { status?: HostStatus; q?: string; page?: number }) => d<TagHostList>(api.get('/tag/hosts', { params })),
  approve: (id: string) => d<any>(api.post(`/tag/hosts/${id}/approve`)),
  reject: (id: string, reason: string) => d<any>(api.post(`/tag/hosts/${id}/reject`, { reason })),
  suspend: (id: string, reason: string) => d<any>(api.post(`/tag/hosts/${id}/suspend`, { reason })),
  reinstate: (id: string) => d<any>(api.post(`/tag/hosts/${id}/reinstate`)),
};
