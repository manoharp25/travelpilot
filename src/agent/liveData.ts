import type {
  ActivityCategory,
  CurrencyCode,
  DestinationCatalog,
  HotelOption,
  InterestTag,
  PlaceCandidate,
} from '../types';
import { setLiveFxRates } from './geo';
import { registerCustomDestination } from '../data/destinations';

export interface CitySearchResult {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  region: string;
  lat: number;
  lng: number;
  timezone?: string;
}

const EXCLUDED_KEYWORDS = [
  'constituency',
  'medical college',
  'hospital',
  'clinic',
  'school',
  'university',
  'college',
  'institute of technology',
  'stadium',
  'bus depot',
  'bus stand',
  'railway station',
  'airport',
  'junction',
  'police',
  'court',
  'diocese',
  'kingdom of',
  'district',
  'tehsil',
  'taluka',
  'municipality',
  'corporation',
  'assembly',
  'headquarters',
  'bank',
  'election',
  'murder',
  'riot',
  'battle of',
  'massacre',
  'highway',
  'expressway',
  'flyover',
  'metro station',
  'road',
  'marg',
  'cantonment',
  'jail',
  'prison',
  'cemetery',
  'power station',
  'factory',
  'list of',
  'demographics',
  'history of',
];

function inferCurrency(countryCode: string): CurrencyCode {
  const cc = countryCode.toUpperCase();
  if (cc === 'IN') return 'INR';
  if (cc === 'JP') return 'JPY';
  if (['FR', 'DE', 'IT', 'ES', 'PT', 'NL', 'BE', 'AT', 'GR', 'IE', 'FI'].includes(cc)) return 'EUR';
  return 'USD';
}

function priceScaleForCountry(countryCode: string): number {
  const cc = countryCode.toUpperCase();
  if (['IN', 'NP', 'LK', 'VN', 'ID', 'PH', 'TH', 'EG'].includes(cc)) return 0.48;
  if (['MY', 'MX', 'TR', 'GR', 'PT', 'HU', 'CZ', 'PL', 'AE'].includes(cc)) return 0.85;
  if (['US', 'CH', 'NO', 'GB', 'AU', 'SG', 'DK'].includes(cc)) return 1.35;
  return 1.0;
}

function classifyPlace(title: string, extract: string): {
  category: ActivityCategory;
  indoor: boolean;
  weatherSensitive: boolean;
  openHour: string;
  closeHour: string;
  durationMin: number;
  baseCostUSD: number;
  tags: InterestTag[];
  bestTime: PlaceCandidate['bestTime'];
  bookingRequired: boolean;
  closedDays: number[];
} {
  const text = `${title} ${extract}`.toLowerCase();

  if (/(museum|gallery|art centre|art center|science centre|planetarium|aquarium|oceanarium)/.test(text)) {
    return {
      category: 'museum',
      indoor: true,
      weatherSensitive: false,
      openHour: '09:30',
      closeHour: '17:30',
      durationMin: 95,
      baseCostUSD: 14,
      tags: ['art', 'heritage', 'family'],
      bestTime: 'afternoon',
      bookingRequired: true,
      closedDays: [1],
    };
  }
  if (/(palace|haveli|mansion|cathedral|basilica|opera|theatre|theater|hall|library|memorial|chateau)/.test(text)) {
    return {
      category: 'culture',
      indoor: true,
      weatherSensitive: false,
      openHour: '09:00',
      closeHour: '18:00',
      durationMin: 90,
      baseCostUSD: 12,
      tags: ['heritage', 'art', 'views'],
      bestTime: 'afternoon',
      bookingRequired: false,
      closedDays: [],
    };
  }
  if (/(bazaar|market|mall|arcade|souk|plaza|shopping|square|street|lane)/.test(text)) {
    return {
      category: 'market',
      indoor: /(mall|arcade|covered|hall|market)/.test(text),
      weatherSensitive: !/(mall|arcade|covered|hall)/.test(text),
      openHour: '10:00',
      closeHour: '21:30',
      durationMin: 80,
      baseCostUSD: 18,
      tags: ['markets', 'food', 'nightlife'],
      bestTime: 'evening',
      bookingRequired: false,
      closedDays: [],
    };
  }
  if (/(restaurant|cafe|café|bakery|brewery|winery|tea house|food|tavern|dining)/.test(text)) {
    return {
      category: 'dining',
      indoor: true,
      weatherSensitive: false,
      openHour: '11:30',
      closeHour: '22:30',
      durationMin: 80,
      baseCostUSD: 22,
      tags: ['food', 'nightlife'],
      bestTime: 'evening',
      bookingRequired: true,
      closedDays: [],
    };
  }
  if (/(lake|beach|park|garden|botanical|hill|mountain|waterfall|island|forest|grove|river|promenade|bay|valley|sanctuary|zoo)/.test(text)) {
    return {
      category: 'nature',
      indoor: false,
      weatherSensitive: true,
      openHour: '06:30',
      closeHour: '19:00',
      durationMin: 95,
      baseCostUSD: 4,
      tags: ['nature', 'views', 'wellness'],
      bestTime: 'morning',
      bookingRequired: false,
      closedDays: [],
    };
  }
  if (/(temple|shrine|mosque|church|monastery|stupa|fort|citadel|castle|observatory|tower|gate|monument|arch)/.test(text)) {
    return {
      category: 'sightseeing',
      indoor: /(church|mosque|monastery)/.test(text),
      weatherSensitive: !/(church|mosque|monastery)/.test(text),
      openHour: '08:00',
      closeHour: '17:30',
      durationMin: 85,
      baseCostUSD: 8,
      tags: ['heritage', 'views'],
      bestTime: 'morning',
      bookingRequired: /(fort|castle|tower)/.test(text),
      closedDays: [],
    };
  }
  return {
    category: 'sightseeing',
    indoor: false,
    weatherSensitive: true,
    openHour: '08:30',
    closeHour: '19:00',
    durationMin: 75,
    baseCostUSD: 7,
    tags: ['heritage', 'views'],
    bestTime: 'afternoon',
    bookingRequired: false,
    closedDays: [],
  };
}

/** Fetches live USD FX rates from Frankfurter API (100% free, zero API key). */
export async function fetchLiveFxRates(): Promise<{ updated: boolean; date?: string }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR,EUR,JPY', {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { updated: false };
    const data = await res.json();
    if (data?.rates) {
      setLiveFxRates(data.rates);
      return { updated: true, date: data.date };
    }
    return { updated: false };
  } catch {
    return { updated: false };
  }
}

/**
 * Worldwide city search using free zero-key APIs:
 * 1. Vercel /api/geocode proxy (Nominatim w/ User-Agent) if deployed
 * 2. Open-Meteo Geocoding API (fast, CORS-enabled, zero key)
 */
export async function searchCitiesLive(query: string): Promise<CitySearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  // 1) Try our lightweight /api/geocode proxy first (Nominatim excels on places like Goa, Jaipur, Rishikesh)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.results) && json.results.length > 0) {
        return json.results;
      }
    }
  } catch {
    // Expected during pure local Vite dev without vercel dev
  }

  // 2) Direct CORS-enabled Open-Meteo Geocoding fallback
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = await res.json();
    const rows = Array.isArray(data?.results) ? data.results : [];
    return rows.map((r: Record<string, unknown>) => ({
      id: `city-${String(r.id ?? `${r.latitude}-${r.longitude}`)}`,
      name: String(r.name ?? q),
      country: String(r.country ?? ''),
      countryCode: String(r.country_code ?? 'US'),
      region: String(r.admin1 ?? r.country ?? ''),
      lat: Number(r.latitude),
      lng: Number(r.longitude),
      timezone: r.timezone ? String(r.timezone) : undefined,
    }));
  } catch {
    return [];
  }
}

/**
 * Dynamically builds a complete DestinationCatalog for ANY city on Earth using:
 *  - Optional Vercel /api/plan (server-side Gemini 2.5 Flash Free Tier)
 *  - Live Wikipedia GeoSearch API (zero-key, CORS-safe, real coordinates + descriptions + hero photo!)
 */
export async function buildDynamicDestination(city: CitySearchResult): Promise<DestinationCatalog> {
  const scale = priceScaleForCountry(city.countryCode);
  const defaultCurrency = inferCurrency(city.countryCode);

  // Attempt server-side Gemini enrichment via /api/plan if deployed on Vercel with GEMINI_API_KEY
  let aiEnriched: {
    places?: PlaceCandidate[];
    tagline?: string;
    heroImage?: string;
    typicalTempC?: number;
    seasonalNote?: string;
  } | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const res = await fetch('/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        cityName: city.name,
        country: city.country,
        countryCode: city.countryCode,
        lat: city.lat,
        lng: city.lng,
      }),
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.places) && json.places.length >= 6) {
        aiEnriched = json;
      }
    }
  } catch {
    // Graceful fallback to live Wikipedia GeoSearch
  }

  // Fetch live real landmarks + coordinates + descriptions + Wikimedia photos via Wikipedia GeoSearch (zero key!)
  let wikiPlaces: PlaceCandidate[] = [];
  let heroImage = aiEnriched?.heroImage ?? '';

  // Prefer the main Wikipedia CITY article photo first (e.g., Paris skyline, not a floorplan diagram!)
  if (!heroImage) {
    try {
      const cityPicRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
          city.name
        )}&prop=pageimages&piprop=thumbnail&pithumbsize=1400&format=json&origin=*`
      );
      if (cityPicRes.ok) {
        const j = await cityPicRes.json();
        const pages = Object.values(j?.query?.pages ?? {}) as Array<{ thumbnail?: { source?: string } }>;
        const src = pages[0]?.thumbnail?.source ?? '';
        if (src && !/(plan|map|diagram|coat|flag|logo|chart|seal|svg|drawing|coin|icon)/i.test(src)) {
          heroImage = src;
        }
      }
    } catch {
      // Continue to GeoSearch fallback below
    }
  }

  try {
    const geoUrl =
      `https://en.wikipedia.org/w/api.php?action=query&list=geosearch` +
      `&gscoord=${city.lat.toFixed(4)}|${city.lng.toFixed(4)}` +
      `&gsradius=10000&gslimit=50&format=json&origin=*`;
    const geoRes = await fetch(geoUrl);
    if (geoRes.ok) {
      const geoData = await geoRes.json();
      const rawItems: Array<{ pageid: number; title: string; lat: number; lon: number; dist: number }> =
        geoData?.query?.geosearch ?? [];

      const cityLower = city.name.toLowerCase();
      const filtered = rawItems.filter((item) => {
        const t = item.title.toLowerCase();
        if (t === cityLower) return false;
        if (EXCLUDED_KEYWORDS.some((kw) => t.includes(kw))) return false;
        if (item.title.length > 52) return false;
        return true;
      });

      const top = filtered.slice(0, 22);
      if (top.length > 0) {
        const ids = top.map((t) => t.pageid).join('|');
        const infoUrl =
          `https://en.wikipedia.org/w/api.php?action=query&pageids=${ids}` +
          `&prop=pageimages|extracts&exintro=1&explaintext=1&exsentences=1` +
          `&piprop=thumbnail&pithumbsize=1200&format=json&origin=*`;
        const infoRes = await fetch(infoUrl);
        const infoJson = infoRes.ok ? await infoRes.json() : {};
        const pages = infoJson?.query?.pages ?? {};

        wikiPlaces = top.map((item, idx) => {
          const p = pages[String(item.pageid)] ?? {};
          const extract = String(p.extract ?? '').trim();
          const thumb = p?.thumbnail?.source ? String(p.thumbnail.source) : '';
          const isGoodHeroPhoto =
            thumb && !/(plan|map|diagram|coat|flag|logo|chart|seal|svg|drawing|coin|icon|eglises|old_|1[0-8]\d\d)/i.test(thumb);
          if (!heroImage && isGoodHeroPhoto && idx < 8) {
            heroImage = thumb;
          }
          const meta = classifyPlace(item.title, extract);
          const costUSD = Math.round(meta.baseCostUSD * scale);
          const distLabel = item.dist < 1000 ? 'City Center' : `${(item.dist / 1000).toFixed(1)} km from center`;

          return {
            id: `wiki-${item.pageid}`,
            name: item.title.replace(`, ${city.name}`, ''),
            neighborhood: distLabel,
            category: meta.category,
            description:
              extract && extract.length > 18
                ? extract.slice(0, 140)
                : `Notable ${meta.category} landmark in ${city.name}.`,
            coords: { lat: item.lat, lng: item.lon },
            openHour: meta.openHour,
            closeHour: meta.closeHour,
            closedDays: meta.closedDays,
            durationMin: meta.durationMin,
            costUSD,
            indoor: meta.indoor,
            weatherSensitive: meta.weatherSensitive,
            priority: idx < 5 ? 1 : idx < 11 ? 2 : 3,
            tags: meta.tags,
            bestTime: meta.bestTime,
            bookingRequired: meta.bookingRequired,
            tips: meta.indoor
              ? `Sheltered indoor venue in ${city.name} — strong rain-day backup option.`
              : `Check local conditions; great paired with nearby stops to reduce transit.`,
            backupForCategories: meta.indoor
              ? ['sightseeing', 'nature', 'culture', 'dining']
              : undefined,
          };
        });
      }
    }
  } catch {
    // Handle offline smoothly below
  }

  // Ensure hero image exists via main Wikipedia city article thumbnail if not found yet
  if (!heroImage) {
    try {
      const cityPicRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
          city.name
        )}&prop=pageimages&piprop=thumbnail&pithumbsize=1400&format=json&origin=*`
      );
      if (cityPicRes.ok) {
        const j = await cityPicRes.json();
        const pages = Object.values(j?.query?.pages ?? {}) as Array<{ thumbnail?: { source?: string } }>;
        heroImage = pages[0]?.thumbnail?.source ?? '';
      }
    } catch {
      // Leave blank -> editorial gradient fallback
    }
  }

  const combinedPlaces: PlaceCandidate[] = [...(aiEnriched?.places ?? [])];
  for (const wp of wikiPlaces) {
    if (!combinedPlaces.some((p) => p.name.toLowerCase() === wp.name.toLowerCase())) {
      combinedPlaces.push(wp);
    }
  }

  // Guarantee indoor rainy-day & dining anchors exist for EVERY destination on Earth
  const indoorCount = combinedPlaces.filter((p) => p.indoor).length;
  if (indoorCount < 4) {
    combinedPlaces.push(
      {
        id: `dyn-museum-${city.id}`,
        name: `${city.name} Heritage & Art Gallery`,
        neighborhood: 'Central District',
        category: 'museum',
        description: `Indoor cultural showcase exploring regional history and visual arts in ${city.name}.`,
        coords: { lat: city.lat + 0.006, lng: city.lng - 0.005 },
        openHour: '09:30',
        closeHour: '18:00',
        closedDays: [1],
        durationMin: 90,
        costUSD: Math.round(10 * scale),
        indoor: true,
        weatherSensitive: false,
        priority: 2,
        tags: ['art', 'heritage', 'family'],
        bestTime: 'afternoon',
        bookingRequired: false,
        tips: 'Climate-controlled indoor fallback when outdoor plans face weather.',
        backupForCategories: ['sightseeing', 'nature', 'culture'],
      },
      {
        id: `dyn-market-${city.id}`,
        name: `${city.name} Central Covered Market`,
        neighborhood: 'Old Quarter',
        category: 'market',
        description: `Local artisan stalls, regional snacks, and coffee tucked under a sheltered market roof.`,
        coords: { lat: city.lat - 0.005, lng: city.lng + 0.007 },
        openHour: '09:30',
        closeHour: '21:00',
        closedDays: [],
        durationMin: 80,
        costUSD: Math.round(14 * scale),
        indoor: true,
        weatherSensitive: false,
        priority: 2,
        tags: ['food', 'markets', 'family'],
        bestTime: 'afternoon',
        bookingRequired: false,
        tips: 'Rain-proof lunch and souvenir anchor.',
        backupForCategories: ['dining', 'sightseeing', 'market'],
      },
      {
        id: `dyn-dinner-${city.id}`,
        name: `Local Flavors Kitchen · ${city.name}`,
        neighborhood: 'City Center',
        category: 'dining',
        description: `Curated evening table highlighting signature local dishes and regional specialties.`,
        coords: { lat: city.lat + 0.003, lng: city.lng + 0.006 },
        openHour: '17:30',
        closeHour: '23:00',
        closedDays: [],
        durationMin: 90,
        costUSD: Math.round(22 * scale),
        indoor: true,
        weatherSensitive: false,
        priority: 1,
        tags: ['food', 'nightlife'],
        bestTime: 'evening',
        bookingRequired: true,
        tips: 'Reserve ahead for peak evening seating.',
        backupForCategories: ['dining'],
      },
      {
        id: `dyn-cafe-${city.id}`,
        name: `${city.name} Artisan Roasters & Bistro`,
        neighborhood: 'Downtown',
        category: 'dining',
        description: `Cozy indoor cafe ideal for morning espresso, brunch, or a relaxed weather break.`,
        coords: { lat: city.lat - 0.004, lng: city.lng - 0.004 },
        openHour: '08:00',
        closeHour: '21:30',
        closedDays: [],
        durationMin: 65,
        costUSD: Math.round(12 * scale),
        indoor: true,
        weatherSensitive: false,
        priority: 2,
        tags: ['food', 'wellness'],
        bestTime: 'evening',
        bookingRequired: false,
        tips: 'Indoor seating near central transit.',
        backupForCategories: ['dining', 'market'],
      }
    );
  }

  // Ensure at least 12 spots even if offline
  while (combinedPlaces.length < 10) {
    const idx = combinedPlaces.length;
    const angle = (idx / 10) * Math.PI * 2;
    combinedPlaces.push({
      id: `dyn-spot-${city.id}-${idx}`,
      name: `${city.name} ${['Old Town Walk', 'Panoramic Viewpoint', 'Cultural Quarter', 'Waterfront Promenade', 'Design District'][idx % 5]}`,
      neighborhood: 'Central Zone',
      category: idx % 2 === 0 ? 'sightseeing' : 'culture',
      description: `Explorer highlight in ${city.name} with easy access from central stays.`,
      coords: {
        lat: city.lat + Math.sin(angle) * 0.015,
        lng: city.lng + Math.cos(angle) * 0.018,
      },
      openHour: '08:30',
      closeHour: '19:30',
      closedDays: [],
      durationMin: 75,
      costUSD: Math.round((idx % 3 === 0 ? 0 : 8) * scale),
      indoor: idx % 2 === 1,
      weatherSensitive: idx % 2 === 0,
      priority: 3,
      tags: ['heritage', 'views'],
      bestTime: 'afternoon',
      bookingRequired: false,
      tips: 'Add your own custom venues or swap anytime.',
    });
  }

  const hotels: HotelOption[] = [
    {
      id: `ht-${city.id}-comfort`,
      name: `${city.name} Central Boutique Stay`,
      neighborhood: 'City Center',
      coords: { lat: city.lat + 0.002, lng: city.lng + 0.002 },
      nightlyUSD: Math.round(112 * scale),
      tier: 'comfort',
      rating: 4.7,
      checkInTime: '15:00',
      checkOutTime: '11:00',
    },
    {
      id: `ht-${city.id}-boutique`,
      name: `The ${city.name} Heritage House`,
      neighborhood: 'Historic Quarter',
      coords: { lat: city.lat - 0.006, lng: city.lng + 0.004 },
      nightlyUSD: Math.round(168 * scale),
      tier: 'boutique',
      rating: 4.9,
      checkInTime: '15:00',
      checkOutTime: '11:00',
    },
    {
      id: `ht-${city.id}-budget`,
      name: `${city.name} Transit Lodge`,
      neighborhood: 'Station District',
      coords: { lat: city.lat - 0.011, lng: city.lng - 0.008 },
      nightlyUSD: Math.round(66 * scale),
      tier: 'budget',
      rating: 4.4,
      checkInTime: '14:00',
      checkOutTime: '10:00',
    },
  ];

  const catalog: DestinationCatalog = {
    id: `custom-${city.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${city.countryCode.toLowerCase()}`,
    name: city.name,
    country: city.country || 'World',
    regionLabel: city.region || city.country || 'Live Destination',
    heroImage,
    tagline: aiEnriched?.tagline ?? `Live-assembled itinerary using real ${city.name} landmarks & forecasts`,
    defaultCurrency,
    center: { lat: city.lat, lng: city.lng },
    defaultZoom: 12,
    timezoneLabel: city.timezone ?? 'Local Time',
    typicalTempC: aiEnriched?.typicalTempC ?? 22,
    seasonalNote:
      aiEnriched?.seasonalNote ??
      `Live landmarks fetched from Wikipedia GeoSearch & forecast powered by Open-Meteo.`,
    avgMealUSD: Math.round(16 * scale),
    transitBaseUSD: Number((2.2 * scale).toFixed(2)),
    hub: {
      id: `hub-${city.id}`,
      name: `${city.name} Airport / Central Rail`,
      code: city.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'HUB',
      type: 'airport',
      coords: { lat: city.lat + 0.048, lng: city.lng - 0.045 },
      transferToCenterMin: 28,
      transferUSD: Math.round(11 * scale),
    },
    hotels,
    places: combinedPlaces.slice(0, 22),
  };

  registerCustomDestination(catalog);
  return catalog;
}
