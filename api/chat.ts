// Vercel Serverless Function: Copilot Proxy using server-side GEMINI_API_KEY
// Allows every live site visitor to chat with Gemini 2.5 Flash without pasting a key.

export default async function handler(
  req: { method?: string; body?: { question?: string; context?: string } },
  res: { status: (code: number) => { json: (body: unknown) => void } }
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ text: null, source: 'no-server-key' });
  }

  const { question, context } = req.body ?? {};
  if (!question) {
    return res.status(400).json({ error: 'Missing question' });
  }

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: {
            parts: [
              {
                text: `You are TravelPilot, a concise, practical agentic travel copilot. Answer strictly from the live itinerary context below using crisp bullet points under 120 words.\n\nLIVE TRIP STATE:\n${context ?? ''}`,
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: String(question) }] }],
          generationConfig: { temperature: 0.35, maxOutputTokens: 500 },
        }),
      }
    );
    if (!r.ok) return res.status(200).json({ text: null, source: 'gemini-error' });
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    return res.status(200).json({ text, source: text ? 'gemini-server' : 'empty' });
  } catch {
    return res.status(200).json({ text: null, source: 'error' });
  }
}
