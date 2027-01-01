import { ArrowRightLeft, ShieldCheck } from 'lucide-react';
import type { TripState } from '../types';
import { formatMoney } from '../agent/geo';

interface Props {
  trip: TripState;
  onSwapBackup: (slotId: string, backupPlaceId: string) => void;
}

export function BudgetBackupsView({ trip, onSwapBackup }: Props) {
  const cur = trip.constraints.displayCurrency;
  const total = trip.totalEstimatedCostUSD;
  const cap = trip.constraints.totalBudgetUSD;
  const pct = Math.min(100, Math.round((total / Math.max(1, cap)) * 100));
  const over = total > cap;

  const categories = [
    { label: 'Accommodation', val: trip.accommodationCostUSD, cls: '' },
    { label: 'Transport & Transfers', val: trip.transportCostUSD, cls: 'amber' },
    { label: 'Dining & Markets', val: trip.diningCostUSD, cls: 'emerald' },
    { label: 'Activities & Tickets', val: trip.activitiesCostUSD, cls: '' },
  ];

  const maxDayCost = Math.max(1, ...trip.days.map((d) => d.dayCostUSD));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="section-grid-2">
        <div className="surface-card card-pad">
          <div className="card-title">Total Budget Health</div>
          <div className="card-subtitle">
            {over
              ? `Currently ${formatMoney(total - cap, cur)} over target cap of ${formatMoney(cap, cur)}`
              : `${formatMoney(cap - total, cur)} remaining headroom inside ${formatMoney(cap, cur)} cap`}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 28, fontWeight: 800 }}>
              {formatMoney(total, cur)}
            </div>
            <div className="mono" style={{ fontSize: 13, color: over ? '#b83227' : '#0c7457', fontWeight: 700 }}>
              {pct}% of cap
            </div>
          </div>
          <div className="bar-track" style={{ height: 11, marginBottom: 20 }}>
            <div
              className={`bar-fill ${over ? 'vermilion' : 'emerald'}`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>

          {categories.map((c) => {
            const cPct = Math.round((c.val / Math.max(1, total)) * 100);
            return (
              <div className="bar-row" key={c.label}>
                <div className="bar-row-head">
                  <span>{c.label}</span>
                  <span className="mono">
                    {formatMoney(c.val, cur)} ({cPct}%)
                  </span>
                </div>
                <div className="bar-track">
                  <div className={`bar-fill ${c.cls}`} style={{ width: `${cPct}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <div className="surface-card card-pad">
          <div className="card-title">Daily Spend &amp; Transit Pace</div>
          <div className="card-subtitle">
            Activity tickets + local transit per day (excludes shared hotel nights).
          </div>
          {trip.days.map((d) => {
            const w = Math.max(8, Math.round((d.dayCostUSD / maxDayCost) * 100));
            return (
              <div className="bar-row" key={d.dayNumber} style={{ marginBottom: 16 }}>
                <div className="bar-row-head">
                  <span>
                    Day {d.dayNumber} · {d.neighborhoodFocus}
                  </span>
                  <span className="mono">
                    {formatMoney(d.dayCostUSD, cur)} · {d.dayDistanceKm} km
                  </span>
                </div>
                <div className="bar-track" style={{ height: 10 }}>
                  <div className="bar-fill" style={{ width: `${w}%` }} />
                </div>
              </div>
            );
          })}
          <div
            style={{
              marginTop: 18,
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-emerald-soft)',
              color: 'var(--accent-emerald)',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            Route optimization saved {trip.telemetry.savedDistanceKm} km and {trip.telemetry.savedTravelMin} minutes
            of urban transit across {trip.days.length} days.
          </div>
        </div>
      </div>

      {/* Plan B Backup Matrix */}
      <div className="surface-card card-pad">
        <div className="card-title">Pre-Warmed Plan B Backup Matrix</div>
        <div className="card-subtitle">
          Every major activity has a geo-nearby, opening-hours-compatible fallback ready for 1-click live swap.
        </div>
        <table className="data-table">
          <thead>
            <tr>
              <th>Day</th>
              <th>Primary Activity</th>
              <th>Exposure</th>
              <th>Paired Backup</th>
              <th>Cost Delta</th>
              <th style={{ textAlign: 'right' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {trip.days.flatMap((d) =>
              d.activities.map((a) => {
                const bk = a.backupPlaceId
                  ? trip.destination.places.find((p) => p.id === a.backupPlaceId)
                  : undefined;
                if (!bk) return null;
                const deltaUSD = (bk.costUSD - a.place.costUSD) * trip.constraints.travelers;
                return (
                  <tr key={a.slotId}>
                    <td className="mono">D{d.dayNumber}</td>
                    <td>
                      <strong>{a.place.name}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{a.startTime}–{a.endTime}</div>
                    </td>
                    <td>
                      <span className={`tag ${a.place.indoor ? 'indoor' : 'outdoor'}`}>
                        {a.place.indoor ? 'Indoor' : 'Outdoor'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                        <ShieldCheck size={14} color="#0c7457" />
                        {bk.name}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        {bk.neighborhood} · {bk.indoor ? 'Indoor' : 'Outdoor'} · {bk.openHour}–{bk.closeHour}
                      </div>
                    </td>
                    <td
                      className="mono"
                      style={{ color: deltaUSD <= 0 ? '#0c7457' : '#a85b08', fontWeight: 600 }}
                    >
                      {deltaUSD === 0
                        ? 'Same'
                        : `${deltaUSD > 0 ? '+' : ''}${formatMoney(deltaUSD, cur)}`}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="btn btn-subtle btn-sm"
                        onClick={() => onSwapBackup(a.slotId, bk.id)}
                      >
                        <ArrowRightLeft size={12} />
                        Swap Now
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
