# TravelPilot — 3-Day Hackathon Execution Plan & Free Stack

## 100% Free Tech Stack (₹0 / $0 — No Credit Card Required)

| Layer | Technology | Cost / Free Tier | Why It Wins |
|---|---|---|---|
| **Frontend & UI** | React 19 + Vite + TypeScript + Vanilla CSS | Free (Open Source) | Instant HMR, zero CSS bloat, custom editorial travel design |
| **Maps & Routing** | Leaflet + OpenStreetMap (CARTO Voyager) + OSRM public API | Free (No API Key) | Live numbered pins, route loops, solid optimized vs dashed naive baseline |
| **Weather Intel** | Open-Meteo Forecast API | Free (No API Key) | Live daily precipitation & weather codes for disruption alerts |
| **Agentic Reasoning** | Deterministic Multi-Agent Tool Engine + Optional Gemini 2.5 Flash | Free Tier (`aistudio.google.com`) | Works zero-key instantly; upgrades live with a free Gemini key |
| **Icons & Fonts** | Lucide Icons + Google Fonts (`Instrument Serif`, `Plus Jakarta Sans`, `Inter`, `JetBrains Mono`) | Free | Crisp editorial aesthetic tailored for video/carousel demos |
| **State & Storage** | Browser `localStorage` + JSON Export + HTML5 Canvas PNG Export | Free | Zero backend needed on Day 1; instant offline resilience |
| **Hosting (Day 3)** | Vercel Hobby Free Tier or Cloudflare Pages | Free | Instant HTTPS live link + custom OpenGraph preview card |

---

## 3-Day Work Split (Scored Against the Official Rubric)

### Day 1 — Foundation & Working Agentic Prototype *(Completed Today)*
**Goal:** Ship a complete, end-to-end interactive prototype that hits **every** required prompt bullet with zero API keys required.
- [x] Curated real-world datasets for **Kyoto**, **Jaipur**, and **Lisbon** (real GPS coordinates, opening/closing hours, closed weekdays, indoor/outdoor tags, costs, neighborhoods, transit hubs, hotels).
- [x] Core Agentic Engine (`src/agent/`):
  - `geo.ts`: Haversine + urban road multiplier + walk/transit/cab leg calculator + INR/USD/EUR/JPY formatting + optional OSRM helper.
  - `weather.ts`: Live Open-Meteo weather client with graceful seasonal fallback.
  - `optimizer.ts`: Angular-sector clustering + Nearest-Neighbor + **2-opt TSP route optimizer** with measurable Before/After distance & time savings.
  - `validator.ts`: Continuous conflict auditor (overlaps, tight transfers, closed weekdays, opening hours, weather exposure, budget overrun, delayed flights).
  - `planner.ts`: Full itinerary builder + pre-warmed Plan B pairing + unified Bookings ledger + transparent `AgentTrace`.
  - `disruptionEngine.ts`: **What-If Disruption Ripple Simulator** producing inspectable Git-style `TripDiff` previews (`flight_delay`, `rainstorm`, `venue_closed`, `budget_cut`, `transit_strike`, `cancel_slot`).
  - `chatAgent.ts`: Tool-calling Natural-Language Copilot (Zero-Key + optional Gemini 2.5 Flash Free Tier).
- [x] Editorial Command Center UI:
  - Hero summary strip with generated editorial photography & 4 live KPIs.
  - One-click **Live Disruption Lab** ("Break My Trip").
  - Split **Itinerary Timeline + Interactive Route Map**.
  - **Bookings & Transit**, **Budget & Backups**, and **Agent Trace** tabs.
  - **What-If Diff Preview Modal**, **Undo stack**, **Trip Constraint Editor**, **Shareable LinkedIn PNG Card**, and **Copilot Drawer**.

---

### Day 2 — Deeper AI Intelligence & Interactive Polish
**Goal:** Maximize **AI Integration (25%)**, **Prototype Quality & UX (20%)**, and **Innovation (15%)**.
1. **Any-City Live Planner (Gemini 2.5 Flash + Nominatim Free Geocoding):**
   - Let users type *any* city (e.g., "Goa", "Manali", "Tokyo", "Rome").
   - Geocode via free OpenStreetMap Nominatim/Photon API + structured JSON output from Gemini 2.5 Flash free tier + live Open-Meteo forecast.
2. **Drag-and-Drop / Reorder Timeline Slots:**
   - Manually drag/reorder stops inside a day → watch conflicts, travel times, and Leaflet map polylines update live.
3. **Multi-Branch Recovery Comparison:**
   - When a disruption hits, offer **3 selectable branches**: *Plan A (Preserve Must-Sees)*, *Plan B (Lowest Cost)*, *Plan C (All-Indoor Comfort)*.
4. **Custom "Add Activity" Live Slot-Fit Checker:**
   - Modal where users enter any custom attraction/duration/cost → agent highlights the *exact* optimal gap & travel detour before inserting.
5. **Animated Route Replay:**
   - Hit **Play Day** → watch a glowing marker travel chronologically along the route while the timeline highlights each stop (pure LinkedIn video gold!).

---

### Day 3 — LinkedIn Launch Weapon (25% Weight!) & Deployment
**Goal:** Lock in the **25% LinkedIn Content + Engagement** score + deploy live.
1. **Deploy Free to Vercel / Cloudflare Pages:**
   - Connect GitHub repo → instant HTTPS URL + test on mobile viewport.
2. **Add Before/After Disruption Rescue Card Export:**
   - Upgrade `ShareCardModal` to export a dual-panel "Disruption Rescued" image (e.g., *Flight Delayed 3h + Monsoon → 4 swaps, ↓ 3.4 km, ₹0 over budget*).
3. **Record a 60–75 Second Screen Demo Video (LinkedIn Format: 4:5 or 1:1):**
   - **0:00–0:04 (Hook):** "Most AI travel planners fail the second your flight gets delayed. Watch what happens when I hit *Rainstorm* AND *+3h Delay*..."
   - **0:04–0:20:** Click **Heavy Rainstorm** → show the **What-If Diff** (Before vs After) → click **Apply** → watch the route map & timeline adapt.
   - **0:20–0:40:** Open **Copilot** → ask *"Can I fit a museum today?"* → click **Insert** → open **Agent Trace**.
   - **0:40–0:55:** Switch to **Jaipur** & **Budget/Backups** tab → show ₹ INR + real km saved.
   - **0:55–1:10 (CTA):** Show free stack + ask readers a debate question in the comments!
4. **LinkedIn Post Structure (High Engagement):**
   - Strong contrarian hook ("Stop building AI travel chatbots that only print bullet lists.")
   - 3 short lines explaining the *real* problem (continuous whole-itinerary reasoning).
   - 4 bullet highlights (Live Disruption Lab, Git-style Trip Diffs, 2-opt TSP Map, ₹0 Open Stack).
   - Attach the **60s video** OR a **6-slide PDF carousel**.
   - **Comment-driving question:** *"What's the worst travel disruption that ruined your trip? Drop it below and I'll run it live through TravelPilot!"* (Every reply boosts LinkedIn algorithm reach!).
   - Put the live link in the **first comment** (keeps post reach higher on LinkedIn).
