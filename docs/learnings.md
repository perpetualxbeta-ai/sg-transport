# Learnings and observations

Notes from building the first version, as of 27 December 2026.

## Where things stand

| Item | Status |
| --- | --- |
| Live arrivals by stop | Working. Real times seen on a Mac for stop 83139 (services 15, 150 and 155). |
| Online on Cloudflare Workers | Working, confirmed by the owner. |
| Saved stops update (stars in lists, link back to the saved list) | Built and tested in a phone-sized browser with simulated times. Not yet confirmed online or on a real phone. |
| Food tab, saved list | Built and tested in a phone-sized browser with the real list. |
| Food tab, Google ratings | Built and tested with simulated Google answers. Not yet run with a real Google key. |
| Delay alerts | Not built. |
| Finding your way by location | Not built. |
| Next stops during the ride | Not built. |

## LTA DataMall

- **Use the API Account Key, not the SDK key.** LTA issues both. With the SDK key, the app shows "LTA rejected the key"; switching to the API Account Key fixed it.
- **Arrival times are LTA's estimates.** The app displays them and does no prediction of its own.
- **Not every bus is tracked live.** LTA marks each bus as monitored or not. The app labels unmonitored ones "Timetable". This was seen in real use on some later buses.
- **Missing buses come back as blanks.** LTA always sends three bus slots per service and leaves unused ones empty, so the proxy drops any without a valid time.
- **A loop service can call at the same stop twice.** The proxy splits rows by service, destination and visit number so the two directions don't mix.
- **The stop list comes in pages of 500.** `npm run stops` keeps asking until a page comes back short.
- **The current stop list came from BusRouter SG**, not directly from LTA. It has 5,210 stops, copied on 27 December 2026. It will go out of date until it is refreshed with `npm run stops`.

## Food and Google Maps

- **Stations and stops can be saved ahead; ratings and reviews can't.** Google's [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) ban pre-fetching or storing them, with place IDs as the main exception. So the app asks Google each time someone opens a place, and keeps nothing.
- **Reviews set the price.** Asking for reviews moves the whole request into Google's top tier, so rating, price level and opening status come with it at no extra cost. One request covers all 20 places.
- **A daily quota is the real spending cap.** Google's budget alerts don't stop charges. The app is public, so the quota matters.
- **Google limits how its content is shown.** The list needs the "Google Maps" credit, reviewer names and links, a note on how reviews are chosen, and public terms and privacy pages (`web-app/terms.html`). It must not be shown on a map from another provider.
- **A plain rating sort is misleading.** One five-star vote would beat 4.6 from a thousand people, so "Top rated" pulls places with few votes towards 4.0.
- **Google Maps links need a place name, not coordinates.** Searching for "food near 1.3737,103.94845" showed places 14 km away on a phone. The link now names the place in full ("Pasir Ris Bus Interchange", not LTA's "Pasir Ris Int") and centres the map on it. Google can still put sponsored places from elsewhere at the top.
- **A Google Maps search link can't be controlled.** In the phone app, "food near Pasir Ris Bus Interchange" listed a petrol station and a condo, with distances from the phone. Google decides the order and the filter, so the app now has its own list, and links only to one place at a time.
- **The free list comes from Overture Maps**, an open dataset built from Meta, Foursquare and Microsoft data. It can be stored, unlike Google's. It has no ratings, and some places in it have closed. 357 of the 5,210 stops have no listed food within 500 m.
- **Overture needs cleaning.** The script drops low-confidence entries, bars, and shops filed under food by mistake, and merges the same place listed twice.
- **LTA's station data is untidy.** New stations are filed under codes such as CC30, and Marina South is listed though it isn't open. `scripts/fetch-stations.mjs` handles both.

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
- **A feature people can't find might as well be missing.** The first version could save stops, but the button was easy to overlook and there was no visible way back to the list. Stars in the lists and a "Saved stops" link address that.

## Setup snags

- **Unzipping into a folder of the same name** left one `sg_bus` inside another. Renaming the inner one made it clear which held the app. The right folder is the one with `package.json` in it.
- **Pasting a folder path into Terminal without `cd`** gives "permission denied", because the shell tries to run the folder.

## What the tests cover

`npm test` runs the proxy tests against simulated LTA and Google replies: input checks, key handling, caching, errors, and tidying up the data. There are no automated tests for the web app itself; it was checked by hand in a browser.

## What the next features need

These are suggestions, not decisions.

- **Delay alerts:** LTA's arrival reply has no "delayed" flag that the app uses. One approach is to remember earlier estimates for the same bus and flag it when they keep slipping.
- **Finding your way by location:** the stop list already includes coordinates, so "stops near me" is a small first step. Full directions would need more.
- **Next stops during the ride:** this needs LTA's bus route data, which isn't in the project yet.
