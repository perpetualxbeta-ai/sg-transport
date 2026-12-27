# SG Bus Arrival

Type a bus stop code and see the next three buses for every service. Times come from LTA DataMall's live arrival estimates.

## Run it

You need Node 22 or newer and an LTA DataMall **API Account Key** (free, requested at https://datamall.lta.gov.sg). LTA's SDK key won't work.

1. In this folder, run `npm install`.
2. Create `proxy-worker/.dev.vars` containing one line: `LTA_ACCOUNT_KEY=your-key`. Git ignores this file.
3. Run `npm run dev` and open the address it prints. Try stop 83139.

## Save stops

Tap the star beside a stop in the list, or **Save stop** on its page. Saved stops are listed when the app opens and stay on that phone only. Tap the star again to remove one.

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

- `proxy-worker/` holds the key, asks LTA for arrivals and caches each stop for 15 seconds.
- `web-app/` is the installable mobile web app. It refreshes every 20 seconds while open.
- `static-data/stops.json` is the list of stop codes, names and locations.
- `npm test` runs the proxy tests.

See [docs/learnings.md](docs/learnings.md) for what we learned building it and what is still to come.
