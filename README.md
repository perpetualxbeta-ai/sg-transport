# SG Bus Arrival

Type a bus stop code and see the next three buses for every service. Times come from LTA DataMall's live arrival estimates.

## Run it

You need Node 22 or newer and an LTA DataMall **API Account Key** (free, requested at https://datamall.lta.gov.sg). LTA's SDK key won't work.

1. In this folder, run `npm install`.
2. Create `proxy-worker/.dev.vars` containing one line: `LTA_ACCOUNT_KEY=your-key`. Git ignores this file.
3. Run `npm run dev` and open the address it prints. Try stop 83139.

## Save stops

Tap the star beside a stop in the list, or **Save stop** on its page. Saved stops are listed when the app opens and stay on that phone only. Tap the star again to remove one.

## Find food

Open the **Food** tab, then search for an MRT or LRT station or a bus stop. Up to 20 popular places within about 500 m appear with their Google rating, opening status and a few reviews. Each stop's bus page also links to its food list.

Ratings need a Google Maps key. Without one, the tab links to the same search in Google Maps.

### Switch on ratings

Google charges for this, so set the daily limit before adding the key. Each place opened in the Food tab is one "Nearby Search Enterprise + Atmosphere" request: 1,000 a month are free, then US$40 per 1,000 ([price list](https://developers.google.com/maps/billing-and-pricing/pricing), checked 27 December 2026).

1. In the [Google Cloud console](https://console.cloud.google.com), create a project, turn on billing and enable **Places API (New)**.
2. Open that API's **Quotas** tab, find the Nearby Search requests **per day** limit and set it to **30**. That is at most 930 a month, inside the free allowance. A budget alert only sends an email; it doesn't stop charges.
3. Create an API key and restrict it to **Places API (New)**.
4. For the online app, run this and paste the key: `npx wrangler secret put GOOGLE_MAPS_KEY --cwd proxy-worker`
5. For running locally, add a second line to `proxy-worker/.dev.vars`: `GOOGLE_MAPS_KEY=your-key`

The app has no sign-in, so visitors share the 30 a day. After that, the tab shows only the Google Maps link until the limit resets at midnight Pacific time (3 or 4 pm in Singapore).

## Refresh the station list

`static-data/stations.json` comes from LTA's [MRT Station Exit dataset](https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view), which is updated every six months. Run `npm run stations` to rebuild it; no key is needed. New stations often arrive under a line code, and the script names any it doesn't recognise.

## Refresh the stop list

`static-data/stops.json` starts as a copy of the public list at https://data.busrouter.sg, taken on 27 December 2026. LTA adds and moves stops, so now and then replace it with LTA's own. The prompt hides the key as you paste it (zsh, the Mac default):

```
read -s "LTA_ACCOUNT_KEY?LTA key: " && export LTA_ACCOUNT_KEY && npm run stops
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
- `web-app/` is the installable mobile web app. It refreshes every 20 seconds while open.
- `static-data/` has the bus stops (`stops.json`) and the MRT and LRT stations with their exits (`stations.json`).
- `npm test` runs the proxy tests.

See [docs/learnings.md](docs/learnings.md) for what we learned building it and what is still to come.
