// GET /api/food?lat=1.3007&lng=103.8561 -> up to 20 popular food places nearby, with
// Google ratings and reviews. Each call is billed to the owner's Google key, so it runs
// only when someone opens a place. Google's terms don't allow keeping ratings or reviews,
// so unlike bus arrivals nothing here is cached.
const GOOGLE_URL = 'https://places.googleapis.com/v1/places:searchNearby';
const RADIUS_M = 500;
const TYPES = [
  'restaurant', 'food_court', 'cafe', 'coffee_shop', 'bakery',
  'fast_food_restaurant', 'meal_takeaway', 'dessert_shop',
];
// Reviews put the whole call in Google's top price tier, so the other fields come at no extra cost.
const FIELDS = [
  'id', 'displayName', 'primaryTypeDisplayName', 'location', 'googleMapsUri', 'attributions', 'businessStatus',
  'rating', 'userRatingCount', 'priceLevel', 'currentOpeningHours.openNow', 'reviews',
].map((f) => `places.${f}`).join(',');

export async function food(request, env, url) {
  // Only this app's own pages may spend the owner's Google allowance. Browsers always send this
  // header, but a script can fake it, so Google's daily limit is still what caps the cost.
  if (request.headers.get('Sec-Fetch-Site') !== 'same-origin') return reply({ error: 'forbidden' }, 403);

  const lat = coordinate(url, 'lat', 1.1, 1.5);
  const lng = coordinate(url, 'lng', 103.5, 104.2);
  if (lat === null || lng === null) return reply({ error: 'bad_location' }, 400);
  if (!env.GOOGLE_MAPS_KEY) return reply({ error: 'missing_google_key' }, 500);

  try {
    const res = await fetch(GOOGLE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.GOOGLE_MAPS_KEY,
        'X-Goog-FieldMask': FIELDS,
      },
      body: JSON.stringify({
        includedTypes: TYPES,
        excludedPrimaryTypes: ['hotel', 'shopping_mall'],
        maxResultCount: 20,
        rankPreference: 'POPULARITY',
        languageCode: 'en',
        regionCode: 'SG',
        locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: RADIUS_M } },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return reply({ error: await why(res) }, 502);
    return reply({ places: tidy(await res.json()) });
  } catch {
    return reply({ error: 'google_unavailable' }, 502);
  }
}

function coordinate(url, name, min, max) {
  const text = url.searchParams.get(name) ?? '';
  const value = Number(text);
  return /^\d+(\.\d+)?$/.test(text) && value >= min && value <= max ? value : null;
}

async function why(res) {
  const { error } = await res.json().catch(() => ({}));
  console.error(`Google answered ${res.status}: ${error?.message ?? ''}`); // seen in the owner's logs only
  if (res.status === 429) return 'google_limit';
  const badKey = error?.details?.some((d) => d.reason === 'API_KEY_INVALID');
  return res.status === 401 || res.status === 403 || badKey ? 'google_rejected_key' : 'google_unavailable';
}

export function tidy(raw) {
  return (raw.places ?? [])
    .filter((p) => !p.businessStatus || p.businessStatus === 'OPERATIONAL')
    .map((p) => ({
      id: p.id,
      name: p.displayName?.text ?? 'Unnamed place',
      kind: p.primaryTypeDisplayName?.text ?? null,
      lat: p.location?.latitude,
      lng: p.location?.longitude,
      url: p.googleMapsUri,
      rating: p.rating ?? null,
      ratings: p.userRatingCount ?? 0,
      price: p.priceLevel ?? null,
      open: p.currentOpeningHours?.openNow ?? null,
      credits: (p.attributions ?? []).map((a) => ({ name: a.provider, url: a.providerUri })),
      reviews: (p.reviews ?? []).map((r) => ({
        rating: r.rating,
        text: r.text?.text ?? '',
        translated: !!r.originalText && r.originalText.languageCode !== r.text?.languageCode,
        when: r.relativePublishTimeDescription ?? '',
        author: r.authorAttribution?.displayName ?? 'A Google user',
        authorUrl: r.authorAttribution?.uri,
        photo: r.authorAttribution?.photoUri,
        url: r.googleMapsUri,
        report: r.flagContentUri,
      })),
    }));
}

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
