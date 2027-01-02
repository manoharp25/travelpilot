import { useMemo, useState } from 'react';
import { Check, Plus, Sparkles, X } from 'lucide-react';
import type { ActivityCategory, PlaceCandidate, TripState } from '../types';
import { CURRENCY_RATES_FROM_USD, CURRENCY_SYMBOLS, formatMoney } from '../agent/geo';
import { evaluateSlotFit } from '../agent/disruptionEngine';

interface Props {
  trip: TripState;
  activeDayNumber: number;
  onAdd: (place: PlaceCandidate, dayNumber: number) => void;
  onClose: () => void;
}

export function AddActivityModal({ trip, activeDayNumber, onAdd, onClose }: Props) {
  const cur = trip.constraints.displayCurrency;
  const rate = CURRENCY_RATES_FROM_USD[cur];

  const [name, setName] = useState('');
  const [neighborhood, setNeighborhood] = useState('Central');
  const [category, setCategory] = useState<ActivityCategory>('experience');
  const [durationMin, setDurationMin] = useState(75);
  const [costDisplay, setCostDisplay] = useState(Math.round(12 * rate));
  const [indoor, setIndoor] = useState(true);
  const [openHour, setOpenHour] = useState('09:00');
  const [closeHour, setCloseHour] = useState('20:00');
  const [selectedDay, setSelectedDay] = useState(activeDayNumber);

  const usedIds = useMemo(
    () => new Set(trip.days.flatMap((d) => d.activities.map((a) => a.place.id))),
    [trip]
  );
  const unusedSuggestions = useMemo(
    () => trip.destination.places.filter((p) => !usedIds.has(p.id)).slice(0, 6),
    [trip, usedIds]
  );

  const candidate: PlaceCandidate = useMemo(
    () => ({
      id: `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'stop'}-${trip.version}`,
      name: name.trim() || 'Custom Stop',
      neighborhood: neighborhood.trim() || 'Central',
      category,
      description: `User-added ${indoor ? 'indoor' : 'outdoor'} ${category} stop in ${trip.destination.name}.`,
      // Slight realistic offset around destination center
      coords: {
        lat: trip.destination.center.lat + (indoor ? 0.004 : -0.005),
        lng: trip.destination.center.lng + (indoor ? 0.003 : 0.006),
      },
      openHour,
      closeHour,
      closedDays: [],
      durationMin: Number(durationMin) || 75,
      costUSD: Math.max(0, Number(costDisplay) / Math.max(0.01, rate)),
      indoor,
      weatherSensitive: !indoor,
      priority: 2,
      tags: ['heritage'],
      bestTime: 'afternoon',
      bookingRequired: false,
      tips: 'Added manually via live slot-fit checker.',
    }),
    [name, neighborhood, category, durationMin, costDisplay, rate, indoor, openHour, closeHour, trip]
  );

  const fitResults = useMemo(() => evaluateSlotFit(trip, candidate), [trip, candidate]);
  const recommendedDay = fitResults.find((f) => f.recommended)?.dayNumber ?? activeDayNumber;

  const pickSuggestion = (p: PlaceCandidate) => {
    setName(p.name);
    setNeighborhood(p.neighborhood);
    setCategory(p.category);
    setDurationMin(p.durationMin);
    setCostDisplay(Math.round(p.costUSD * rate));
    setIndoor(p.indoor);
    setOpenHour(p.openHour);
    setCloseHour(p.closeHour);
    onAdd(p, recommendedDay);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Add Custom Activity">
      <div className="modal-panel" style={{ maxWidth: 690, maxHeight: '94vh' }}>
        <div className="modal-head" style={{ padding: '14px 20px' }}>
          <div>
            <h2>Add Activity &amp; Live Slot-Fit Check</h2>
            <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
              Check detour distance, schedule load, and budget impact across every day before inserting.
            </p>
          </div>
          <button className="btn btn-subtle btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: '14px 20px', gap: 12 }}>
          {unusedSuggestions.length > 0 && (
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)', marginBottom: 7 }}>
                Quick-Add Unused {trip.destination.name} Venues
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {unusedSuggestions.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="chip-prompt"
                    onClick={() => pickSuggestion(p)}
                  >
                    <Plus size={11} style={{ display: 'inline', marginRight: 3 }} />
                    {p.name} ({p.indoor ? 'Indoor' : 'Outdoor'})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label htmlFor="custom-act-name">Activity Name</label>
              <input
                id="custom-act-name"
                placeholder="e.g., Sunset Rooftop Cafe"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="custom-act-area">Neighborhood</label>
              <input
                id="custom-act-area"
                placeholder="e.g., Old Town"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="custom-act-cat">Category</label>
              <select
                id="custom-act-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as ActivityCategory)}
              >
                <option value="experience">Experience</option>
                <option value="sightseeing">Sightseeing</option>
                <option value="museum">Museum</option>
                <option value="dining">Dining</option>
                <option value="market">Market</option>
                <option value="nature">Nature</option>
                <option value="culture">Culture</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="custom-act-indoor">Weather Exposure</label>
              <select
                id="custom-act-indoor"
                value={indoor ? 'indoor' : 'outdoor'}
                onChange={(e) => setIndoor(e.target.value === 'indoor')}
              >
                <option value="indoor">Indoor (Rain-safe)</option>
                <option value="outdoor">Outdoor (Weather-sensitive)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="custom-act-dur">Duration (min)</label>
              <input
                id="custom-act-dur"
                type="number"
                min={30}
                max={240}
                step={15}
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value) || 60)}
              />
            </div>
            <div className="field">
              <label htmlFor="custom-act-cost">Cost per person ({CURRENCY_SYMBOLS[cur]})</label>
              <input
                id="custom-act-cost"
                type="number"
                min={0}
                value={costDisplay}
                onChange={(e) => setCostDisplay(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <div className="field">
              <label htmlFor="custom-act-open">Opens</label>
              <input id="custom-act-open" type="time" value={openHour} onChange={(e) => setOpenHour(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="custom-act-close">Closes</label>
              <input id="custom-act-close" type="time" value={closeHour} onChange={(e) => setCloseHour(e.target.value)} />
            </div>
          </div>

          {/* Live Slot-Fit Matrix */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
              <Sparkles size={13} color="#0f4c81" />
              Live Slot-Fit Analysis Across Your Days
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, fitResults.length)}, 1fr)`, gap: 8 }}>
              {fitResults.map((f) => (
                <button
                  type="button"
                  key={f.dayNumber}
                  onClick={() => setSelectedDay(f.dayNumber)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 11px',
                    borderRadius: 'var(--radius-sm)',
                    border:
                      selectedDay === f.dayNumber
                        ? '1.5px solid var(--accent-cobalt)'
                        : '1px solid var(--border-hairline)',
                    background:
                      selectedDay === f.dayNumber ? 'var(--accent-cobalt-soft)' : 'var(--bg-canvas)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: 12 }}>
                    <span>Day {f.dayNumber}</span>
                    {f.recommended && (
                      <span style={{ fontSize: 10, color: '#0c7457', fontWeight: 800 }}>BEST</span>
                    )}
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, marginTop: 3, color: 'var(--ink-secondary)' }}>
                    {f.detourKm > 0 ? `+${f.detourKm}` : f.detourKm} km detour
                  </div>
                  <div style={{ fontSize: 11, color: f.fitsComfortably ? '#0c7457' : '#a85b08', fontWeight: 600, marginTop: 2 }}>
                    {f.stopCountAfter} stops · +{formatMoney(f.costDeltaUSD, cur)}
                  </div>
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
            id="confirm-add-activity"
            className="btn btn-primary"
            disabled={!name.trim()}
            onClick={() => onAdd(candidate, selectedDay)}
          >
            <Check size={14} />
            Insert into Day {selectedDay} &amp; Optimize
          </button>
        </div>
      </div>
    </div>
  );
}
