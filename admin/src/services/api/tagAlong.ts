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

export interface TagReportPerson { id: string; name: string; phone: string | null; publicId: string | null }
export interface TagReportRow {
  id: string; kind: string; status: 'OPEN' | 'RESOLVED'; details: string | null; createdAt: string; resolution: string | null; resolvedAt: string | null;
  sos: null | { role: 'HOST' | 'RIDER'; bookingId: string | null; phoneLocation: { lat: number; lng: number } | null; carLocation: { lat: number; lng: number; at: string } | null; tripStatus: string };
  reporter: TagReportPerson | null; against: TagReportPerson | null;
  trip: null | { id: string; departAt: string; status: string; from?: string; to?: string; hostId: string; host: string | null };
}
export interface TagReadiness { countryCode: string; currency: string; ready: boolean; blocking: number; warnings: number; checks: { key: string; label: string; status: 'ok' | 'warn' | 'missing'; detail: string }[]; manual: string[] }
export interface TagWomenRow { userId: string; name: string; phone: string | null; countryCode: string; status: 'PENDING' | 'VERIFIED' | 'REJECTED'; verifiedAt: string | null; note: string | null }
export interface TagReportList { total: number; pages: number; reports: TagReportRow[] }

export interface TagStuckItem { tripId: string; kind: 'RUNNING_TOO_LONG' | 'NO_LOCATION' | 'PAYOUT_OVERDUE'; detail: string; route: string; departAt: string; host?: string | null; hostPhone?: string | null; lastLocationAt?: string | null }
export interface TagBookingTotals { count: number; total: number; serviceFee: number; hostPayout: number; cancelFee: number }
export interface TagReconcileResult { checkedAt: string; trips: number; problems: { tripId: string; currency: string; ledger: number; expected: number; difference: number }[] }
export interface TagFinance {
  days: number; since: string;
  currencies: { currency: string; heldNow: number; heldCount: number; revenue: number; revenueReversed: number; bookings: Record<string, TagBookingTotals> }[];
  hosts: Record<string, number>; openSos: number; openReports: number; lastReconcile: TagReconcileResult | null; stuck: TagStuckItem[];
}

export const tagAdminAPI = {
  trips: (params: { status?: string; when?: 'upcoming' | 'past' | 'live'; page?: number }) => d<Paged & { trips: TagTripRow[] }>(api.get('/admin/tag/trips', { params })),
  bookings: (params: { status?: string; q?: string; page?: number }) => d<Paged & { bookings: TagBookingRow[]; heldTotal: number; heldCount: number }>(api.get('/admin/tag/bookings', { params })),
  routes: (params: { status?: RouteStatus; page?: number }) => d<TagRouteList>(api.get('/admin/tag/routes', { params })),
  approveRoute: (id: string) => d<any>(api.post(`/admin/tag/routes/${id}/approve`)),
  rejectRoute: (id: string, note: string) => d<any>(api.post(`/admin/tag/routes/${id}/reject`, { note })),
  routeAction: (id: string, action: 'pause' | 'resume' | 'close', note?: string, cancelBooked?: boolean) => d<any>(api.post(`/admin/tag/routes/${id}/${action}`, { note, cancelBooked })),
  routeOverrides: (id: string, body: { feePercentOverride: number | null; priceCapOverride: number | null; priceFloorOverride: number | null; resetEtaFactor?: boolean }) => d<any>(api.patch(`/admin/tag/routes/${id}/overrides`, body)),
  finance: (days = 30) => d<TagFinance>(api.get('/admin/tag/finance', { params: { days } })),
  reconcile: () => d<TagReconcileResult>(api.post('/admin/tag/reconcile')),
  forceClose: (id: string, reason: string) => d<any>(api.post(`/admin/tag/trips/${id}/force-close`, { reason })),
  reports: (params: { status?: 'OPEN' | 'RESOLVED' | 'ALL'; page?: number }) => d<TagReportList>(api.get('/admin/tag/reports', { params })),
  readiness: (country: string) => d<TagReadiness>(api.get(`/admin/tag/readiness/${encodeURIComponent(country)}`)),
  womenQueue: (params: { status?: 'PENDING' | 'VERIFIED' | 'REJECTED'; page?: number }) => d<{ requests: TagWomenRow[]; page: number }>(api.get('/admin/tag/women', { params })),
  womenReview: (userId: string, action: 'approve' | 'reject' | 'revoke', note?: string) => d<any>(api.post(`/admin/tag/women/${userId}/${action}`, { note })),
  resolveReport: (id: string, body: { resolution: string; suspendHost?: boolean }) => d<any>(api.post(`/admin/tag/reports/${id}/resolve`, body)),
  cancelTrip: (id: string, reason: string, strike = false) => d<any>(api.post(`/admin/tag/trips/${id}/cancel`, { reason, strike })),
  refundBooking: (id: string, body: { reason: string; amount?: number }) => d<any>(api.post(`/admin/tag/bookings/${id}/refund`, body)),
  hosts: (params: { status?: HostStatus; q?: string; page?: number }) => d<TagHostList>(api.get('/admin/tag/hosts', { params })),
  approve: (id: string) => d<any>(api.post(`/admin/tag/hosts/${id}/approve`)),
  reject: (id: string, reason: string) => d<any>(api.post(`/admin/tag/hosts/${id}/reject`, { reason })),
  suspend: (id: string, reason: string) => d<any>(api.post(`/admin/tag/hosts/${id}/suspend`, { reason })),
  reinstate: (id: string) => d<any>(api.post(`/admin/tag/hosts/${id}/reinstate`)),
};
