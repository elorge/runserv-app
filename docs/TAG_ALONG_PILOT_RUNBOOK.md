# Tag Along pilot runbook

For the dry run with five real people and the first weeks after. Keep it small: 2 hosts, 3 riders, one route, small prices.

## Before the day (go / no-go)
Every line must be "yes" or Tag Along stays off for the public.
1. All migrations applied (see "Remaining tasks"), `prisma generate` done, API deployed, admin deployed, both mobile apps rebuilt (new native build: background location, keep-awake) and installed on the test phones.
2. `TAG_ALONG_ENABLED=true` on Render and `tag_enabled` on for Nigeria only. `TAG_TRIP_JOBS_ENABLED` not set to false.
3. Price band, fees, cancellation, no-show and SOS settings reviewed in Country Settings, Tag Along group. SOS phone filled in. `OPS_ALERT_WEBHOOK_URL` set so alerts reach a phone.
4. A named person answers SOS and "needs attention" alerts for the whole pilot, day and night, and has the admin open.
5. Nigerian lawyer's opinion on insurance, licensing and rider/host terms received.
6. Both hosts approved by hand (licence, car, insurance checked in person or by video).
7. Test wallets topped up with small amounts only.
8. You know the two emergency stops: **Pause new bookings** (Country Settings, `tag_bookings_paused`: riders who already have seats are not disturbed) and **switch Tag Along off** (`tag_enabled` / `TAG_ALONG_ENABLED`; use only when no trip is running, because screens disappear).

## The script (one route, one morning)
Run each step and tick it. Note anything odd.
| # | Who | Do | Expect |
|---|-----|----|--------|
| 1 | Host A | Create a route, you approve it in Admin | Trips appear for the next days |
| 2 | Riders 1, 2 | Find ride, book a seat with PIN | Wallet debited, seat count goes up, boarding code shown |
| 3 | Rider 3 | Book the last seat, then Rider 3 cancels early | Full refund, seat free, waitlisted person told |
| 4 | Host A | Start trip about 40 minutes before | Riders see the car; alerts at about 30 and 20 minutes |
| 5 | Riders | Lock the phone | Phone stays awake; if it locks, the unlock pad comes over the trip |
| 6 | Host A | Arrive at pickup, board rider 1 with code | Rider 1 BOARDED |
| 7 | Host A | Wait the grace time, mark rider 2 no-show | Rider 2 charged the no-show fee after the payout delay, rest refunded |
| 8 | Rider 1 | Share my trip, open the link on another phone | Car moves, no phone numbers |
| 9 | Rider 1 | SOS: choose Alert Runserv only | Alert reaches your phone; entry at the top of Admin, Tag Along reports |
| 10 | Host A | End trip | Host paid after the delay; Admin finance shows held money fall |
| 11 | Riders, host | Rate each other, report a problem | Ratings saved, report visible in Admin |
| 12 | Host B | Create a trip, do not start it, wait 4 hours | Trip cancelled by the system, riders refunded, host gets a strike |
| 13 | You | Admin, Tag Along finance, Run now | "All balanced" |

## During the pilot (daily, 5 minutes)
* Admin, Tag Along finance: escrow check all balanced, nothing under "needs a person".
* Admin, Tag Along reports: nothing open.
* Admin, Tag Along trips, Live now: running trips have a fresh location.
* Check the wallet balance of the PLATFORM:TAG_REVENUE ledger against what you expect from the finance page.

## When something goes wrong
* **Alert "trip needs attention", car not moving:** phone the host (number is in the alert). If they cannot finish, Admin, finance, Close trip: waiting riders are refunded, riders on board count as ridden.
* **Escrow mismatch alert:** do not refund or pay anything by hand on that trip. Open the trip in Admin, look at the bookings and the event log, and keep the numbers for the developer.
* **SOS:** call the person first. If there is danger, tell them to call 112. Then close the report with what was done.
* **Rider says charged wrongly:** Admin, Tag Along trips, Bookings, Refund (goodwill, from Runserv revenue, once per booking).
* **Host abuse or bad behaviour:** close the report and suspend the host in the same step.

## Ending the pilot
Review: refunds, no-shows, ratings, alert timing accuracy (learned timing on the Routes page), SOS response time, anything you did by hand. Decide what to change before opening to more people.
