// Vercel Serverless Function: Free OpenStreetMap Nominatim Geocoding Proxy
// Adds proper User-Agent header so requests work reliably for all visitors.

export default async function handler(
  req: { query?: { q?: string | string[] } },
  res: {
    status: (code: number) => { json: (body: unknown) => void };
    setHeader: (k: string, v: string) => void;
  }
) {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
  const rawQ = Array.isArray(req.query?.q) ? req.query?.q[0] : req.query?.q;
  const q = String(rawQ ?? '').trim();
  if (q.length < 2) {
    return res.status(200).json({ results: [] });
  }

  try {
    const url =
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}` +
      `&format=jsonv2&addressdetails=1&limit=6`;
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'TravelPilotHackathon/2.0 (https://github.com/manoharp25/travelpilot)',
        'Accept-Language': 'en',
      },
    });
    if (!r.ok) {
      return res.status(502).json({ error: 'Geocoder unavailable', results: [] });
    }
    const rows = (await r.json()) as Array<{
      place_id: number;
      name?: string;
      display_name: string;
      lat: string;
      lon: string;
      address?: { country?: string; country_code?: string; state?: string; city?: string; town?: string };
    }>;

    const results = rows.map((row) => ({
      id: `nom-${row.place_id}`,
      name: row.name || row.address?.city || row.address?.town || row.display_name.split(',')[0],
      country: row.address?.country || '',
      countryCode: (row.address?.country_code || 'US').toUpperCase(),
      region: row.address?.state || row.address?.country || '',
      lat: Number(row.lat),
      lng: Number(row.lon),
    }));

    return res.status(200).json({ results });
  } catch {
    return res.status(500).json({ error: 'Geocoding failed', results: [] });
  }
}
