import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  ArrowRightLeft,
  Car,
  Clock,
  CloudRain,
  CloudSun,
  Footprints,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sun,
  Train,
  Zap,
} from 'lucide-react';
import type { DayPlan, DisruptionEvent, ScheduleConflict, TripState } from '../types';
import { formatMoney, formatShortDate } from '../agent/geo';

const DAY_COLORS = ['#0f4c81', '#0c7457', '#b45309', '#8c2f39', '#3d5a80', '#2d6a4f'];

interface Props {
  trip: TripState;
  activeDayNumber: number;
  onSelectDay: (dayNum: number) => void;
  onSwapBackup: (slotId: string, backupPlaceId: string) => void;
  onTriggerDisruption: (event: DisruptionEvent) => void;
  onReoptimize: () => void;
}

function WeatherIcon({ condition }: { condition: DayPlan['weather']['condition'] }) {
  if (condition === 'rain' || condition === 'storm') return <CloudRain size={14} />;
  if (condition === 'sunny') return <Sun size={14} />;
  return <CloudSun size={14} />;
}

function TransitIcon({ mode }: { mode: 'walk' | 'transit' | 'cab' | 'none' }) {
  if (mode === 'walk') return <Footprints size={12} />;
  if (mode === 'cab') return <Car size={12} />;
  return <Train size={12} />;
}

export function ItineraryMapView({
  trip,
  activeDayNumber,
  onSelectDay,
  onSwapBackup,
  onTriggerDisruption,
  onReoptimize,
}: Props) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [showAllDays, setShowAllDays] = useState(false);

  const cur = trip.constraints.displayCurrency;
  const activeDay =
    trip.days.find((d) => d.dayNumber === activeDayNumber) ?? trip.days[0];
  const dayConflicts = trip.conflicts.filter((c) => c.dayNumber === activeDay.dayNumber);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: [trip.destination.center.lat, trip.destination.center.lng],
      zoom: trip.destination.defaultZoom,
      zoomControl: true,
      scrollWheelZoom: false,
    });
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &mdash; OpenStreetMap contributors',
        maxZoom: 18,
      }
    ).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Redraw pins & route lines when day / trip changes
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    // Hotel marker
    const hotelIcon = L.divIcon({
      className: '',
      html: `<div class="tp-hotel-pin" title="Hotel">H</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    L.marker([trip.hotel.coords.lat, trip.hotel.coords.lng], { icon: hotelIcon })
      .bindPopup(
        `<strong>${trip.hotel.name}</strong><br/><span style="font-size:12px;color:#556">Base Hotel · ${trip.hotel.neighborhood}</span>`
      )
      .addTo(group);
    bounds.push([trip.hotel.coords.lat, trip.hotel.coords.lng]);

    const daysToDraw = showAllDays ? trip.days : [activeDay];

    for (const day of daysToDraw) {
      const color = DAY_COLORS[(day.dayNumber - 1) % DAY_COLORS.length];
      const activeSlots = day.activities.filter((a) => a.status !== 'cancelled');
      if (activeSlots.length === 0) continue;

      const optCoords: L.LatLngExpression[] = [
        [trip.hotel.coords.lat, trip.hotel.coords.lng],
        ...activeSlots.map((a) => [a.place.coords.lat, a.place.coords.lng] as L.LatLngExpression),
        [trip.hotel.coords.lat, trip.hotel.coords.lng],
      ];

      // Draw dashed "unoptimized naive zigzag" baseline for active single day
      if (!showAllDays && activeSlots.length >= 3) {
        const byDist = [...activeSlots].sort((a, b) => {
          const da =
            Math.hypot(a.place.coords.lat - trip.hotel.coords.lat, a.place.coords.lng - trip.hotel.coords.lng);
          const db =
            Math.hypot(b.place.coords.lat - trip.hotel.coords.lat, b.place.coords.lng - trip.hotel.coords.lng);
          return da - db;
        });
        const zigzag: L.LatLngExpression[] = [[trip.hotel.coords.lat, trip.hotel.coords.lng]];
        let lo = 0;
        let hi = byDist.length - 1;
        while (lo <= hi) {
          if (lo === hi) {
            zigzag.push([byDist[lo].place.coords.lat, byDist[lo].place.coords.lng]);
            break;
          }
          zigzag.push([byDist[hi].place.coords.lat, byDist[hi].place.coords.lng]);
          zigzag.push([byDist[lo].place.coords.lat, byDist[lo].place.coords.lng]);
          lo++;
          hi--;
        }
        L.polyline(zigzag, {
          color: '#9ca3af',
          weight: 2,
          dashArray: '6,7',
          opacity: 0.65,
        }).addTo(group);
      }

      // Draw solid optimized route polyline
      L.polyline(optCoords, {
        color,
        weight: showAllDays ? 2.8 : 3.6,
        opacity: 0.9,
      }).addTo(group);

      // Draw numbered pins
      activeSlots.forEach((slot, idx) => {
        const isConflict = trip.conflicts.some((c) => c.slotId === slot.slotId);
        const bg = isConflict ? '#b83227' : color;
        const icon = L.divIcon({
          className: '',
          html: `<div class="tp-pin" style="background:${bg}">${idx + 1}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        L.marker([slot.place.coords.lat, slot.place.coords.lng], { icon })
          .bindPopup(
            `<strong>D${day.dayNumber} · #${idx + 1} ${slot.place.name}</strong><br/>` +
              `<span style="font-size:12px;color:#4f5966">${slot.startTime}–${slot.endTime} · ${
                slot.place.indoor ? 'Indoor' : 'Outdoor'
              } · ${formatMoney(slot.estimatedTotalCostUSD, cur)}</span>`
          )
          .addTo(group);
        bounds.push([slot.place.coords.lat, slot.place.coords.lng]);
      });
    }

    if (bounds.length >= 2) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 14 });
    } else {
      map.setView([trip.destination.center.lat, trip.destination.center.lng], trip.destination.defaultZoom);
    }
  }, [trip, activeDay, showAllDays, cur]);

  const slotConflicts = (slotId: string): ScheduleConflict[] =>
    trip.conflicts.filter((c) => c.slotId === slotId);

  return (
    <div>
      {/* Day Selector Pills */}
      <div className="day-tabs" role="tablist" aria-label="Trip days">
        {trip.days.map((day) => {
          const isWet = day.weather.condition === 'rain' || day.weather.condition === 'storm';
          const cCount = trip.conflicts.filter((c) => c.dayNumber === day.dayNumber).length;
          return (
            <button
              key={day.dayNumber}
              id={`day-tab-${day.dayNumber}`}
              role="tab"
              aria-selected={day.dayNumber === activeDayNumber}
              className={`day-pill ${day.dayNumber === activeDayNumber ? 'active' : ''}`}
              onClick={() => onSelectDay(day.dayNumber)}
            >
              <div className="day-pill-top">
                <span style={{ color: DAY_COLORS[(day.dayNumber - 1) % DAY_COLORS.length] }}>
                  Day {day.dayNumber}
                </span>
                <span>{formatShortDate(day.date)}</span>
              </div>
              <div className="day-pill-title">{day.title}</div>
              <div className="day-pill-meta">
                <span>
                  {day.activities.length} stops · {day.dayDistanceKm} km
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {isWet && <CloudRain size={12} color="#b83227" />}
                  {cCount > 0 && (
                    <span className="count-badge alert" style={{ fontSize: 10 }}>
                      {cCount}!
                    </span>
                  )}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Split: Timeline + Interactive Map */}
      <div className="split-grid">
        {/* Left: Day Timeline */}
        <div className="surface-card">
          <div className="day-summary-bar">
            <div>
              <div className="day-summary-title">
                Day {activeDay.dayNumber} — {activeDay.title}
              </div>
              <div className="day-summary-sub">
                {activeDay.neighborhoodFocus} · {activeDay.dayDistanceKm} km route ({activeDay.dayTravelMin} min transit) ·{' '}
                <strong className="mono">{formatMoney(activeDay.dayCostUSD, cur)}</strong>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                className={`wx-badge ${
                  activeDay.weather.condition === 'storm'
                    ? 'storm'
                    : activeDay.weather.condition === 'rain'
                    ? 'wet'
                    : ''
                }`}
              >
                <WeatherIcon condition={activeDay.weather.condition} />
                {activeDay.weather.label} · {activeDay.weather.tempHighC}°C ({activeDay.weather.precipProb}%)
              </span>
            </div>
          </div>

          {dayConflicts.length > 0 && (
            <div style={{ padding: '12px 18px 0' }}>
              <div className="conflicts-banner">
                {dayConflicts.map((c) => (
                  <div key={c.id} className="conflict-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <AlertTriangle size={14} color="#b83227" />
                      <span>
                        <strong>{c.title}:</strong> {c.detail}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="timeline">
            {activeDay.activities.map((slot, idx) => {
              const sConflicts = slotConflicts(slot.slotId);
              const backup = slot.backupPlaceId
                ? trip.destination.places.find((p) => p.id === slot.backupPlaceId)
                : undefined;

              return (
                <div key={slot.slotId}>
                  {/* Inter-activity travel connector */}
                  <div className="travel-connector">
                    <span className="travel-chip">
                      <TransitIcon mode={slot.travelModeFromPrev} />
                      {idx === 0 ? 'From hotel: ' : ''}
                      {slot.travelModeFromPrev} · {slot.travelFromPrevMin} min ({slot.travelFromPrevKm} km)
                      {slot.travelCostUSD > 0 ? ` · ${formatMoney(slot.travelCostUSD, cur)}` : ' · Free'}
                    </span>
                  </div>

                  {/* Activity Card */}
                  <div
                    className={`slot-row ${sConflicts.length > 0 ? 'has-conflict' : ''} ${
                      slot.status === 'swapped' ? 'swapped' : ''
                    }`}
                  >
                    <div
                      className="slot-index"
                      style={{
                        background: sConflicts.length
                          ? '#b83227'
                          : DAY_COLORS[(activeDay.dayNumber - 1) % DAY_COLORS.length],
                      }}
                    >
                      {idx + 1}
                    </div>
                    <div className="slot-time">
                      {slot.startTime}
                      <span>{slot.endTime}</span>
                    </div>
                    <div className="slot-body">
                      <div className="slot-head">
                        <div>
                          <div className="slot-name">{slot.place.name}</div>
                        </div>
                        <div className="slot-cost">
                          {slot.place.costUSD === 0
                            ? 'Free'
                            : formatMoney(slot.place.costUSD * trip.constraints.travelers, cur)}
                        </div>
                      </div>
                      <div className="slot-desc">{slot.place.description}</div>

                      <div className="slot-tags">
                        <span className={`tag ${slot.place.indoor ? 'indoor' : 'outdoor'}`}>
                          {slot.place.indoor ? 'Indoor · Rain-safe' : 'Outdoor'}
                        </span>
                        <span className="tag">
                          <MapPin size={10} style={{ display: 'inline', marginRight: 3 }} />
                          {slot.place.neighborhood}
                        </span>
                        <span className="tag mono">
                          <Clock size={10} style={{ display: 'inline', marginRight: 3 }} />
                          {slot.place.openHour}–{slot.place.closeHour}
                        </span>
                        {slot.locked && (
                          <span className="tag booked">
                            <Lock size={10} style={{ display: 'inline', marginRight: 3 }} />
                            Timed Booking
                          </span>
                        )}
                        {slot.status === 'swapped' && (
                          <span className="tag swapped">
                            <ShieldCheck size={10} style={{ display: 'inline', marginRight: 3 }} />
                            Auto-Adapted
                          </span>
                        )}
                        {sConflicts.map((sc) => (
                          <span key={sc.id} className="tag conflict">
                            {sc.title}
                          </span>
                        ))}
                      </div>

                      {slot.notes && (
                        <div style={{ fontSize: 11.5, color: '#0c7457', fontWeight: 500 }}>
                          ↳ {slot.notes}
                        </div>
                      )}

                      <div className="slot-actions">
                        <div className="backup-hint">
                          {backup ? (
                            <>
                              <ShieldCheck size={12} color="#0c7457" />
                              Plan B: <strong>{backup.name}</strong> ({backup.indoor ? 'Indoor' : 'Outdoor'})
                            </>
                          ) : (
                            <span>No swap needed</span>
                          )}
                        </div>
                        <div className="slot-btns">
                          {backup && (
                            <button
                              id={`swap-${slot.slotId}`}
                              className="btn btn-subtle btn-sm"
                              onClick={() => onSwapBackup(slot.slotId, backup.id)}
                              title={`Swap with ${backup.name}`}
                            >
                              <ArrowRightLeft size={12} />
                              Swap Backup
                            </button>
                          )}
                          <button
                            className="btn btn-danger-soft btn-sm"
                            onClick={() =>
                              onTriggerDisruption({
                                kind: 'cancel_slot',
                                dayNumber: activeDay.dayNumber,
                                slotId: slot.slotId,
                                label: `Cancel ${slot.place.name}`,
                                description: `Simulate cancelling or closing ${slot.place.name} and watch the agent resolve downstream gaps.`,
                              })
                            }
                          >
                            <Zap size={12} />
                            What-If Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Sticky Live Route Map + Optimization Telemetry */}
        <div className="map-sticky">
          <div className="map-card">
            <div className="map-header">
              <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <MapPin size={14} color="#0f4c81" />
                {showAllDays ? `Full ${trip.days.length}-Day Route Map` : `Day ${activeDay.dayNumber} Live Route`}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="btn btn-subtle btn-sm"
                  onClick={() => setShowAllDays((v) => !v)}
                >
                  {showAllDays ? 'Single Day' : 'All Days'}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={onReoptimize}>
                  <RefreshCw size={12} />
                  Re-optimize
                </button>
              </div>
            </div>
            <div ref={mapElRef} className="map-container" />
            <div className="map-legend">
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <span className="legend-item">
                  <span className="legend-line-solid" />
                  2-opt Optimized
                </span>
                {!showAllDays && (
                  <span className="legend-item">
                    <span className="legend-line-dash" />
                    Naive Order ({activeDay.unoptimizedDistanceKm} km)
                  </span>
                )}
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: '#14181f', borderRadius: 2 }} />
                  Hotel
                </span>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: '#b83227' }} />
                  Conflict
                </span>
              </div>
            </div>
          </div>

          <div className="surface-card telemetry-card">
            <div>
              <div className="tele-stat-label">Route Saved</div>
              <div className="tele-stat-val positive">↓ {trip.telemetry.savedDistanceKm} km</div>
            </div>
            <div>
              <div className="tele-stat-label">Time Saved</div>
              <div className="tele-stat-val positive">↓ {trip.telemetry.savedTravelMin} min</div>
            </div>
            <div>
              <div className="tele-stat-label">Backup Ready</div>
              <div className="tele-stat-val">{trip.telemetry.indoorBackupCoveragePct}%</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
