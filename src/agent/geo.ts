import type { CurrencyCode, LatLng } from '../types';

const EARTH_RADIUS_KM = 6371;

export const CURRENCY_RATES_FROM_USD: Record<CurrencyCode, number> = {
  USD: 1,
  INR: 93.5,
  EUR: 0.94,
  JPY: 162,
};

export function setLiveFxRates(rates: Partial<Record<CurrencyCode, number>>): void {
  if (rates.INR && rates.INR > 10) CURRENCY_RATES_FROM_USD.INR = rates.INR;
  if (rates.EUR && rates.EUR > 0.2) CURRENCY_RATES_FROM_USD.EUR = rates.EUR;
  if (rates.JPY && rates.JPY > 20) CURRENCY_RATES_FROM_USD.JPY = rates.JPY;
}

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  USD: '$',
  INR: '₹',
  EUR: '€',
  JPY: '¥',
};

export function formatMoney(amountUSD: number, currency: CurrencyCode, compact = false): string {
  const rate = CURRENCY_RATES_FROM_USD[currency];
  const converted = Math.round(amountUSD * rate);
  const abs = Math.abs(converted);
  const sign = converted < 0 ? '-' : '';
  const sym = CURRENCY_SYMBOLS[currency];

  if (compact && currency === 'INR' && abs >= 1000) {
    return `${sign}${sym}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  }
  if (compact && currency === 'JPY' && abs >= 1000) {
    return `${sign}${sym}${Math.round(abs / 1000)}k`;
  }

  return `${sign}${sym}${abs.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US')}`;
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Realistic urban route distance multiplier (roads are rarely straight lines). */
export function estimatedRoadKm(a: LatLng, b: LatLng): number {
  return Number((haversineKm(a, b) * 1.28).toFixed(2));
}

export function estimateLeg(
  a: LatLng,
  b: LatLng,
  options?: { transitStrike?: boolean; transitBaseUSD?: number }
): { km: number; minutes: number; mode: 'walk' | 'transit' | 'cab'; costUSD: number } {
  const km = estimatedRoadKm(a, b);
  const base = options?.transitBaseUSD ?? 2.2;

  if (km <= 1.25) {
    const minutes = Math.max(5, Math.round(km * 13));
    return { km, minutes, mode: 'walk', costUSD: 0 };
  }

  if (options?.transitStrike) {
    // Transit down: forced cab/rideshare with traffic surcharge
    const minutes = Math.max(12, Math.round(km * 4.4 + 9));
    const costUSD = Number((base * 2.4 + km * 1.55).toFixed(2));
    return { km, minutes, mode: 'cab', costUSD };
  }

  if (km <= 4.8) {
    const minutes = Math.max(10, Math.round(km * 4.1 + 7));
    return { km, minutes, mode: 'transit', costUSD: Number(base.toFixed(2)) };
  }

  const minutes = Math.max(16, Math.round(km * 3.1 + 8));
  const costUSD = Number((base + km * 0.92).toFixed(2));
  return { km, minutes, mode: 'cab', costUSD };
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function formatMinutesToTime(totalMin: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(totalMin)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function roundUpToFive(minutes: number): number {
  return Math.ceil(minutes / 5) * 5;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function getDayOfWeek(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00`).getDay();
}

/** Optional live OSRM road-geometry fetch (free, zero API key). Falls back silently. */
export async function fetchOsrmPolyline(points: LatLng[]): Promise<LatLng[] | null> {
  if (points.length < 2) return null;
  try {
    const coords = points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const geom = data?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(geom) || geom.length === 0) return null;
    return geom.map(([lng, lat]: [number, number]) => ({ lat, lng }));
  } catch {
    return null;
  }
}
