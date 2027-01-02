import { useState } from 'react';
import { Globe, Loader2, Search, X } from 'lucide-react';
import { DESTINATIONS, getAllDestinations, getDestinationById } from '../data/destinations';
import type { CurrencyCode, InterestTag, PaceLevel, TripConstraints } from '../types';
import { CURRENCY_RATES_FROM_USD, CURRENCY_SYMBOLS } from '../agent/geo';
import {
  buildDynamicDestination,
  searchCitiesLive,
  type CitySearchResult,
} from '../agent/liveData';

interface Props {
  initial: TripConstraints;
  onSave: (next: TripConstraints) => void;
  onClose: () => void;
}

const ALL_INTERESTS: InterestTag[] = [
  'heritage',
  'food',
  'nature',
  'art',
  'markets',
  'nightlife',
  'wellness',
  'family',
  'views',
];

export function TripSetupModal({ initial, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<TripConstraints>({ ...initial });
  const [allDests, setAllDests] = useState(() => getAllDestinations());
  const [cityQuery, setCityQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CitySearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [buildingCity, setBuildingCity] = useState(false);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);

  const dest = getDestinationById(draft.destinationId);
  const rate = CURRENCY_RATES_FROM_USD[draft.displayCurrency];
  const [budgetText, setBudgetText] = useState<string>(() =>
    String(Math.round(initial.totalBudgetUSD * CURRENCY_RATES_FROM_USD[initial.displayCurrency]))
  );
  const budgetMin = draft.displayCurrency === 'INR' ? 500 : draft.displayCurrency === 'JPY' ? 1000 : 10;
  const budgetStep = draft.displayCurrency === 'INR' ? 500 : draft.displayCurrency === 'JPY' ? 1000 : 10;

  const toggleInterest = (tag: InterestTag) => {
    setDraft((prev) => {
      const exists = prev.interests.includes(tag);
      const next = exists ? prev.interests.filter((t) => t !== tag) : [...prev.interests, tag];
      return { ...prev, interests: next.length ? next : [tag] };
    });
  };

  const handleCitySearch = async () => {
    const q = cityQuery.trim();
    if (q.length < 2) return;
    setSearching(true);
    setSearchMsg(null);
    const results = await searchCitiesLive(q);
    setSearchResults(results);
    setSearching(false);
    if (results.length === 0) {
      setSearchMsg(`No cities matched "${q}". Try adding the country (e.g., "Goa India" or "Paris France").`);
    }
  };

  const handleSelectLiveCity = async (city: CitySearchResult) => {
    setBuildingCity(true);
    setSearchMsg(`Fetching real landmarks, coordinates, & photos for ${city.name}…`);
    const catalog = await buildDynamicDestination(city);
    setAllDests(getAllDestinations());
    setDraft((prev) => {
      const newRate = CURRENCY_RATES_FROM_USD[catalog.defaultCurrency];
      setBudgetText(String(Math.round(prev.totalBudgetUSD * newRate)));
      return {
        ...prev,
        destinationId: catalog.id,
        customDestinationName: catalog.name,
        hotelId: catalog.hotels[0].id,
        displayCurrency: catalog.defaultCurrency,
      };
    });
    setSearchResults([]);
    setCityQuery('');
    setBuildingCity(false);
    setSearchMsg(`Ready! Loaded ${catalog.places.length} real places for ${catalog.name}. Click "Rebuild" below.`);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Plan Any Destination or Edit Constraints">
      <div className="modal-panel">
        <div className="modal-head">
          <div>
            <h2>Plan Any City or Modify Constraints</h2>
            <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
              Pick a curated showcase or search <strong>any city on Earth</strong> — powered live by Wikipedia GeoSearch, Open-Meteo, Frankfurter FX &amp; OSRM.
            </p>
          </div>
          <button className="btn btn-subtle btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          {/* Dynamic Any-City Search */}
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-hairline)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
              <Globe size={14} color="#0f4c81" />
              Search Any Destination Worldwide (Live Internet Data)
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="any-city-input"
                className="copilot-input"
                placeholder="Type any city: Udaipur, Tokyo, Paris, Rome, Bali, Manali…"
                value={cityQuery}
                onChange={(e) => setCityQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCitySearch();
                  }
                }}
              />
              <button
                id="any-city-search-btn"
                type="button"
                className="btn btn-dark btn-sm"
                onClick={handleCitySearch}
                disabled={searching || buildingCity}
              >
                {searching || buildingCity ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
                Search
              </button>
            </div>
            {searchMsg && (
              <div style={{ fontSize: 12, color: buildingCity ? '#0f4c81' : '#0c7457', fontWeight: 600 }}>
                {searchMsg}
              </div>
            )}
            {searchResults.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {searchResults.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="chip-prompt"
                    disabled={buildingCity}
                    onClick={() => handleSelectLiveCity(c)}
                  >
                    {c.name}{c.region && c.region !== c.name ? `, ${c.region}` : ''} ({c.country})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="setup-dest">Active Destination</label>
              <select
                id="setup-dest"
                value={draft.destinationId}
                onChange={(e) => {
                  const newDest = getDestinationById(e.target.value);
                  const newRate = CURRENCY_RATES_FROM_USD[newDest.defaultCurrency];
                  setBudgetText(String(Math.round(draft.totalBudgetUSD * newRate)));
                  setDraft((prev) => ({
                    ...prev,
                    destinationId: newDest.id,
                    hotelId: newDest.hotels[0].id,
                    displayCurrency: newDest.defaultCurrency,
                  }));
                }}
              >
                <optgroup label="Curated Showcases">
                  {DESTINATIONS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}, {d.country}
                    </option>
                  ))}
                </optgroup>
                {allDests.filter((d) => !DESTINATIONS.some((b) => b.id === d.id)).length > 0 && (
                  <optgroup label="Live Searched Destinations">
                    {allDests
                      .filter((d) => !DESTINATIONS.some((b) => b.id === d.id))
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}, {d.country} (Live)
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="field">
              <label htmlFor="setup-hotel">Base Accommodation</label>
              <select
                id="setup-hotel"
                value={draft.hotelId}
                onChange={(e) => setDraft({ ...draft, hotelId: e.target.value })}
              >
                {dest.hotels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.tier} · {h.neighborhood})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="setup-date">Start Date</label>
              <input
                id="setup-date"
                type="date"
                value={draft.startDate}
                onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="setup-days">Duration (Days)</label>
              <select
                id="setup-days"
                value={draft.durationDays}
                onChange={(e) => setDraft({ ...draft, durationDays: Number(e.target.value) })}
              >
                {[2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} Days
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="setup-travelers">Travelers</label>
              <input
                id="setup-travelers"
                type="number"
                min={1}
                max={8}
                value={draft.travelers}
                onChange={(e) =>
                  setDraft({ ...draft, travelers: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="setup-pace">Schedule Pace</label>
              <select
                id="setup-pace"
                value={draft.pace}
                onChange={(e) => setDraft({ ...draft, pace: e.target.value as PaceLevel })}
              >
                <option value="relaxed">Relaxed (3 stops/day)</option>
                <option value="balanced">Balanced (4 stops/day)</option>
                <option value="packed">Packed (5 stops/day)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="setup-currency">Currency (Live FX)</label>
              <select
                id="setup-currency"
                value={draft.displayCurrency}
                onChange={(e) => {
                  const nextCur = e.target.value as CurrencyCode;
                  const nextRate = CURRENCY_RATES_FROM_USD[nextCur];
                  setBudgetText(String(Math.round(draft.totalBudgetUSD * nextRate)));
                  setDraft({ ...draft, displayCurrency: nextCur });
                }}
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="JPY">JPY (¥)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="setup-budget">
                Total Budget ({CURRENCY_SYMBOLS[draft.displayCurrency]})
              </label>
              <input
                id="setup-budget"
                type="number"
                min={budgetMin}
                step={budgetStep}
                placeholder={`e.g., ${draft.displayCurrency === 'INR' ? '5000' : '300'}`}
                value={budgetText}
                onChange={(e) => {
                  const raw = e.target.value;
                  setBudgetText(raw);
                  const num = Number(raw);
                  if (raw !== '' && !Number.isNaN(num) && num >= 0) {
                    setDraft({ ...draft, totalBudgetUSD: Math.max(1, num / rate) });
                  }
                }}
                onBlur={() => {
                  const num = Number(budgetText);
                  if (budgetText.trim() === '' || Number.isNaN(num) || num < budgetMin) {
                    const safe = Math.max(budgetMin, Number.isNaN(num) ? budgetMin : num);
                    setBudgetText(String(safe));
                    setDraft({ ...draft, totalBudgetUSD: Math.max(1, safe / rate) });
                  }
                }}
              />
            </div>

            <div className="field">
              <label htmlFor="setup-arrival">Arrival Time (Day 1)</label>
              <input
                id="setup-arrival"
                type="time"
                value={draft.arrivalTime}
                onChange={(e) => setDraft({ ...draft, arrivalTime: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="setup-diet">Dietary Preference</label>
              <select
                id="setup-diet"
                value={draft.dietaryPreference}
                onChange={(e) => setDraft({ ...draft, dietaryPreference: e.target.value })}
              >
                <option value="No restriction">No restriction</option>
                <option value="Vegetarian">Vegetarian</option>
                <option value="Vegan">Vegan</option>
                <option value="Halal">Halal</option>
                <option value="Gluten-free">Gluten-free</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label>Interests</label>
            <div className="interest-grid">
              {ALL_INTERESTS.map((tag) => (
                <button
                  type="button"
                  key={tag}
                  className={`interest-pill ${draft.interests.includes(tag) ? 'selected' : ''}`}
                  onClick={() => toggleInterest(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            id="rebuild-trip-btn"
            className="btn btn-primary"
            disabled={buildingCity}
            onClick={() => onSave(draft)}
          >
            Rebuild Optimized Itinerary
          </button>
        </div>
      </div>
    </div>
  );
}
