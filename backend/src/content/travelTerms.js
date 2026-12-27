'use strict';
// Travel and Tours terms shown in the app. DRAFT written by the product team, NOT legal advice: a Nigerian lawyer must review
// every word before launch (including whether Runserv may sell group trips and events without its own travel licence).
// Change the text => bump VERSION and everyone is asked to accept again before their next booking.
const VERSION = '2026-12-travel-draft-1';
const COMPANY = 'Elorge Technologies Limited (RC 9521453), trading as Runserv';
const COUNTRY = {
  NG: {
    title: 'Travel and Tours: booking terms',
    intro: `These terms are between you and ${COMPANY}. Read them before you book your first trip or event.`,
    sections: [
      { h: 'Who you are booking with', p: [
        'Each trip or event page says who organises it. Runserv sells the seats and takes payment. For international trips, a licensed travel partner named on the page approves and delivers the trip.',
      ] },
      { h: 'Paying in parts', p: [
        'Where the page offers a payment plan, you pay a deposit now and the balance by the due date shown. If the balance is not paid by the due date and the grace period ends, the booking lapses and the seat is released.',
      ] },
      { h: 'Withdrawing', p: [
        'The page shows exactly how much you get back if you withdraw, and when. The longer you wait, the more of what you have paid you lose. You see the exact amount before you confirm.',
        'If Runserv or the organiser cancels, or the trip does not reach its minimum number of people, you get back everything you paid.',
      ] },
      { h: 'Travel documents', p: [
        'For international trips you are responsible for your passport, visa and health documents. A missing document is not a reason for a refund.',
      ] },
      { h: 'Your data', p: [
        'We keep your name, phone, booking and payment details to run the booking, and share what is needed with the organiser or licensed partner. Ask for your data at support@runserv.org.',
      ] },
    ],
    checks: [
      'I have read the price, the payment plan and the withdrawal rules for the trip I choose.',
      'I understand that withdrawing late can cost me part or all of what I have paid.',
    ],
  },
};

const get = (role, cc = 'NG') => (role === 'TRAVEL' ? COUNTRY[String(cc || 'NG').toUpperCase()] || null : null);
const hasTerms = (cc) => !!COUNTRY[String(cc || 'NG').toUpperCase()];

module.exports = { VERSION, COUNTRY, get, hasTerms };
