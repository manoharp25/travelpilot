import { Building2, Clock, Plane, Ticket, Train, Zap } from 'lucide-react';
import type { BookingItem, DisruptionEvent, TripState } from '../types';
import { formatMoney } from '../agent/geo';

interface Props {
  trip: TripState;
  onTriggerDisruption: (event: DisruptionEvent) => void;
}

function TypeIcon({ type }: { type: BookingItem['type'] }) {
  if (type === 'flight_in' || type === 'flight_out') return <Plane size={14} />;
  if (type === 'hotel') return <Building2 size={14} />;
  if (type === 'transfer') return <Train size={14} />;
  return <Ticket size={14} />;
}

export function BookingsView({ trip, onTriggerDisruption }: Props) {
  const cur = trip.constraints.displayCurrency;

  return (
    <div className="surface-card card-pad">
      <div className="card-title">Unified Transportation, Stay &amp; Bookings Tracker</div>
      <div className="card-subtitle">
        Every rail/flight arrival, transfer, hotel stay, and timed entry tracked in one synchronized ledger.
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Reference</th>
            <th>Date &amp; Timing</th>
            <th>Location</th>
            <th>Cost</th>
            <th>Status</th>
            <th style={{ textAlign: 'right' }}>Simulate Change</th>
          </tr>
        </thead>
        <tbody>
          {trip.bookings.map((b) => (
            <tr key={b.id}>
              <td>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 7,
                      background: 'var(--bg-subtle)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <TypeIcon type={b.type} />
                  </span>
                  <div>
                    <div style={{ fontWeight: 700 }}>{b.title}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{b.provider}</div>
                  </div>
                </div>
              </td>
              <td className="mono" style={{ fontSize: 12 }}>
                {b.reference}
              </td>
              <td>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{b.date}</div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  <Clock size={10} style={{ display: 'inline', marginRight: 4 }} />
                  {b.startTime}–{b.endTime}
                </div>
              </td>
              <td style={{ color: 'var(--ink-secondary)' }}>{b.location}</td>
              <td className="mono" style={{ fontWeight: 600 }}>
                {b.costUSD === 0 ? 'Included' : formatMoney(b.costUSD, cur)}
              </td>
              <td>
                <span className={`status-pill ${b.status}`}>{b.status.replace('_', ' ')}</span>
              </td>
              <td style={{ textAlign: 'right' }}>
                {b.type === 'flight_in' && (
                  <button
                    className="btn btn-danger-soft btn-sm"
                    onClick={() =>
                      onTriggerDisruption({
                        kind: 'flight_delay',
                        delayHours: 3,
                        label: 'Flight Delayed +3h',
                        description: 'Shift inbound arrival by 3 hours and cascade Day 1 bookings and activities.',
                      })
                    }
                  >
                    <Zap size={12} />
                    Delay +3h
                  </button>
                )}
                {b.type === 'ticket' && b.relatedSlotId && (
                  <button
                    className="btn btn-danger-soft btn-sm"
                    onClick={() =>
                      onTriggerDisruption({
                        kind: 'cancel_slot',
                        slotId: b.relatedSlotId,
                        label: `Cancel ${b.title}`,
                        description: `Simulate cancelling ${b.title} and auto-matching a nearby open alternative.`,
                      })
                    }
                  >
                    <Zap size={12} />
                    Cancel
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
