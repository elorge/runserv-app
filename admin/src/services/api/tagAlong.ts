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

export type RouteStatus = 'PENDING_REVIEW' | 'ACTIVE' | 'PAUSED' | 'REJECTED' | 'CLOSED';
export interface TagRouteRow {
  id: string; status: RouteStatus; countryCode: string; currency: string; distanceKm: number | null; daysOfWeek: number; outboundTime: string; returnTime: string | null;
  seats: number; seatPrice: number; returnSeatPrice: number | null; reviewNote: string | null; createdAt: string; startsOn: string; endsOn: string | null;
  origin: { label: string; lat: number; lng: number }; destination: { label: string; lat: number; lng: number };
  feePercentOverride: number | null; priceCapOverride: number | null; priceFloorOverride: number | null;
  etaFactor: number | null; etaSamples: number;
  pickupPoints: { id: string; label: string; offsetMinutes: number }[];
  vehicle?: { plate: string; make: string; model: string; colour: string };
  band: { min: number; max: number }; defaultFeePercent: number;
  host: { id: string; userId: string; status: HostStatus; completedTrips: number; strikes: number; user: { id: string; publicId: string | null; firstName: string; lastName: string; phone: string | null } };
}
export interface TagRouteList { routes: TagRouteRow[]; total: number; page: number; pages: number; counts: Partial<Record<RouteStatus, number>> }

export interface TagTripRow { lastLocationAt?: string | null; startedAt?: string | null; payoutDueAt?: string | null; payoutDoneAt?: string | null; id: string; direction: 'OUTBOUND' | 'RETURN'; departAt: string; status: string; seats: number; seatsTaken: number; seatPrice: number; feePercent: number; currency: string; from: string; to: string; host: { name: string; publicId: string | null; phone: string | null } }
export interface TagBookingRow { id: string; reference: string; status: string; total: number; seatPrice: number; serviceFee: number; currency: string; createdAt: string; commuter: { name: string; publicId: string | null; phone: string | null }; trip: { id: string; departAt: string; status: string; from: string; to: string } }
export interface Paged { total: number; page: number; pages: number }

export const tagAdminAPI = {
  trips: (params: { status?: string; when?: 'upcoming' | 'past' | 'live'; page?: number }) => d<Paged & { trips: TagTripRow[] }>(api.get('/tag/trips', { params })),
  bookings: (params: { status?: string; q?: string; page?: number }) => d<Paged & { bookings: TagBookingRow[]; heldTotal: number; heldCount: number }>(api.get('/tag/bookings', { params })),
  routes: (params: { status?: RouteStatus; page?: number }) => d<TagRouteList>(api.get('/tag/routes', { params })),
  approveRoute: (id: string) => d<any>(api.post(`/tag/routes/${id}/approve`)),
  rejectRoute: (id: string, note: string) => d<any>(api.post(`/tag/routes/${id}/reject`, { note })),
  routeAction: (id: string, action: 'pause' | 'resume' | 'close', note?: string) => d<any>(api.post(`/tag/routes/${id}/${action}`, { note })),
  routeOverrides: (id: string, body: { feePercentOverride: number | null; priceCapOverride: number | null; priceFloorOverride: number | null; resetEtaFactor?: boolean }) => d<any>(api.patch(`/tag/routes/${id}/overrides`, body)),
  cancelTrip: (id: string, reason: string, strike = false) => d<any>(api.post(`/tag/trips/${id}/cancel`, { reason, strike })),
  refundBooking: (id: string, body: { reason: string; amount?: number }) => d<any>(api.post(`/tag/bookings/${id}/refund`, body)),
  hosts: (params: { status?: HostStatus; q?: string; page?: number }) => d<TagHostList>(api.get('/tag/hosts', { params })),
  approve: (id: string) => d<any>(api.post(`/tag/hosts/${id}/approve`)),
  reject: (id: string, reason: string) => d<any>(api.post(`/tag/hosts/${id}/reject`, { reason })),
  suspend: (id: string, reason: string) => d<any>(api.post(`/tag/hosts/${id}/suspend`, { reason })),
  reinstate: (id: string) => d<any>(api.post(`/tag/hosts/${id}/reinstate`)),
};
