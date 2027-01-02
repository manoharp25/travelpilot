# TravelPilot — Intelligent Trip Planning & Disruption Management Agent

> Most travel apps handle individual bookings well—**TravelPilot continuously reasons across your entire itinerary when delays, weather, closures, or budget cuts strike.**

Built for the **Agentic AI Hackathon conducted by Product Space** on a **100% free, open stack** (works immediately with **Zero API keys** and scales cleanly on Vercel Free Tier with optional server-side `GEMINI_API_KEY`).

## What's Live (Day 1 + Day 2)
- **Plan ANY City on Earth (Live Internet Data)**: Search any destination worldwide (`Paris`, `Tokyo`, `Udaipur`, `Goa`, `Rome`, `Bali`, etc.) — powered live by **Open-Meteo Geocoding / Nominatim**, **Wikipedia GeoSearch** (real landmarks, GPS, descriptions, Wikimedia hero photos), **Open-Meteo Forecast API**, **Frankfurter Live FX** (`USD`/`INR`/`EUR`/`JPY`), and **OSRM Road Geometry**.
- **Curated Showcase Destinations**: Kyoto, Jaipur & Lisbon with bundled editorial hero photography.
- **Live Disruption Lab + 3-Branch Recovery Comparison**: Trigger chaos (*Delay Flight +3h*, *Heavy Rainstorm*, *Venue Closed*, *Budget Cut -20%*, *Transit Strike*) and compare **Balanced Recovery**, **Budget-First**, and **All-Indoor Comfort** branches side-by-side before hitting Apply (with full **Undo**).
- **Real Spatial Clustering, 2-opt TSP & Animated Route Replay**: Draws real curvy **OSRM road routes** vs dashed naive baselines on live Esri/OpenStreetMap street tiles, with a **Play Day** animated beacon synced to the timeline.
- **Manual Reordering, Cross-Day Moves & Custom Activity Slot-Fit**: Move stops up/down (`↑`/`↓`), shift stops across days, or open **Add Stop** to evaluate live detour km, stop load, and budget impact before inserting.
- **Grounded Tool-Calling Copilot + Transparent Agent Trace**: Zero-key tool router out of the box, automatically upgrading via `/api/chat` (Vercel serverless Gemini 2.5 Flash proxy) or an optional local Gemini key.

## Architecture (Zero-Database, ₹0 Free Tier)
- `src/agent/` — Multi-agent planning, live data fetching, OSRM routing, 2-opt optimizer, conflict auditor, 3-branch disruption solver, and copilot tool router.
- `api/` — Lightweight **Vercel Serverless Functions** (`/api/geocode`, `/api/plan`, `/api/chat`) so deployed visitors get reliable Nominatim geocoding and optional server-side Gemini AI **without entering their own API key**.

## Run Locally
```bash
git clone https://github.com/manoharp25/travelpilot.git
cd travelpilot
npm install
npm run dev
```

## Deploy Free on Vercel (Day 3)
1. Import `manoharp25/travelpilot` at https://vercel.com/new
2. *(Optional)* Add `GEMINI_API_KEY` in Environment Variables (free from https://aistudio.google.com) — unlocks live Gemini AI for every visitor automatically.
3. Click **Deploy** — zero database, zero credit card, zero cold-start sleep!
