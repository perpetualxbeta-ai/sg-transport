# SG Transport

See the next three buses for every service at any bus stop, spot buses that are running late, find the stops closest to you, see which bus goes where you're heading, follow your next stops during the ride, or find food, parks, playgrounds and fitness corners near a station or stop. Bus times come from LTA DataMall's live arrival estimates.

## Run it

You need Node 22 or newer and an LTA DataMall **API Account Key** (free, requested at https://datamall.lta.gov.sg). LTA's SDK key won't work.

1. In this folder, run `npm install`.
2. Create `proxy-worker/.dev.vars` containing one line: `LTA_ACCOUNT_KEY=your-key`. Git ignores this file.
3. Run `npm run dev` and open the address it prints. Try stop 83139.

## Spot delayed buses

A bus is marked **Delayed**, in red, when its estimated arrival keeps moving later: at least 2 minutes in all, usually over two or more updates. The mark goes once the bus has mostly caught up. It shows on a stop's page and on **Which bus goes there?**.

The app compares estimates while you have the stop open, so a bus that was already late when you opened it isn't marked until it slips further. If you leave the stop and come back within 5 minutes, it carries on. Buses marked "Timetable" are never flagged. There are no alerts while the app is closed or the phone is locked.

## Find stops near you

Tap **Stops near me** on the Buses tab and allow location. It lists the 10 closest stops with their distances, nearest first. Each stop's page has a link to walking directions on Google Maps. Your location is used on the phone only; it isn't saved or sent to the app's server. Phones share location only with https addresses, so on a phone this needs the online app.

## See which bus goes there

Open your stop, tap **Which bus goes there?**, then pick an MRT or LRT station or another stop. It lists the direct buses with their live times, where to get off, how many stops it takes and the walk at the end (up to 500 m). Stops within 500 m that have other direct buses, or a much shorter ride, are listed below. Trips that change bus or use the MRT aren't covered; a link opens those on Google Maps. Try stop 78201 to Pasir Ris.

## See your next stops during the ride

Tap **Next stops** beside a bus, or **On a bus? See your next stops** on the Buses tab and type the bus number. The page follows your location and shows the next stop and the ones after it. Tap the stop where you want to get off, and it counts down to it and tells you when to press the bell. From **Which bus goes there?**, that stop is already chosen.

Keep the page open. Phones stop sharing location with web apps when the screen is off or another app is open, so there is no alert then; the page asks the phone to keep the screen on, and catches up when you come back. On an iPhone, keeping the screen on from the home screen app needs iOS 18.4 or later. Your location is used on the phone only.

## Save stops

Tap the star beside a stop in the list, or **Save stop** on its page. Saved stops are listed when the app opens and stay on that phone only. Tap the star again to remove one.

## Find food

Open the **Food** tab, then search for an MRT or LRT station or a bus stop. It lists every saved food place within 500 m, nearest first, measured from the stop or the closest station exit. Tap a place to see its ratings and reviews on Google Maps. This is free and needs no key. Each stop's bus page also links to its food list.

### Optional: ratings inside the app

With a Google Maps key, the tab shows up to 20 popular places with their ratings, opening status and a few reviews instead, and falls back to the saved list when the daily limit is used up. Google charges for this, so set the daily limit before adding the key. Each place opened in the Food tab is one "Nearby Search Enterprise + Atmosphere" request: 1,000 a month are free, then US$40 per 1,000 ([price list](https://developers.google.com/maps/billing-and-pricing/pricing), checked 27 December 2026).

1. In the [Google Cloud console](https://console.cloud.google.com), create a project, turn on billing and enable **Places API (New)**.
2. Open that API's **Quotas** tab, find the Nearby Search requests **per day** limit and set it to **30**. That is at most 930 a month, inside the free allowance. A budget alert only sends an email; it doesn't stop charges.
3. Create an API key and restrict it to **Places API (New)**.
4. For the online app, run this and paste the key: `npx wrangler secret put GOOGLE_MAPS_KEY --cwd proxy-worker`
5. For running locally, add a second line to `proxy-worker/.dev.vars`: `GOOGLE_MAPS_KEY=your-key`

The app has no sign-in, so visitors share the 30 a day. After that, the tab shows the saved list until the limit resets at midnight Pacific time (3 or 4 pm in Singapore).

## Find parks, playgrounds and fitness corners

Open the **Parks & play** tab and search for a station or stop, or use the link on a stop's bus page. It lists what is within 500 m, nearest first, with buttons to show only one kind. Tap a place to see the spot on Google Maps. Try stop 78201. It is free and needs no key.

## Refresh the food list

`static-data/food.json` holds about 28,700 places from [Overture Maps](https://overturemaps.org), which publishes monthly. To rebuild it from the newest release (about a minute, free, no key):

```
pip install pyarrow && python3 scripts/fetch-food.py
```

Then update the release date in `web-app/terms.html`. The licences and credits are in `static-data/LICENSE-2.0.txt`, `static-data/food-NOTICE.txt` and the terms page; keep them with the data.

## Refresh the parks and play list

`static-data/play.json` holds about 4,300 places from NParks, Sport Singapore, HDB and OpenStreetMap. To rebuild it (under a minute, free, no key):

```
pip install pyarrow shapely && python3 scripts/fetch-play.py
```

Then update the dates in `web-app/terms.html`. The list includes OpenStreetMap data, so it is shared under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/); keep the credits with it.

## Refresh the station list

`static-data/stations.json` comes from LTA's [MRT Station Exit dataset](https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view), which is updated every six months. Run `npm run stations` to rebuild it; no key is needed. New stations often arrive under a line code, and the script names any it doesn't recognise.

## Refresh the stops and routes

`static-data/stops.json` and `static-data/routes.json` come from LTA DataMall, downloaded on 27 December 2026. LTA changes stops and routes, so rebuild both now and then. This takes about 60 requests and uses the key already saved in `proxy-worker/.dev.vars`, so there is nothing to paste:

```
LTA_ACCOUNT_KEY="$(grep '^LTA_ACCOUNT_KEY=' proxy-worker/.dev.vars | cut -d= -f2-)" npm run stops
```

## Put it online

It deploys to Cloudflare Workers. Phones need this (or another https address) to install it to the home screen.

```
npx wrangler login
npm run deploy
npx wrangler secret put LTA_ACCOUNT_KEY --cwd proxy-worker
```

## How it fits together

- `proxy-worker/` holds the keys, asks LTA for arrivals and caches each stop for 15 seconds. It also asks Google for food places, which it never caches.
- `web-app/` is the installable mobile web app. It refreshes every 20 seconds while open, and `late.js` compares each update with the ones before it to spot delays. The icon is drawn in `icon.svg`; after changing it, export both PNGs and raise the `?v=` number wherever they are used, so phones don't keep an old copy.
- `static-data/` has the bus stops (`stops.json`), the stops each bus calls at in order (`routes.json`), the MRT and LRT stations with their exits (`stations.json`) and the food places (`food.json`), which `npm run build` cuts into 1 km squares so a phone loads only what it needs, and the parks, playgrounds and fitness corners (`play.json`).
- `npm test` runs the proxy tests and the distance, route, ride and delay tests, which cover the closest stops, nearby parks, which buses go where, following a ride and spotting delayed buses.

See [docs/learnings.md](docs/learnings.md) for what we learned building it and what is still to come.
