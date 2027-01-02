// Vercel Serverless Function: Dynamic Any-City AI Enrichment via Gemini 2.5 Flash Free Tier
// Keeps GEMINI_API_KEY private on the server so visitors don't need their own key.

export default async function handler(
  req: {
    method?: string;
    body?: { cityName?: string; country?: string; countryCode?: string; lat?: number; lng?: number };
  },
  res: { status: (code: number) => { json: (body: unknown) => void } }
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ source: 'no-server-key', places: [] });
  }

  const { cityName, country, lat, lng } = req.body ?? {};
  if (!cityName || typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'Missing cityName, lat, or lng' });
  }

  const prompt = `Generate a JSON object (no markdown fences) for travelers visiting ${cityName}, ${country ?? ''} (center lat ${lat}, lng ${lng}).
Include:
- tagline: short crisp 8-word editorial tagline
- typicalTempC: integer typical daytime temperature
- seasonalNote: 1 sentence weather tip
- places: array of 10 REAL iconic attractions, indoor rainy-day museums/markets, and authentic local dining spots around ${cityName}.
Each place MUST have:
{
  "id": "unique-slug",
  "name": "Real Place Name",
  "neighborhood": "Neighborhood",
  "category": "sightseeing|culture|dining|nature|market|museum|experience",
  "description": "Concise 1-sentence description",
  "coords": { "lat": number_near_${lat}, "lng": number_near_${lng} },
  "openHour": "HH:MM",
  "closeHour": "HH:MM",
  "closedDays": [],
  "durationMin": 60-120,
  "costUSD": realistic_per_person_integer_0_to_45,
  "indoor": boolean,
  "weatherSensitive": boolean,
  "priority": 1|2|3,
  "tags": ["heritage"|"food"|"nature"|"art"|"markets"|"nightlife"|"wellness"|"family"|"views"],
  "bestTime": "morning"|"afternoon"|"evening",
  "bookingRequired": boolean,
  "tips": "Short practical tip"
}
Ensure at least 4 places are indoor=true (for rain backups) and 2 are category="dining".`;

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.35,
            responseMimeType: 'application/json',
            maxOutputTokens: 2500,
          },
        }),
      }
    );
    if (!r.ok) {
      return res.status(200).json({ source: 'gemini-error', places: [] });
    }
    const data = await r.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : null;
    if (!parsed || !Array.isArray(parsed.places)) {
      return res.status(200).json({ source: 'parse-fallback', places: [] });
    }
    return res.status(200).json({ ...parsed, source: 'gemini-server' });
  } catch {
    return res.status(200).json({ source: 'fallback', places: [] });
  }
}
