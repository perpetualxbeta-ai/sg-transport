# Learnings and observations

Notes from building SG Transport (first called SG Bus Arrival), as of 27 December 2026.

## Where things stand

The original idea had four parts: arrival times, delays, finding the way from where you are, and the next stops during a ride. All four now have a first version. Delay alerts and next stops still need a trial on real buses.

| Item | Status |
| --- | --- |
| Live arrivals by stop | Working. Real times seen on a Mac for stop 83139 (services 15, 150 and 155). |
| Online on Cloudflare Workers | Working, confirmed by the owner. |
| Saved stops update (stars in lists, link back to the saved list) | Built and tested in a phone-sized browser with simulated times. Not separately confirmed on a real phone. |
| Food tab, saved list | Working on a phone, confirmed by the owner. |
| Food tab, Google ratings | Built and tested with simulated Google answers. Not yet run with a real Google key. |
| Parks & play tab | Working, confirmed by the owner, including that the fitness corner by stop 78201 (Blk 226 Pasir Ris Street 21) is the one they had in mind. |
| New web address | Showing bus times on a phone, confirmed by the owner. The old worker may still be online. |
| New name and icon | In the code. Not separately confirmed on a phone. |
| Delay alerts | Online since 27 December 2026 and tested with simulated times. No flag has been reported on a real bus yet, so the limits are unproven. |
| Alerts while the phone is locked | Not built. Delays show only in the open app. |
| Stops near me | Working, confirmed by the owner. |
| Which bus goes there | Working, confirmed by the owner. Direct buses only. |
| Trips with a change of bus or MRT | Not built. The app links to Google Maps for these. |
| Walking directions inside the app | Not built. Each stop links to Google Maps. |
| Next stops during the ride | Built and tested with simulated rides. Not yet tried on a real bus; the owner plans to. |

## LTA DataMall

- **Use the API Account Key, not the SDK key.** LTA issues both. With the SDK key, the app shows "LTA rejected the key"; switching to the API Account Key fixed it.
- **Arrival times are LTA's estimates.** The app displays them and does no prediction of its own.
- **Not every bus is tracked live.** LTA marks each bus as monitored or not. The app labels unmonitored ones "Timetable". This was seen in real use on some later buses.
- **Missing buses come back as blanks.** LTA always sends three bus slots per service and leaves unused ones empty, so the proxy drops any without a valid time.
- **A loop service can call at the same stop twice.** The proxy splits rows by service, destination and visit number so the two directions don't mix.
- **The stop list comes in pages of 500.** `npm run stops` keeps asking until a page comes back short.
- **The stops and routes come straight from LTA:** 5,212 stops and 604 services, downloaded on 27 December 2026 with `npm run stops`. The first version used a public copy from BusRouter SG, which states no clear licence. LTA's list had two stops the copy lacked, ten newer stop names, and small differences on six services, and no longer had service 382.
- **Reuse the saved key instead of pasting it again.** The first refresh got a 401 with a pasted key. Reading the key from `proxy-worker/.dev.vars` inside the command worked, so the README does that.

## Food and Google Maps

- **Stations and stops can be saved ahead; ratings and reviews can't.** Google's [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) ban pre-fetching or storing them, with place IDs as the main exception. So the app asks Google each time someone opens a place, and keeps nothing.
- **Reviews set the price.** Asking for reviews moves the whole request into Google's top tier, so rating, price level and opening status come with it at no extra cost. One request covers all 20 places.
- **A daily quota is the real spending cap.** Google's budget alerts don't stop charges. The app is public, so the quota matters.
- **Google limits how its content is shown.** The list needs the "Google Maps" credit, reviewer names and links, a note on how reviews are chosen, and public terms and privacy pages (`web-app/terms.html`). It must not be shown on a map from another provider.
- **A plain rating sort is misleading.** One five-star vote would beat 4.6 from a thousand people, so "Top rated" pulls places with few votes towards 4.0.
- **Google Maps links need a place name, not coordinates.** Searching for "food near 1.3737,103.94845" showed places 14 km away on a phone. The link now names the place in full ("Pasir Ris Bus Interchange", not LTA's "Pasir Ris Int") and centres the map on it. Google can still put sponsored places from elsewhere at the top.
- **A Google Maps search link can't be controlled.** In the phone app, "food near Pasir Ris Bus Interchange" listed a petrol station and a condo, with distances from the phone. Google decides the order and the filter, so the app now has its own list, and links only to one place at a time.
- **The free list comes from Overture Maps**, an open dataset built from Meta, Foursquare and Microsoft data. It can be stored, unlike Google's. It has no ratings, and some places in it have closed. 357 of the 5,212 stops have no listed food within 500 m.
- **Even one place at a time, a Google link can miss.** Of four links tried by hand, two led to the right place. The other two showed similar places instead, because that place had closed or wasn't listed under that name.
- **A saved list ages.** Overture publishes monthly, so rebuild it now and then with `scripts/fetch-food.py`.
- **Overture needs cleaning.** The script drops low-confidence entries, bars, and shops filed under food by mistake, and merges the same place listed twice.
- **LTA's station data is untidy.** New stations are filed under codes such as CC30, and Marina South is listed though it isn't open. `scripts/fetch-stations.mjs` handles both.

### Free options compared

The owner asked for a free option. These are from the providers' own pages, looked up on 27 December 2026.

| Source | Free allowance | Catch |
| --- | --- | --- |
| Overture Maps (used) | Unlimited, saved in the app | No ratings; some places are out of date |
| Google Places, with ratings and reviews | 1,000 searches a month, then US$40 per 1,000 | Billing must be turned on; results can't be stored |
| Tripadvisor | 5,000 calls a month | Needs a credit card |
| Foursquare | 500 Pro calls a month | Premium calls are paid |

## Parks, playgrounds and fitness corners

- **No single list covers them.** NParks lists what is in its own parks. Sport Singapore's 2024 census lists fitness corners at HDB blocks. Neither has HDB playgrounds, so those come from OpenStreetMap.
- **Playgrounds are the weakest part.** OpenStreetMap relies on volunteers, and many HDB playgrounds aren't drawn. 1,452 of the 5,212 stops show no playground within 500 m, and some of those will have one.
- **The census mixes public and private.** It includes condos, schools and clubs. The script keeps a venue if its postal code is an HDB block, or if its name is clearly a public park or playground.
- **The census rounds positions to about 100 m.** The script uses HDB's building outlines instead, so a fitness corner is placed at its block, not at the exact spot.
- **Measure a park to its edge.** Its middle can be hundreds of metres from the gate. The nearest edge may still not be an entrance.
- **data.gov.sg refuses Python's default user agent** with a 403, so the script sends its own.

## Stops near me

- **The phone does the search.** All the stops are already on it, so finding the closest ones needs no server and no key, and the location never leaves the app.
- **Phones can be vague about where they are.** With precise location off, a position can be kilometres out. The app says so when the phone reports an accuracy worse than 100 m.
- **Straight-line distance can mislead.** The nearest stop may be across an expressway or serve the opposite direction, so check the road name and where each bus is heading.
- **Ask for a fresh position each time.** Letting the browser reuse a recent one made "Update my location" appear to do nothing in testing.
- **Location needs https.** It works on `localhost` and the online app, but not at a plain `http://` address on a phone.

## Which bus goes there

- **The phone works it out.** The routes are about 220 KB (roughly 40 KB sent), so the whole list is loaded when first needed. Only the live times need the server.
- **Direction matters.** A bus with the right number may be going the other way, or ending early. A live bus counts only if the stop where it ends is at or after the stop to get off at.
- **Loops call at some stops twice.** The app picks the visit with the shorter ride and uses LTA's visit number to show only those buses.
- **The best stop may be across the road.** From stop 83139, bus 15 takes 41 stops to Pasir Ris. From stop 83159, 60 m away, it takes 28. So the app also checks stops within 500 m.
- **There are no ride times.** The saved routes only have the order of stops. The app shows the number of stops, and uses a rough 1.5 minutes per stop only to sort the list.

## Next stops during the ride

- **A web app can't follow a ride with the screen off.** Browsers [hold back location](https://www.w3.org/TR/geolocation/) while a page is hidden, so there is no alert from a pocket. The page asks the phone to keep the screen on instead, which works in iPhone home screen apps [from iOS 18.4](https://bugs.webkit.org/show_bug.cgi?id=254545). An alert with the screen off would need an app from the App Store or Play Store.
- **One position isn't enough on a loop.** Both sides of a road look the same, so the app scores every part of the route and lets the direction of travel settle it. The first few hundred metres can be wrong on such roads.
- **The saved routes have no road shapes.** The app draws straight lines between stops. In simulated rides along real road shapes, on about a quarter of the services, it had the right stop about 97 to 99% of the time. The misses were mostly on winding roads and detours.
- **It can tell when the direction is wrong.** If the phone moves backwards along the chosen direction and forwards along the other, the page offers to switch.
- **LTA's feed doesn't say which bus you are on.** The next stop comes from the phone's location, not from the bus.

## Delay alerts

- **LTA doesn't say when a bus is delayed.** The arrival reply has only the current estimate, so the app compares each answer with earlier ones for the same stop. "Delayed" means later than the estimate first seen, not later than the timetable.
- **LTA gives buses no ID.** The app matches them by order and time: when the first bus leaves, the rest move up one place. If a match looks implausible, it starts afresh rather than risk a false flag.
- **One change isn't a delay.** Estimates can wobble, so a bus is flagged only after moving at least 2 minutes later over two or more changes, or one change after more than a minute without an update. The limits are at the top of `web-app/late.js` and are guesses until tried on real buses.
- **It only sees what happens while a stop is open.** After 5 minutes without an update, it forgets.
- **Alerts on a locked phone are a bigger step.** They need push notifications and a server job that keeps checking LTA.

## Keys and privacy

- **The key stays on the server.** The browser only talks to the proxy, and a test checks that the key never appears in a response.
- **The local key and the online key are separate.** `proxy-worker/.dev.vars` is only for running locally. Cloudflare needs its own copy through `wrangler secret put`.
- **Hidden prompts give no feedback.** You can't tell whether a paste worked, or happened twice. This version (zsh, run from the app folder) strips spaces and prints only the length:

  ```
  read -s "K?Paste LTA API Account Key: "; K=${K//[[:space:]]/}; printf 'LTA_ACCOUNT_KEY=%s\n' "$K" > proxy-worker/.dev.vars; echo; echo "Saved ${#K} characters"; unset K
  ```

- **Git ignoring a file doesn't stop cloud sync.** If the project folder is in iCloud Drive or similar, `.dev.vars` can sync too. Keep the folder elsewhere if the key should stay on one computer.
- **The online app has no sign-in.** Anyone with its address can use it, and their lookups use the owner's LTA key. They can't see the key.

## App design

- **Caching limits calls to LTA.** Each stop is cached for 15 seconds, and failures are not cached. The cache is in memory because Cloudflare's Cache API does nothing on `workers.dev` addresses. Each running copy of the worker has its own cache, so LTA can still get more than one call per stop in 15 seconds.
- **The countdown uses the server's clock.** The proxy sends its current time, so a phone with the wrong time still shows the right minutes.
- **The app fetches from the network first.** The offline copy is only a fallback, so a new version appears after a reload. Arrival times are never stored for offline use.
- **Saved stops live on one device.** They are kept in the browser's local storage. They don't sync, and clearing the site's data removes them.
- **Send a phone only what it needs.** The food list is 2.6 MB, so `npm run build` cuts it into squares of about 1 km, and the app loads the few around the chosen place.
- **Measure from what the person chose.** For a stop, distance is from the stop; for a station, it is from the closest exit, because big stations have exits hundreds of metres apart.
- **A feature people can't find might as well be missing.** The first version could save stops, but the button was easy to overlook and there was no visible way back to the list. Stars in the lists and a "Saved stops" link address that.

## Publishing changes

- **Nothing reaches the phone until `npm run deploy` runs on the Mac.** Pushing to GitHub doesn't update the online app.
- **The worker's name is part of the web address.** Renaming it in `proxy-worker/wrangler.toml` creates a second app at a new address. The LTA key has to be added there again, and saved stops stay behind because browsers keep them per address. The old app stays online until it is deleted.
- **Choose the name and address early.** Changing the display name was easy. Changing the address meant starting again on the phone.
- **Phones hold on to icons.** The home screen can keep the name and picture from when the app was added, so a change may need the icon to be added again. The `?v=` number on the icon links stops browsers reusing an old copy.

## Setup snags

- **Unzipping into a folder of the same name** left one `sg_bus` inside another. Renaming the inner one made it clear which held the app. The right folder is the one with `package.json` in it.
- **Pasting a folder path into Terminal without `cd`** gives "permission denied", because the shell tries to run the folder.

## What the tests cover

`npm test` runs the proxy tests against simulated LTA and Google replies: input checks, key handling, caching, errors, and tidying up the data. It also checks distances to parks, the order of the closest stops, that stop 78201 lists its fitness corner, and which buses go where, including loops and short trips, following a ride, including loops, gaps and going the wrong way, and flagging buses that keep slipping, including when another bus leaves or appears. There are no automated tests for the app's pages; it was checked in a phone-sized browser. Real use still found problems those checks missed, such as how the Google Maps phone app handles a link.

## What the next features need

These are suggestions, not decisions.

- **Real-world checks first:** see whether "Delayed" shows up too often or too late at a real stop, and whether next stops keeps up on a real ride. Adjust the limits in `late.js` and `track.js` from that.
- **Delay alerts on a locked phone:** push notifications, plus a server job that watches chosen buses.
- **Trips with a change:** the saved routes could find where two buses meet, but sensible suggestions also need ride times and the MRT.
