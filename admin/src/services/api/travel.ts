// Travel and Tours: staff API (/api/admin/travel) and the partner portal API (/api/partner/travel).
import api from './index';
const d = <T>(p: Promise<any>): Promise<T> => p.then((r) => r.data.data as T);

export type TravelStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'PUBLISHED' | 'CLOSED' | 'COMPLETED' | 'CANCELLED';
export type PartnerApproval = 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED';
export const TRAVEL_CATEGORIES = ['TOUR', 'WEEKEND_TRIP', 'EXPERIENCE', 'EVENT', 'FESTIVAL', 'RETREAT', 'SPORTS', 'INTERNATIONAL'] as const;

export interface TravelEventRow {
  id: string; slug: string; title: string; category: string; summary: string | null; description: string | null; coverUrl: string | null;
  venueName: string | null; venueAddress: string | null; city: string | null; countryCode: string;
  startAt: string; endAt: string | null; capacity: number; minParticipants: number; decisionAt: string | null;
  price: string | number; currency: string; includes: string[] | null; excludes: string[] | null;
  isInternational: boolean; destinationCountry: string | null; travelDocsRequired: string[] | null;
  partnerId: string | null; partner?: { id: string; name: string } | null; partnerApproval: PartnerApproval; partnerNote: string | null;
  status: TravelStatus; seatsTaken: number; featured: boolean; internalNotes: string | null;
  planEnabled: boolean; depositPercent: string | number; finalDueDaysBefore: number; graceHours: number;
  organiserLabel: string | null; cancellationText: string | null;
}
export interface TravelPartnerRow {
  id: string; name: string; legalName: string | null; rcNumber: string | null; licenceType: string | null; licenceNumber: string | null;
  licenceExpiresAt: string | null; contactEmail: string | null; phone: string | null; status: 'ACTIVE' | 'SUSPENDED'; notes: string | null;
  _count?: { users: number; events: number };
  users?: { userId: string; role: string; user: { firstName: string; lastName: string; email: string; phone: string | null } }[];
}

export interface TravelIdeaRow { id: string; title: string; description?: string | null; coverUrl?: string | null; active: boolean; votes: number; countryCode: string }
export interface TravelPhotoRow { id: string; url: string; caption?: string | null; createdAt: string; event?: { title: string }; user?: { firstName: string; lastName?: string | null } }

export const travelAdminAPI = {
  ideas: () => d<{ ideas: TravelIdeaRow[] }>(api.get('/admin/travel/ideas')).then((r) => r.ideas),
  saveIdea: (input: Record<string, unknown>, id?: string) => (id ? api.put(`/admin/travel/ideas/${id}`, input) : api.post('/admin/travel/ideas', input)),
  photos: () => d<{ photos: TravelPhotoRow[] }>(api.get('/admin/travel/photos')).then((r) => r.photos),
  photoDecide: (id: string, what: 'approve' | 'reject') => api.post(`/admin/travel/photos/${id}/${what}`),
  events: (params?: { status?: string; q?: string }) => d<{ events: TravelEventRow[] }>(api.get('/admin/travel/events', { params })).then((r) => r.events),
  event: (id: string) => d<{ event: TravelEventRow }>(api.get(`/admin/travel/events/${id}`)).then((r) => r.event),
  create: (input: Record<string, unknown>) => d<{ event: TravelEventRow }>(api.post('/admin/travel/events', input)).then((r) => r.event),
  update: (id: string, input: Record<string, unknown>) => d<{ event: TravelEventRow }>(api.patch(`/admin/travel/events/${id}`, input)).then((r) => r.event),
  step: (id: string, action: 'submit' | 'publish' | 'unpublish' | 'close' | 'cancel' | 'complete') => d<{ event: TravelEventRow }>(api.post(`/admin/travel/events/${id}/${action}`)).then((r) => r.event),
  uploadImage: (file: File) => { const f = new FormData(); f.append('image', file); return d<{ url: string }>(api.post('/admin/travel/image', f, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 })); },
  bookings: (params?: { eventId?: string; status?: string; q?: string }) => d<{ bookings: TravelBookingRow[] }>(api.get('/admin/travel/bookings', { params })).then((r) => r.bookings),
  booking: (id: string) => d<{ booking: TravelBookingRow }>(api.get(`/admin/travel/bookings/${id}`)).then((r) => r.booking),
  refund: (id: string, amount: number, reason: string) => d<{ refunded: number }>(api.post(`/admin/travel/bookings/${id}/refund`, { amount, reason })),
  mark: (id: string, what: 'attended' | 'no-show') => d<unknown>(api.post(`/admin/travel/bookings/${id}/${what}`)),
  attendeesCsv: (eventId: string) => api.get(`/admin/travel/events/${eventId}/attendees.csv`, { responseType: 'blob' }).then((r) => r.data as Blob),
  reconcile: () => d<{ result: { events: number; problems: { eventId: string; ledger: number; expected: number; difference: number }[] } }>(api.get('/admin/travel/reconcile', { params: { run: 1 } })).then((r) => r.result),
  partners: () => d<{ partners: TravelPartnerRow[] }>(api.get('/admin/travel/partners')).then((r) => r.partners),
  partner: (id: string) => d<{ partner: TravelPartnerRow }>(api.get(`/admin/travel/partners/${id}`)).then((r) => r.partner),
  createPartner: (input: Record<string, unknown>) => d<{ partner: TravelPartnerRow }>(api.post('/admin/travel/partners', input)).then((r) => r.partner),
  updatePartner: (id: string, input: Record<string, unknown>) => d<{ partner: TravelPartnerRow }>(api.patch(`/admin/travel/partners/${id}`, input)).then((r) => r.partner),
  addPartnerUser: (id: string, input: { email?: string; phone?: string; role: string }) => d<unknown>(api.post(`/admin/travel/partners/${id}/users`, input)),
  removePartnerUser: (id: string, userId: string) => d<unknown>(api.delete(`/admin/travel/partners/${id}/users/${userId}`)),
};

export interface TravelBookingRow {
  id: string; ref: string; eventId: string; userId: string; qty: number; total: string | number; paidTotal: string | number; forfeitedTotal: string | number; refundedTotal: string | number;
  status: string; balanceDueAt: string | null; graceEndsAt: string | null; autoPay: boolean; checkedInAt: string | null; createdAt: string; attendees: { name: string }[] | null; endReason: string | null;
  event?: { id: string; title: string; currency: string; startAt: string };
  user?: { id: string; firstName: string; lastName: string | null; phone: string | null; email: string | null };
  payments?: { id: string; amount: string | number; kind: string; createdAt: string }[];
  refunds?: { id: string; amount: string | number; forfeited: string | number; reason: string; createdAt: string }[];
  timeline?: { type: string; at: string; data: Record<string, unknown> | null }[];
}
export interface PartnerEventRow {
  id: string; title: string; category: string; summary: string | null; description: string | null; coverUrl: string | null; city: string | null; venueName: string | null; venueAddress: string | null;
  startAt: string; endAt: string | null; capacity: number; seatsTaken: number; price: number; currency: string; includes: string[]; excludes: string[];
  itinerary: { title: string; detail: string; when: string }[]; isInternational: boolean; destinationCountry: string | null; travelDocsRequired: string[];
  status: TravelStatus; partnerApproval: PartnerApproval; partnerNote: string | null; partnerApprovedAt: string | null;
}
export interface TravelPartnerSession { partnerId: string; partnerName: string; role: 'OWNER' | 'APPROVER' | 'VIEWER' }
export const travelPartnerAPI = {
  me: (token?: string) => api.get('/partner/travel/me', { ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}), validateStatus: (s: number) => s < 500 }).then((r) => (r.status === 200 ? (r.data.data.partner as TravelPartnerSession) : null)),
  events: (status?: string) => d<{ events: PartnerEventRow[] }>(api.get('/partner/travel/events', { params: status ? { status } : {} })).then((r) => r.events),
  attendees: (id: string) => d<{ bookings: { ref: string; name: string; phone: string | null; seats: number; names: string[]; status: string; fullyPaid: boolean; balance: number; pickupPoint: string | null }[] }>(api.get(`/partner/travel/events/${id}/bookings`)).then((r) => r.bookings),
  decide: (id: string, action: 'approve' | 'reject', note?: string) => d<{ event: PartnerEventRow }>(api.post(`/partner/travel/events/${id}/${action}`, { note })).then((r) => r.event),
};
