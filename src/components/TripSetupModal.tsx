import { useState } from 'react';
import { X } from 'lucide-react';
import { DESTINATIONS, getDestinationById } from '../data/destinations';
import type { CurrencyCode, InterestTag, PaceLevel, TripConstraints } from '../types';
import { CURRENCY_RATES_FROM_USD, CURRENCY_SYMBOLS } from '../agent/geo';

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
  const dest = getDestinationById(draft.destinationId);
  const rate = CURRENCY_RATES_FROM_USD[draft.displayCurrency];
  const displayBudget = Math.round(draft.totalBudgetUSD * rate);

  const toggleInterest = (tag: InterestTag) => {
    setDraft((prev) => {
      const exists = prev.interests.includes(tag);
      const next = exists ? prev.interests.filter((t) => t !== tag) : [...prev.interests, tag];
      return { ...prev, interests: next.length ? next : [tag] };
    });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit Trip Constraints">
      <div className="modal-panel">
        <div className="modal-head">
          <div>
            <h2>Plan or Modify Trip Constraints</h2>
            <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
              TravelPilot will re-cluster neighborhoods, optimize 2-opt routes, pair backups, and re-audit conflicts.
            </p>
          </div>
          <button className="btn btn-subtle btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="setup-dest">Destination</label>
              <select
                id="setup-dest"
                value={draft.destinationId}
                onChange={(e) => {
                  const newDest = getDestinationById(e.target.value);
                  setDraft((prev) => ({
                    ...prev,
                    destinationId: newDest.id,
                    hotelId: newDest.hotels[0].id,
                    displayCurrency: newDest.defaultCurrency,
                  }));
                }}
              >
                {DESTINATIONS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}, {d.country}
                  </option>
                ))}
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
              <label htmlFor="setup-currency">Currency</label>
              <select
                id="setup-currency"
                value={draft.displayCurrency}
                onChange={(e) => setDraft({ ...draft, displayCurrency: e.target.value as CurrencyCode })}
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
                min={200}
                step={50}
                value={displayBudget}
                onChange={(e) => {
                  const val = Number(e.target.value) || 500;
                  setDraft({ ...draft, totalBudgetUSD: Math.max(150, val / rate) });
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
            onClick={() => onSave(draft)}
          >
            Rebuild Optimized Itinerary
          </button>
        </div>
      </div>
    </div>
  );
}
