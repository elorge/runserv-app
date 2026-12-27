'use strict';
// Tag Along terms shown in the app. DRAFT written by the product team, NOT legal advice: a Nigerian lawyer must review
// and approve every word before launch (see docs/TAG_ALONG_LEGAL_DRAFT.md). Change the text => bump VERSION, and every
// person is asked to accept again before their next booking or trip.
const VERSION = '2026-12-draft-1';
const COMPANY = 'Elorge Technologies Limited (RC 9521453), trading as Runserv';

const COMMON_SAFETY = [
  'In an emergency call 112 first. Runserv is not an emergency service and cannot send help to you.',
  'The SOS button alerts Runserv staff and shows them your trip and last known location. It does not replace calling 112.',
  'Share my trip lets people you choose follow the trip on a link. Anyone with the link can see the car and route until the trip ends or the link expires.',
];
const PRIVACY = [
  'We collect your name, phone number, trip and booking details, payments and, during a trip, your phone location. Hosts also give ID, selfie, driving licence and car details.',
  'We use them to run the trip, take and release payments, keep people safe, handle reports and disputes, prevent fraud, and meet legal duties. We do not sell personal data.',
  'Trip location points are kept for a limited period (set by Runserv, 90 days at launch) and then deleted. Records needed for accounts, payments, safety reports and the law are kept as long as the law requires.',
  'The rider sees the host first name, car and plate after booking. The host sees the rider first name and pickup point. Contact details are not shared unless the app says so.',
  'You can ask to see, correct or delete your data at support@runserv.org. Some data cannot be deleted while a dispute, report or legal duty is open.',
];

const RIDER = {
  title: 'Tag along: rider terms',
  intro: `These terms are between you and ${COMPANY}. Read them before you book your first seat.`,
  sections: [
    { h: 'What Tag along is', p: [
      'Tag along lets private drivers (hosts) who are already making a trip share the empty seats in their car with riders going the same way, and share the cost of the trip.',
      'Runserv is a platform that connects hosts and riders and handles payment. Runserv does not own the cars, does not employ the hosts and does not provide the journey. The journey is between you and the host.',
    ] },
    { h: 'Price and payment', p: [
      'The price shown is each rider\'s share of the cost of the trip plus a Runserv service fee. It is taken from your wallet when you book and held by Runserv until the trip ends.',
      'If the trip is completed the host is paid the seat price and Runserv keeps the service fee. If the trip is cancelled by the host or by Runserv, or the host does not start it, you are refunded in full to your wallet.',
    ] },
    { h: 'Cancelling and no-shows', p: [
      'You can cancel for free until the free cancellation time shown on the booking. After that a late cancellation fee may apply and is shown before you confirm.',
      'If you are not at the pickup point when the car is there and the host has waited the waiting time shown, the booking can be marked no-show and your payment is not refunded.',
    ] },
    { h: 'Your responsibilities', p: [
      'Give correct information, be at the pickup point on time, wear a seat belt, and treat the host and other riders with respect.',
      'Do not carry anything illegal or dangerous, do not ask the host to break traffic rules, and do not take the trip outside the app to avoid paying.',
      'You can rate the host after the trip and report any problem from the trip screen.',
    ] },
    { h: 'Safety', p: COMMON_SAFETY },
    { h: 'Insurance and liability', p: [
      'Hosts are required to keep valid insurance for the car. Check with the host or in the app what cover applies. Runserv does not provide motor insurance for the car or personal accident cover for riders unless the app says it does.',
      'Nothing in these terms limits any right you have under Nigerian law that cannot be limited, including for death or personal injury caused by negligence. Subject to that, Runserv is not responsible for the host\'s driving or the condition of the car, and is not liable for losses we could not reasonably have foreseen.',
    ] },
    { h: 'Your data and location', p: PRIVACY },
    { h: 'Suspension and disputes', p: [
      'We can suspend an account for unsafe, abusive or fraudulent behaviour. You can contact support@runserv.org about any problem. These terms are governed by the laws of the Federal Republic of Nigeria.',
    ] },
  ],
  checks: [
    'I have read and accept the rider terms and the data and location notice.',
    'I understand that in an emergency I should call 112 first.',
  ],
};

const HOST = {
  title: 'Tag along: host terms',
  intro: `These terms are between you and ${COMPANY}. Read them before you apply or offer a route.`,
  sections: [
    { h: 'What hosting is', p: [
      'You offer spare seats on a trip you were making anyway, and riders share the cost. Hosting is not a job: you are not an employee or agent of Runserv, and you are not paid a wage.',
      'You must not drive in a way that makes the trip a regular taxi business, or make a profit beyond sharing the cost of the trip. Prices are limited to the range shown in the app.',
    ] },
    { h: 'Your declarations', p: [
      'I hold a valid driving licence for the type of vehicle and it has not been suspended or withdrawn.',
      'The car is roadworthy, legally mine or I have the owner\'s permission, and the documents I gave Runserv are genuine and current.',
      'The car has valid motor insurance and I have checked that it allows me to carry passengers who share the cost of the trip. If it does not, I will not host.',
      'I will not drive while tired, under the influence of alcohol or drugs, or use a phone in my hand while driving.',
    ] },
    { h: 'Running a trip', p: [
      'Start the trip from the app and keep the app open with location on while you drive, so riders and Runserv can see where the car is. If we lose contact for a long time the trip can be closed automatically and your payout delayed.',
      'Pick up riders at the agreed points, confirm each rider with the code, and do not take extra paying passengers outside the app.',
    ] },
    { h: 'Payment', p: [
      'Riders\' payments are held by Runserv and paid to your wallet after the trip. Runserv keeps the service fee the rider pays on top of the seat price, and any host commission shown in the app (none at launch). Payouts can be delayed or withheld while a safety report, dispute or suspected fraud is being checked.',
      'If you cancel a trip that has riders, they are refunded in full and you may get a strike. Repeated cancellations, low ratings or safety reports can lead to suspension.',
    ] },
    { h: 'Safety', p: COMMON_SAFETY },
    { h: 'Insurance and liability', p: [
      'You are responsible for your car, your driving and your insurance. Runserv does not insure your car or you. If an accident happens, you must stop, help anyone hurt, call 112 if needed, report it to your insurer and the police as the law requires, and tell Runserv.',
      'You agree to compensate Runserv for losses caused by your breach of these terms or by your unlawful driving, to the extent the law allows. Nothing here limits any liability that cannot be limited under Nigerian law.',
    ] },
    { h: 'Your data and location', p: PRIVACY },
    { h: 'Suspension and disputes', p: [
      'We can suspend or remove a host for unsafe, abusive or fraudulent behaviour or for false documents. When a host is suspended, trips that already have riders are cancelled and the riders refunded. These terms are governed by the laws of the Federal Republic of Nigeria.',
    ] },
  ],
  checks: [
    'I have read and accept the host terms and the data and location notice.',
    'I confirm my licence, car documents and motor insurance are valid, and that my insurance allows me to carry passengers who share the cost.',
    'I understand that in an emergency I should call 112 first.',
  ],
};

const ROLES = { RIDER, HOST };
// Nigeria's text (above) is written under Nigerian law. Another country needs its OWN text, written or reviewed by a lawyer there:
// add it as COUNTRY.GH = { RIDER: {...}, HOST: {...} } (same shape as RIDER and HOST) and list the code in LEGAL_REVIEWED once a
// lawyer in that country has approved it. Until a country has its text, Tag along stays switched off there.
const COUNTRY = {};
const LEGAL_REVIEWED = [];   // country codes whose text a local lawyer has approved. NG stays out until the Nigerian review is done.
const get = (role, cc = 'NG') => (String(cc || 'NG').toUpperCase() === 'NG' ? ROLES[role] : COUNTRY[String(cc).toUpperCase()]?.[role]) || null;
const hasTerms = (cc = 'NG') => !!get('RIDER', cc) && !!get('HOST', cc);
module.exports = { VERSION, ROLES, COUNTRY, LEGAL_REVIEWED, get, hasTerms };
