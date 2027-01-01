import { getDestinationById } from '../data/destinations';
import type {
  AgentTraceStep,
  BookingItem,
  DayPlan,
  DestinationCatalog,
  PlaceCandidate,
  ScheduledActivity,
  TripConstraints,
  TripState,
  WeatherDay,
} from '../types';
import {
  addDays,
  formatMinutesToTime,
  formatMoney,
  getDayOfWeek,
  haversineKm,
  parseTimeToMinutes,
} from './geo';
import { optimizeDayOrder, scheduleDayTimings } from './optimizer';
import { auditTripConflicts, computeTelemetry } from './validator';
import { buildSimulatedWeather } from './weather';

function makeTrace(
  agent: AgentTraceStep['agent'],
  title: string,
  detail: string,
  durationMs: number,
  status: AgentTraceStep['status'] = 'done'
): AgentTraceStep {
  return {
    id: `${agent}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    agent,
    status,
    durationMs,
    title,
    detail,
  };
}

export function findBestBackup(
  target: PlaceCandidate,
  allPlaces: PlaceCandidate[],
  usedIds: Set<string>,
  weekday?: number
): PlaceCandidate | undefined {
  const candidates = allPlaces.filter((p) => {
    if (p.id === target.id) return false;
    if (weekday !== undefined && p.closedDays.includes(weekday)) return false;
    return true;
  });

  // Strongly prefer indoor, unused, geographically nearby places
  const scored = candidates
    .map((p) => {
      const distKm = haversineKm(target.coords, p.coords);
      const indoorBonus = p.indoor ? 12 : -6;
      const unusedBonus = usedIds.has(p.id) ? -8 : 7;
      const catMatch =
        p.backupForCategories?.includes(target.category) || p.category === target.category ? 5 : 0;
      const costDiffBonus = p.costUSD <= target.costUSD + 12 ? 3 : -2;
      const score = indoorBonus + unusedBonus + catMatch + costDiffBonus - distKm * 1.4;
      return { p, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored[0]?.p;
}

function slotsPerDay(pace: TripConstraints['pace']): number {
  if (pace === 'relaxed') return 3;
  if (pace === 'packed') return 5;
  return 4;
}

function scorePlace(place: PlaceCandidate, constraints: TripConstraints): number {
  let score = (4 - place.priority) * 8;
  for (const tag of place.tags) {
    if (constraints.interests.includes(tag)) score += 6;
  }
  if (constraints.dietaryPreference === 'Vegetarian' && place.category === 'dining') {
    score += 1;
  }
  if (constraints.mobilityNote.toLowerCase().includes('step') && !place.indoor) {
    score -= 2;
  }
  // Keep paid spots sensible under tight budgets
  const dailyAllowance = constraints.totalBudgetUSD / Math.max(1, constraints.durationDays);
  if (place.costUSD * constraints.travelers > dailyAllowance * 0.45) {
    score -= 5;
  }
  return score;
}

/**
 * Spatial angular-sector clustering around the destination centroid so
 * consecutive activities on the same day live in the same geographic zone.
 */
function clusterPlacesByDay(
  places: PlaceCandidate[],
  numDays: number,
  perDay: number,
  center: { lat: number; lng: number }
): PlaceCandidate[][] {
  const totalNeeded = Math.min(places.length, numDays * perDay);
  const pool = places.slice(0, totalNeeded);

  const dining = pool.filter((p) => p.category === 'dining');
  const others = pool
    .filter((p) => p.category !== 'dining')
    .sort((a, b) => {
      const angA = Math.atan2(a.coords.lat - center.lat, a.coords.lng - center.lng);
      const angB = Math.atan2(b.coords.lat - center.lat, b.coords.lng - center.lng);
      return angA - angB;
    });

  const buckets: PlaceCandidate[][] = Array.from({ length: numDays }, () => []);
  const targetNonDining = Math.max(1, perDay - 1);

  others.forEach((p, idx) => {
    const dayIdx = Math.min(numDays - 1, Math.floor((idx * numDays) / Math.max(1, others.length)));
    if (buckets[dayIdx].length < targetNonDining) {
      buckets[dayIdx].push(p);
    } else {
      const openBucket = buckets.find((b) => b.length < perDay);
      if (openBucket) openBucket.push(p);
    }
  });

  // Distribute dining evenly across days
  dining.forEach((d, idx) => {
    const dayIdx = idx % numDays;
    buckets[dayIdx].push(d);
  });

  // Fill any short day from remaining non-dining items
  const assigned = new Set(buckets.flat().map((p) => p.id));
  for (const b of buckets) {
    for (const p of places) {
      if (b.length >= perDay) break;
      if (!assigned.has(p.id)) {
        b.push(p);
        assigned.add(p.id);
      }
    }
  }

  return buckets;
}

function deriveDayTitle(dayNum: number, activities: PlaceCandidate[]): string {
  const counts = new Map<string, number>();
  for (const a of activities) {
    counts.set(a.neighborhood, (counts.get(a.neighborhood) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'City Highlights';
  if (dayNum === 1) return `Arrival & ${top} Loop`;
  return `${top} & Surroundings`;
}

export function computeTripCosts(days: DayPlan[], bookings: BookingItem[]) {
  const accommodationCostUSD = bookings
    .filter((b) => b.type === 'hotel' && b.status !== 'cancelled')
    .reduce((sum, b) => sum + b.costUSD, 0);

  const flightAndTransferUSD = bookings
    .filter((b) => (b.type === 'flight_in' || b.type === 'flight_out' || b.type === 'transfer') && b.status !== 'cancelled')
    .reduce((sum, b) => sum + b.costUSD, 0);

  let localTransitUSD = 0;
  let activitiesCostUSD = 0;
  let diningCostUSD = 0;

  for (const d of days) {
    for (const a of d.activities) {
      if (a.status === 'cancelled') continue;
      localTransitUSD += a.travelCostUSD;
      const entry = a.estimatedTotalCostUSD - a.travelCostUSD;
      if (a.place.category === 'dining' || a.place.category === 'market') {
        diningCostUSD += entry;
      } else {
        activitiesCostUSD += entry;
      }
    }
  }

  const transportCostUSD = Number((flightAndTransferUSD + localTransitUSD).toFixed(2));
  const totalEstimatedCostUSD = Number(
    (accommodationCostUSD + transportCostUSD + activitiesCostUSD + diningCostUSD).toFixed(2)
  );

  return {
    accommodationCostUSD: Number(accommodationCostUSD.toFixed(2)),
    transportCostUSD,
    activitiesCostUSD: Number(activitiesCostUSD.toFixed(2)),
    diningCostUSD: Number(diningCostUSD.toFixed(2)),
    totalEstimatedCostUSD,
  };
}

export function buildTripPlan(
  constraints: TripConstraints,
  weatherOverride?: WeatherDay[]
): TripState {
  const t0 = performance.now();
  const destination: DestinationCatalog = getDestinationById(constraints.destinationId);
  const hotel = destination.hotels.find((h) => h.id === constraints.hotelId) ?? destination.hotels[0];
  const weatherDays =
    weatherOverride && weatherOverride.length === constraints.durationDays
      ? weatherOverride
      : buildSimulatedWeather(destination, constraints.startDate, constraints.durationDays);

  const trace: AgentTraceStep[] = [];
  const cur = constraints.displayCurrency;
  trace.push(
    makeTrace(
      'ConstraintParser',
      `Parsed ${constraints.durationDays}-day ${destination.name} brief`,
      `${constraints.travelers} traveler(s) · ${constraints.pace} pace · interests: ${constraints.interests.join(', ')} · target ${formatMoney(constraints.totalBudgetUSD, cur)}.`,
      18
    )
  );

  const weatherSource = weatherDays[0]?.source === 'open-meteo' ? 'live Open-Meteo API' : 'seasonal model';
  const wetDays = weatherDays.filter((w) => w.condition === 'rain' || w.condition === 'storm').length;
  trace.push(
    makeTrace(
      'WeatherSentinel',
      `Loaded ${constraints.durationDays}-day forecast (${weatherSource})`,
      wetDays > 0
        ? `Flagged ${wetDays} wet day(s) for automatic indoor backup pairing.`
        : `Clear/mild travel conditions detected across all days.`,
      42,
      wetDays > 0 ? 'warning' : 'done'
    )
  );

  // Rank places by interest, priority, and budget fit
  const rankedPlaces = [...destination.places].sort(
    (a, b) => scorePlace(b, constraints) - scorePlace(a, constraints)
  );
  const perDay = slotsPerDay(constraints.pace);
  const clustered = clusterPlacesByDay(rankedPlaces, constraints.durationDays, perDay, destination.center);

  // Fix closed-day conflicts upfront by swapping between days when possible
  for (let d = 0; d < clustered.length; d++) {
    const weekday = getDayOfWeek(addDays(constraints.startDate, d));
    for (let i = 0; i < clustered[d].length; i++) {
      const place = clustered[d][i];
      if (place.closedDays.includes(weekday)) {
        const swapDay = clustered.findIndex((_, otherIdx) => {
          if (otherIdx === d) return false;
          const otherWd = getDayOfWeek(addDays(constraints.startDate, otherIdx));
          return !place.closedDays.includes(otherWd);
        });
        if (swapDay >= 0 && clustered[swapDay].length > 0) {
          const replacement = clustered[swapDay].find(
            (cand) => !cand.closedDays.includes(weekday)
          );
          if (replacement) {
            const repIdx = clustered[swapDay].indexOf(replacement);
            clustered[d][i] = replacement;
            clustered[swapDay][repIdx] = place;
          }
        }
      }
    }
  }

  trace.push(
    makeTrace(
      'GeoClusterer',
      `Clustered ${clustered.flat().length} activities into ${constraints.durationDays} neighborhood zones`,
      `Used angular-sector partitioning around ${destination.name} centroid to eliminate cross-city backtracking.`,
      29
    )
  );

  const usedIds = new Set(clustered.flat().map((p) => p.id));

  const days: DayPlan[] = clustered.map((bucket, idx) => {
    const date = addDays(constraints.startDate, idx);
    const weekday = getDayOfWeek(date);
    const rawSlots: ScheduledActivity[] = bucket.map((p, sIdx) => {
      const backup = findBestBackup(p, destination.places, usedIds, weekday);
      return {
        slotId: `d${idx + 1}-s${sIdx + 1}-${p.id}`,
        place: p,
        startTime: '09:30',
        endTime: '11:00',
        locked: p.bookingRequired,
        status: p.bookingRequired ? 'booked' : 'planned',
        backupPlaceId: backup?.id,
        travelFromPrevMin: 0,
        travelFromPrevKm: 0,
        travelModeFromPrev: 'none',
        travelCostUSD: 0,
        estimatedTotalCostUSD: 0,
      };
    });

    const optimizedOrder = optimizeDayOrder(rawSlots, hotel.coords, {
      transitBaseUSD: destination.transitBaseUSD,
    });

    const startMin =
      idx === 0
        ? Math.max(9 * 60, parseTimeToMinutes(constraints.arrivalTime) + destination.hub.transferToCenterMin + 25)
        : 9 * 60;

    const scheduled = scheduleDayTimings(optimizedOrder, hotel, constraints.travelers, {
      startMinute: Math.min(startMin, 13 * 60),
      transitBaseUSD: destination.transitBaseUSD,
    });

    const neighborhoods = [...new Set(scheduled.activities.map((a) => a.place.neighborhood))].slice(0, 2);

    return {
      dayNumber: idx + 1,
      date,
      title: deriveDayTitle(idx + 1, scheduled.activities.map((a) => a.place)),
      neighborhoodFocus: neighborhoods.join(' · '),
      weather: weatherDays[idx],
      activities: scheduled.activities,
      dayCostUSD: scheduled.dayCostUSD,
      dayDistanceKm: scheduled.dayDistanceKm,
      dayTravelMin: scheduled.dayTravelMin,
      unoptimizedDistanceKm: scheduled.unoptimizedDistanceKm,
      unoptimizedTravelMin: scheduled.unoptimizedTravelMin,
    };
  });

  // Build unified bookings tracker (flight/rail arrival, transfer, hotel, ticketed activities, departure)
  const arrMin = parseTimeToMinutes(constraints.arrivalTime);
  const depMin = parseTimeToMinutes(constraints.departureTime);
  const endDate = addDays(constraints.startDate, constraints.durationDays - 1);
  const hotelNights = Math.max(1, constraints.durationDays - 1);

  const bookings: BookingItem[] = [
    {
      id: 'bk-flight-in',
      type: 'flight_in',
      title: `Arrival at ${destination.hub.name}`,
      provider: destination.hub.type === 'rail' ? 'JR West Express' : 'IndiGo / Partner Air',
      reference: `TP-${destination.hub.code}41`,
      date: constraints.startDate,
      startTime: constraints.arrivalTime,
      endTime: formatMinutesToTime(arrMin + destination.hub.transferToCenterMin),
      location: destination.hub.name,
      costUSD: 0,
      status: 'confirmed',
      notes: 'Base local trip budget excludes international long-haul airfare.',
    },
    {
      id: 'bk-transfer-in',
      type: 'transfer',
      title: `Hub → ${hotel.name}`,
      provider: 'Express Transit / Airport Cab',
      reference: `TR-${destination.hub.code}88`,
      date: constraints.startDate,
      startTime: formatMinutesToTime(arrMin + 15),
      endTime: formatMinutesToTime(arrMin + 15 + destination.hub.transferToCenterMin),
      location: hotel.neighborhood,
      costUSD: destination.hub.transferUSD * constraints.travelers,
      status: 'confirmed',
    },
    {
      id: 'bk-hotel',
      type: 'hotel',
      title: hotel.name,
      provider: 'TravelPilot Direct',
      reference: `HT-${destination.id.toUpperCase().slice(0, 3)}92`,
      date: `${constraints.startDate} → ${endDate}`,
      startTime: hotel.checkInTime,
      endTime: hotel.checkOutTime,
      location: hotel.neighborhood,
      costUSD: hotel.nightlyUSD * hotelNights,
      status: 'confirmed',
      notes: `${hotelNights} night(s) · ${hotel.tier} tier · ${hotel.rating}★`,
    },
    ...days.flatMap((d) =>
      d.activities
        .filter((a) => a.place.bookingRequired)
        .map((a) => ({
          id: `bk-${a.slotId}`,
          type: 'ticket' as const,
          title: a.place.name,
          provider: 'Timed Entry Pass',
          reference: `TK-${a.place.id.toUpperCase().slice(0, 4)}`,
          date: d.date,
          startTime: a.startTime,
          endTime: a.endTime,
          location: a.place.neighborhood,
          costUSD: a.place.costUSD * constraints.travelers,
          status: 'confirmed' as const,
          relatedSlotId: a.slotId,
        }))
    ),
    {
      id: 'bk-flight-out',
      type: 'flight_out',
      title: `Departure from ${destination.hub.name}`,
      provider: destination.hub.type === 'rail' ? 'JR West Express' : 'IndiGo / Partner Air',
      reference: `TP-${destination.hub.code}94`,
      date: endDate,
      startTime: formatMinutesToTime(Math.max(0, depMin - 90)),
      endTime: constraints.departureTime,
      location: destination.hub.name,
      costUSD: destination.hub.transferUSD * constraints.travelers,
      status: 'confirmed',
    },
  ];

  const costs = computeTripCosts(days, bookings);
  const conflicts = auditTripConflicts(days, bookings, constraints, costs.totalEstimatedCostUSD);
  const telemetry = computeTelemetry(days, conflicts);

  trace.push(
    makeTrace(
      'RouteOptimizer',
      `2-opt TSP saved ${telemetry.savedDistanceKm} km & ${telemetry.savedTravelMin} min`,
      `Optimized total loop distance from ${telemetry.unoptimizedDistanceKm} km down to ${telemetry.totalDistanceKm} km.`,
      36,
      'fixed'
    )
  );

  trace.push(
    makeTrace(
      'BackupMatcher',
      `Pre-warmed indoor Plan B backups (${telemetry.indoorBackupCoveragePct}% coverage)`,
      `Matched geo-nearby sheltered alternatives for every day's weather-sensitive stops.`,
      22
    )
  );

  trace.push(
    makeTrace(
      'HoursAuditor',
      conflicts.length === 0
        ? `0 scheduling conflicts detected`
        : `${conflicts.length} alert(s) flagged for review`,
      `Audited opening hours, closed weekdays, transfer buffers, weather exposure, and budget limits.`,
      19,
      conflicts.some((c) => c.severity === 'critical') ? 'warning' : 'done'
    )
  );

  trace.push(
    makeTrace(
      'BudgetReconciler',
      `Reconciled total estimate: ${formatMoney(costs.totalEstimatedCostUSD, cur)}`,
      `Stay ${formatMoney(costs.accommodationCostUSD, cur)} · Transport ${formatMoney(costs.transportCostUSD, cur)} · Activities ${formatMoney(costs.activitiesCostUSD, cur)} · Dining ${formatMoney(costs.diningCostUSD, cur)}.`,
      Math.max(12, Math.round(performance.now() - t0))
    )
  );

  return {
    id: `trip-${destination.id}-${Date.now()}`,
    constraints,
    destination,
    hotel,
    days,
    bookings,
    conflicts,
    telemetry,
    ...costs,
    trace,
    lastUpdated: new Date().toISOString(),
    disruptionsApplied: [],
    version: 1,
  };
}
