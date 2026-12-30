// admin-web/src/utils/notificationRouter.ts
//
// Maps every notification type + its data payload to the correct admin route.
// Used by both the bell dropdown and the full notifications page so the
// routing logic lives in exactly one place.

export interface NotificationData {
  rideId?:          string;
  deliveryId?:      string;
  driverProfileId?: string;
  partnerProfileId?: string;
  ticketId?:        string;
  ticketNumber?:    string;
  companyId?:       string;
  accountId?:       string;
  userId?:          string;
  fleetPartnerId?:  string;
  adminPath?:       string;
  bookingId?:       string;
  link?:            string;
  [key: string]:    unknown;
}

/**
 * Returns the admin route to navigate to when a notification is clicked.
 * Returns null for generic notifications with no specific destination.
 */
export const getNotificationRoute = (
  type: string,
  data: NotificationData = {}
): string | null => {
  // The server can name the exact page ("/fleets/<id>"). Only paths inside the admin app are followed.
  if (typeof data.adminPath === 'string' && /^\/(?!\/)/.test(data.adminPath)) return data.adminPath;

  switch (type) {
    // ── Rides ──────────────────────────────────────────────────────────────
    case 'ride_requested':
    case 'ride_accepted':
    case 'ride_arrived':
    case 'ride_started':
    case 'ride_completed':
    case 'ride_cancelled':
      return data.rideId ? `/rides/${data.rideId}` : '/rides';

    // ── Deliveries ─────────────────────────────────────────────────────────
    case 'delivery_requested':
    case 'delivery_assigned':
    case 'delivery_picked_up':
    case 'delivery_in_transit':
    case 'delivery_completed':
    case 'delivery_cancelled':
      return data.deliveryId ? `/deliveries/${data.deliveryId}` : '/deliveries';

    // ── Driver approval ────────────────────────────────────────────────────
    case 'driver_pending_review':
    case 'driver_documents_uploaded':
    case 'driver_approved':
    case 'driver_rejected':
      return data.driverProfileId
        ? `/drivers/${data.driverProfileId}`
        : '/drivers/pending';

    // ── Partner approval ───────────────────────────────────────────────────
    case 'partner_pending_review':
    case 'partner_documents_uploaded':
    case 'partner_approved':
    case 'partner_rejected':
      return data.partnerProfileId
        ? `/partners/${data.partnerProfileId}`
        : '/partners/pending';

    // ── Support tickets ────────────────────────────────────────────────────
    case 'new_support_ticket':
    case 'ticket_customer_reply':
    case 'ticket_resolved':
    case 'ticket_reply':
      return data.ticketId
        ? `/support/tickets/${data.ticketId}`
        : '/support/tickets';

    // ── Corporate ──────────────────────────────────────────────────────────
    case 'corporate_application':
    case 'corporate_registered':
    case 'corporate_activated':
    case 'corporate_suspended':
      return data.companyId ? `/corporate/${data.companyId}` : '/corporate';

    // ── Safety: an SOS must always open something useful ───────────────────
    case 'emergency_sos':
      return data.rideId ? `/rides/${data.rideId}` : data.deliveryId ? `/deliveries/${data.deliveryId}` : data.userId ? `/users/${data.userId}` : '/users';

    // ── Guest bookings and operations alerts ───────────────────────────────
    case 'guest_booking_help':
      return data.bookingId ? `/guest-bookings/${data.bookingId}` : '/guest-bookings/attention';

    // ── Refunds ────────────────────────────────────────────────────────────
    case 'refund_processed':
      return '/payments';

    // ── Fleet partners ─────────────────────────────────────────────────────
    case 'fleet_application':
    case 'fleet_payout_changed':
      return data.fleetPartnerId ? `/fleets/${data.fleetPartnerId}` : '/fleets';

    // ── Sales enquiries from the website ───────────────────────────────────
    case 'demo_request':
      return '/demo-requests';

    // ── Money waiting for a decision ───────────────────────────────────────
    case 'withdrawal_pending':
    case 'transfer_pending':
      return '/wallets';
    case 'bank_exceptions':
      return '/banks/receipts';

    // ── Payments / wallet ──────────────────────────────────────────────────
    case 'payment_received':
    case 'payment_refunded':
    case 'wallet_credited':
    case 'wallet_debited':
      return data.userId ? `/users/${data.userId}` : '/payments';

    // ── Account management ─────────────────────────────────────────────────
    case 'account_suspended':
    case 'account_activated':
      return data.userId ? `/users/${data.userId}` : '/users';

    // ── Driver / partner onboarding ────────────────────────────────────────
    case 'onboarding_bonus':
      return data.userId ? `/users/${data.userId}` : '/users';

    // ── Broadcasts — no specific destination ───────────────────────────────
    case 'admin_broadcast':
      return null;

    default:
      // Operations alerts (ops_*) carry their own link, e.g. a guest booking whose parcel hand-over failed.
      if (type.startsWith('ops_')) {
        return typeof data.link === 'string' && /^\/(?!\/)/.test(data.link) ? data.link : '/ops-alerts';
      }
      return null;
  }
};

/** Returns a human-friendly label for a notification type (for the filter UI). */
export const getTypeLabel = (type: string): string => {
  const map: Record<string, string> = {
    ride_completed:      'Ride completed',
    ride_cancelled:      'Ride cancelled',
    ride_requested:      'New ride request',
    driver_pending_review:     'New driver application',
    driver_documents_uploaded: 'Driver documents uploaded',
    partner_pending_review:    'New courier application',
    partner_documents_uploaded:'Courier documents uploaded',
    emergency_sos:             'SOS emergency',
    guest_booking_help:        'Guest needs help',
    refund_processed:          'Refund processed',
    ops_recipient_handover_failed: 'Parcel hand-over problem',
    new_support_ticket:        'New support ticket',
    ticket_customer_reply:     'Customer replied',
    fleet_application:         'New fleet application',
    fleet_payout_changed:      'Fleet payout changed',
    corporate_application:     'New company application',
    demo_request:              'New demo request',
    withdrawal_pending:        'Withdrawal to review',
    transfer_pending:          'Transfer to review',
    bank_exceptions:           'Bank credits need attention',
    delivery_completed:  'Delivery completed',
    delivery_cancelled:  'Delivery cancelled',
    driver_approved:     'Driver approved',
    driver_rejected:     'Driver rejected',
    partner_approved:    'Partner approved',
    partner_rejected:    'Partner rejected',
    ticket_reply:        'Ticket reply',
    ticket_resolved:     'Ticket resolved',
    corporate_registered:  'Corporate registered',
    corporate_activated:   'Corporate activated',
    corporate_suspended:   'Corporate suspended',
    payment_received:      'Payment received',
    account_suspended:     'Account suspended',
    account_activated:     'Account activated',
    admin_broadcast:       'Broadcast',
    travel_event_review: 'Travel event to approve',
    travel_partner_event: 'Your travel event',
    travel_document: 'Travel document',
    travel_quote_request: 'Company outing request',
    tag_trip_report: 'Trip report',
    tag_host_application: 'New host application',
    chat_message_report: 'Chat report',
    money_approval_pending: 'Money approval',
    fleet_document: 'Fleet document',
    fleet_dispute: 'Fleet dispute',
  };
  return map[type] ?? type.replace(/_/g, ' ');
};

/** Returns a Tailwind color class pair for a notification type. */
export const getTypeBadgeColor = (type: string): { bg: string; text: string } => {
  if (type.startsWith('ride_'))         return { bg: 'bg-blue-100',   text: 'text-blue-700'   };
  if (type.startsWith('delivery_'))     return { bg: 'bg-purple-100', text: 'text-purple-700' };
  if (['tag_trip_report', 'chat_message_report', 'fleet_dispute'].includes(type)) return { bg: 'bg-orange-100', text: 'text-orange-700' };
  if (['money_approval_pending', 'fleet_document', 'tag_host_application'].includes(type) || type.startsWith('travel_')) return { bg: 'bg-blue-100', text: 'text-blue-700' };
  if (type === 'emergency_sos')         return { bg: 'bg-red-600',    text: 'text-white'      };
  if (type === 'guest_booking_help' || type.startsWith('ops_'))
                                        return { bg: 'bg-orange-100', text: 'text-orange-700' };
  if (type === 'refund_processed')      return { bg: 'bg-green-100',  text: 'text-green-700'  };
  if (type === 'fleet_application' || type === 'fleet_payout_changed' || type === 'demo_request')
                                        return { bg: 'bg-rose-100',   text: 'text-rose-700'   };
  if (type === 'withdrawal_pending' || type === 'transfer_pending' || type === 'bank_exceptions')
                                        return { bg: 'bg-green-100',  text: 'text-green-700'  };
  if (type.startsWith('new_support_') || type === 'ticket_customer_reply')
                                        return { bg: 'bg-teal-100',   text: 'text-teal-700'   };
  if (type.startsWith('driver_'))       return { bg: 'bg-amber-100',  text: 'text-amber-700'  };
  if (type.startsWith('partner_'))      return { bg: 'bg-orange-100', text: 'text-orange-700' };
  if (type.startsWith('ticket_'))       return { bg: 'bg-teal-100',   text: 'text-teal-700'   };
  if (type.startsWith('corporate_'))    return { bg: 'bg-indigo-100', text: 'text-indigo-700' };
  if (type.startsWith('payment_') || type.startsWith('wallet_'))
                                        return { bg: 'bg-green-100',  text: 'text-green-700'  };
  if (type.startsWith('account_'))      return { bg: 'bg-red-100',    text: 'text-red-700'    };
  return                                       { bg: 'bg-gray-100',   text: 'text-gray-600'   };
};