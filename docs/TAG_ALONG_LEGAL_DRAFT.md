# Tag along: legal and consent draft for the Nigerian lawyer

**Status: DRAFT written by the product side. I am not a lawyer and this is not legal advice.** It is the starting document for counsel: marked up, rewritten or rejected. Nothing here should go live until a Nigerian lawyer has approved it. Company: Elorge Technologies Limited (RC 9521453), trading as Runserv.

Text version in the app: `2026-12-draft-1`. The app shows exactly the text below (source: `backend/src/content/tagTerms.js`). When the lawyer changes a word, edit that file and change `VERSION`; every rider and host is then asked to accept again before their next booking, application, route or trip. Acceptances are stored in `TagTermsAcceptance` (user, role, version, time, IP). The switch `tag_terms_required` (country settings) turns the check off; leave it ON for the pilot.

## Part A. Questions the lawyer must answer before launch

1. **Is Tag along lawful as cost-sharing?** Hosts may only share the cost of a trip they were making anyway (price is capped per km by Runserv). Does that stay outside commercial passenger transport licensing in Lagos and Ogun (LASRRA/LASTMA/MRTS rules on e-hailing, hackney permits, stage carriage)? If a licence or registration is needed for Runserv or for hosts, what is it?
2. **Insurance.** Ordinary private motor policies often exclude paying passengers. What must the host's policy say? Is third-party cover enough, or must Runserv buy a contingent or passenger-liability policy? The host terms now make the host declare that the policy allows cost-sharing passengers. Is that declaration enough, and should we ask for the policy document and an expiry date at application?
3. **Liability.** Review the limits of liability and the indemnity from the host. What cannot be excluded under Nigerian law (death or injury by negligence, consumer protection rules)? Is "platform only" a safe description of Runserv's role given that it sets the price band, holds the money and can cancel trips?
4. **Hosts are not employees.** Confirm the host terms avoid an employment or agency relationship (control, pay, exclusivity).
5. **Data protection (NDPA 2023 / NDPR).** Lawful basis for location tracking during a trip, ID, selfie and licence storage, retention of trip location for 90 days, share-my-trip link, SOS data. Do we need a Data Protection Impact Assessment, a registered DPO, a filing with the NDPC, and cross-border transfer wording (Supabase and other processors are outside Nigeria)? Should the privacy notice be a separate public page?
6. **Holding riders' money.** Runserv holds rider payments in escrow until the trip ends. Does this need a payment licence (CBN), or is the wallet and escrow already covered by the existing Runserv arrangement with its payment partner?
7. **Cancellation, no-show and late fees.** Are they fair and enforceable under consumer law? Is the wording clear enough?
8. **Safety duties.** SOS goes to Runserv staff, who tell the person to call 112. Does staffing an SOS line create a duty of care beyond what is written? How should the wording be changed?
9. **Minors.** Can people under 18 ride? We currently do not say. Should we require 18+?
10. **Accidents and claims.** Who handles a claim when a rider is hurt: the host's insurer, Runserv, both? What must Runserv tell the host and the rider?
11. **Electronic acceptance.** Is a tick-box plus a stored version, time and IP enough proof of consent?
12. **Governing law and disputes.** Nigerian law is written in; do we want arbitration or a specific court?
13. **Google Play and Apple.** Review the wording of the background-location and foreground-service declarations (see the pilot runbook) for consistency with the privacy section.
14. **Other terms still missing in the wider app** (outside Tag along): general customer terms, driver terms, refund policy, and a cookie and privacy policy for the website.

## Part B. What the app already does that the terms rely on

- 112 is shown first on the SOS screen; the staff alert is second.
- Riders are refunded in full if the host or Runserv cancels, or the trip is not started (auto-cancel 4 hours after departure time).
- If a host's phone goes quiet the app warns the host and riders after 30 minutes and closes the trip by itself after 90 (both configurable); boarded riders are completed, waiting riders refunded, host payout delayed.
- Closing a route, or suspending a host, cancels trips that already have riders and refunds them. Pausing a route lets booked trips run unless staff choose to cancel them.
- Low ratings pause a host automatically; reports can suspend a host.
- Trip location points are deleted after `tag_location_retention_days` (90).

## Part C. The text shown in the app

### Tag along: rider terms

These terms are between you and Elorge Technologies Limited (RC 9521453), trading as Runserv. Read them before you book your first seat.

**What Tag along is**

- Tag along lets private drivers (hosts) who are already making a trip share the empty seats in their car with riders going the same way, and share the cost of the trip.
- Runserv is a platform that connects hosts and riders and handles payment. Runserv does not own the cars, does not employ the hosts and does not provide the journey. The journey is between you and the host.

**Price and payment**

- The price shown is each rider's share of the cost of the trip plus a Runserv service fee. It is taken from your wallet when you book and held by Runserv until the trip ends.
- If the trip is completed the host is paid the seat price and Runserv keeps the service fee. If the trip is cancelled by the host or by Runserv, or the host does not start it, you are refunded in full to your wallet.

**Cancelling and no-shows**

- You can cancel for free until the free cancellation time shown on the booking. After that a late cancellation fee may apply and is shown before you confirm.
- If you are not at the pickup point when the car is there and the host has waited the waiting time shown, the booking can be marked no-show and your payment is not refunded.

**Your responsibilities**

- Give correct information, be at the pickup point on time, wear a seat belt, and treat the host and other riders with respect.
- Do not carry anything illegal or dangerous, do not ask the host to break traffic rules, and do not take the trip outside the app to avoid paying.
- You can rate the host after the trip and report any problem from the trip screen.

**Safety**

- In an emergency call 112 first. Runserv is not an emergency service and cannot send help to you.
- The SOS button alerts Runserv staff and shows them your trip and last known location. It does not replace calling 112.
- Share my trip lets people you choose follow the trip on a link. Anyone with the link can see the car and route until the trip ends or the link expires.

**Insurance and liability**

- Hosts are required to keep valid insurance for the car. Check with the host or in the app what cover applies. Runserv does not provide motor insurance for the car or personal accident cover for riders unless the app says it does.
- Nothing in these terms limits any right you have under Nigerian law that cannot be limited, including for death or personal injury caused by negligence. Subject to that, Runserv is not responsible for the host's driving or the condition of the car, and is not liable for losses we could not reasonably have foreseen.

**Your data and location**

- We collect your name, phone number, trip and booking details, payments and, during a trip, your phone location. Hosts also give ID, selfie, driving licence and car details.
- We use them to run the trip, take and release payments, keep people safe, handle reports and disputes, prevent fraud, and meet legal duties. We do not sell personal data.
- Trip location points are kept for a limited period (set by Runserv, 90 days at launch) and then deleted. Records needed for accounts, payments, safety reports and the law are kept as long as the law requires.
- The rider sees the host first name, car and plate after booking. The host sees the rider first name and pickup point. Contact details are not shared unless the app says so.
- You can ask to see, correct or delete your data at support@runserv.org. Some data cannot be deleted while a dispute, report or legal duty is open.

**Suspension and disputes**

- We can suspend an account for unsafe, abusive or fraudulent behaviour. You can contact support@runserv.org about any problem. These terms are governed by the laws of the Federal Republic of Nigeria.

Tick boxes the person must tick:

- [ ] I have read and accept the rider terms and the data and location notice.
- [ ] I understand that in an emergency I should call 112 first.

### Tag along: host terms

These terms are between you and Elorge Technologies Limited (RC 9521453), trading as Runserv. Read them before you apply or offer a route.

**What hosting is**

- You offer spare seats on a trip you were making anyway, and riders share the cost. Hosting is not a job: you are not an employee or agent of Runserv, and you are not paid a wage.
- You must not drive in a way that makes the trip a regular taxi business, or make a profit beyond sharing the cost of the trip. Prices are limited to the range shown in the app.

**Your declarations**

- I hold a valid driving licence for the type of vehicle and it has not been suspended or withdrawn.
- The car is roadworthy, legally mine or I have the owner's permission, and the documents I gave Runserv are genuine and current.
- The car has valid motor insurance and I have checked that it allows me to carry passengers who share the cost of the trip. If it does not, I will not host.
- I will not drive while tired, under the influence of alcohol or drugs, or use a phone in my hand while driving.

**Running a trip**

- Start the trip from the app and keep the app open with location on while you drive, so riders and Runserv can see where the car is. If we lose contact for a long time the trip can be closed automatically and your payout delayed.
- Pick up riders at the agreed points, confirm each rider with the code, and do not take extra paying passengers outside the app.

**Payment**

- Riders' payments are held by Runserv and paid to your wallet after the trip. Runserv keeps the service fee the rider pays on top of the seat price, and any host commission shown in the app (none at launch). Payouts can be delayed or withheld while a safety report, dispute or suspected fraud is being checked.
- If you cancel a trip that has riders, they are refunded in full and you may get a strike. Repeated cancellations, low ratings or safety reports can lead to suspension.

**Safety**

- In an emergency call 112 first. Runserv is not an emergency service and cannot send help to you.
- The SOS button alerts Runserv staff and shows them your trip and last known location. It does not replace calling 112.
- Share my trip lets people you choose follow the trip on a link. Anyone with the link can see the car and route until the trip ends or the link expires.

**Insurance and liability**

- You are responsible for your car, your driving and your insurance. Runserv does not insure your car or you. If an accident happens, you must stop, help anyone hurt, call 112 if needed, report it to your insurer and the police as the law requires, and tell Runserv.
- You agree to compensate Runserv for losses caused by your breach of these terms or by your unlawful driving, to the extent the law allows. Nothing here limits any liability that cannot be limited under Nigerian law.

**Your data and location**

- We collect your name, phone number, trip and booking details, payments and, during a trip, your phone location. Hosts also give ID, selfie, driving licence and car details.
- We use them to run the trip, take and release payments, keep people safe, handle reports and disputes, prevent fraud, and meet legal duties. We do not sell personal data.
- Trip location points are kept for a limited period (set by Runserv, 90 days at launch) and then deleted. Records needed for accounts, payments, safety reports and the law are kept as long as the law requires.
- The rider sees the host first name, car and plate after booking. The host sees the rider first name and pickup point. Contact details are not shared unless the app says so.
- You can ask to see, correct or delete your data at support@runserv.org. Some data cannot be deleted while a dispute, report or legal duty is open.

**Suspension and disputes**

- We can suspend or remove a host for unsafe, abusive or fraudulent behaviour or for false documents. When a host is suspended, trips that already have riders are cancelled and the riders refunded. These terms are governed by the laws of the Federal Republic of Nigeria.

Tick boxes the person must tick:

- [ ] I have read and accept the host terms and the data and location notice.
- [ ] I confirm my licence, car documents and motor insurance are valid, and that my insurance allows me to carry passengers who share the cost.
- [ ] I understand that in an emergency I should call 112 first.
