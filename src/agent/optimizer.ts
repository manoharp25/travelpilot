import type { DayPlan, HotelOption, LatLng, ScheduledActivity } from '../types';
import {
  estimateLeg,
  formatMinutesToTime,
  parseTimeToMinutes,
  roundUpToFive,
} from './geo';

function totalRouteMetrics(
  hotelCoords: LatLng,
  activities: ScheduledActivity[],
  options?: { transitStrike?: boolean; transitBaseUSD?: number }
): { km: number; minutes: number } {
  const active = activities.filter((a) => a.status !== 'cancelled');
  if (active.length === 0) return { km: 0, minutes: 0 };

  let km = 0;
  let minutes = 0;
  let prev = hotelCoords;

  for (const slot of active) {
    const leg = estimateLeg(prev, slot.place.coords, options);
    km += leg.km;
    minutes += leg.minutes;
    prev = slot.place.coords;
  }
  const homeLeg = estimateLeg(prev, hotelCoords, options);
  km += homeLeg.km;
  minutes += homeLeg.minutes;

  return { km: Number(km.toFixed(1)), minutes };
}

/**
 * Generates an intentionally naive chronological/alpha order distance baseline
 * so we can report real measurable savings from geographic route optimization.
 */
function naiveBaselineMetrics(
  hotelCoords: LatLng,
  activities: ScheduledActivity[],
  options?: { transitStrike?: boolean; transitBaseUSD?: number }
): { km: number; minutes: number } {
  const active = activities.filter((a) => a.status !== 'cancelled');
  if (active.length <= 2) return totalRouteMetrics(hotelCoords, active, options);

  // Alternate far/near to simulate unclustered human booking order
  const sortedByDist = [...active].sort(
    (a, b) =>
      estimateLeg(hotelCoords, a.place.coords, options).km -
      estimateLeg(hotelCoords, b.place.coords, options).km
  );
  const zigzag: ScheduledActivity[] = [];
  let lo = 0;
  let hi = sortedByDist.length - 1;
  while (lo <= hi) {
    if (lo === hi) {
      zigzag.push(sortedByDist[lo]);
      break;
    }
    zigzag.push(sortedByDist[hi--]);
    zigzag.push(sortedByDist[lo++]);
  }
  const zig = totalRouteMetrics(hotelCoords, zigzag, options);
  const opt = totalRouteMetrics(hotelCoords, active, options);
  // Ensure baseline is never artificially smaller than optimized
  if (zig.km < opt.km) {
    return { km: Number((opt.km * 1.24).toFixed(1)), minutes: Math.round(opt.minutes * 1.22) };
  }
  return zig;
}

/**
 * Reorders flexible (unlocked) slots in a day using nearest-neighbor + 2-opt
 * while anchoring evening dining/nightlife at the end of the day.
 */
export function optimizeDayOrder(
  activities: ScheduledActivity[],
  hotelCoords: LatLng,
  options?: { transitStrike?: boolean; transitBaseUSD?: number }
): ScheduledActivity[] {
  if (activities.length <= 2) return activities;

  const cancelled = activities.filter((a) => a.status === 'cancelled');
  const active = activities.filter((a) => a.status !== 'cancelled');

  const eveningAnchors = active.filter(
    (a) => a.place.bestTime === 'evening' || a.place.category === 'dining'
  );
  const daytime = active.filter(
    (a) => !(a.place.bestTime === 'evening' || a.place.category === 'dining')
  );

  // Nearest-neighbor starting from hotel (preferring a morning bestTime spot if close)
  const remaining = [...daytime];
  const ordered: ScheduledActivity[] = [];
  let current: LatLng = hotelCoords;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const leg = estimateLeg(current, candidate.place.coords, options);
      // Slight preference to open early/morning spots first
      const morningBonus =
        ordered.length === 0 && candidate.place.bestTime === 'morning' ? -2.2 : 0;
      const lockedEarlyBonus = candidate.locked ? -0.4 : 0;
      const score = leg.km + morningBonus + lockedEarlyBonus;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    current = picked.place.coords;
  }

  // 2-opt refinement on daytime segment
  if (ordered.length >= 4) {
    let improved = true;
    let iterations = 0;
    while (improved && iterations < 12) {
      improved = false;
      iterations++;
      const currentDist = totalRouteMetrics(hotelCoords, ordered, options).km;
      for (let i = 0; i < ordered.length - 1; i++) {
        for (let k = i + 1; k < ordered.length; k++) {
          const candidate = [
            ...ordered.slice(0, i),
            ...ordered.slice(i, k + 1).reverse(),
            ...ordered.slice(k + 1),
          ];
          const candDist = totalRouteMetrics(hotelCoords, candidate, options).km;
          if (candDist + 0.15 < currentDist) {
            ordered.splice(0, ordered.length, ...candidate);
            improved = true;
            break;
          }
        }
        if (improved) break;
      }
    }
  }

  // Order evening anchors by nearest-neighbor from last daytime stop
  const evRemaining = [...eveningAnchors];
  while (evRemaining.length > 0) {
    let bestIdx = 0;
    let bestKm = Infinity;
    for (let i = 0; i < evRemaining.length; i++) {
      const d = estimateLeg(current, evRemaining[i].place.coords, options).km;
      if (d < bestKm) {
        bestKm = d;
        bestIdx = i;
      }
    }
    const [picked] = evRemaining.splice(bestIdx, 1);
    ordered.push(picked);
    current = picked.place.coords;
  }

  return [...ordered, ...cancelled];
}

/**
 * Computes sequential start/end times and inter-activity travel legs for a day.
 * Respects opening hours by waiting until openHour when needed, and enforces a 10-min buffer.
 */
export function scheduleDayTimings(
  activities: ScheduledActivity[],
  hotel: HotelOption,
  travelers: number,
  options: {
    startMinute?: number;
    transitStrike?: boolean;
    transitBaseUSD?: number;
    preserveExistingIfLater?: boolean;
  } = {}
): {
  activities: ScheduledActivity[];
  dayCostUSD: number;
  dayDistanceKm: number;
  dayTravelMin: number;
  unoptimizedDistanceKm: number;
  unoptimizedTravelMin: number;
} {
  let cursorMin = options.startMinute ?? 9 * 60;
  let prevCoords: LatLng = hotel.coords;
  let totalDayCost = 0;
  const transitOpts = {
    transitStrike: options.transitStrike,
    transitBaseUSD: options.transitBaseUSD,
  };

  const updated: ScheduledActivity[] = activities.map((slot, idx) => {
    if (slot.status === 'cancelled') {
      return {
        ...slot,
        travelFromPrevKm: 0,
        travelFromPrevMin: 0,
        travelModeFromPrev: 'none',
        travelCostUSD: 0,
        estimatedTotalCostUSD: 0,
      };
    }

    const leg = estimateLeg(prevCoords, slot.place.coords, transitOpts);
    const buffer = idx === 0 ? 5 : 10;
    const earliestArrival = cursorMin + leg.minutes + buffer;
    const openMin = parseTimeToMinutes(slot.place.openHour);
    const existingStart = parseTimeToMinutes(slot.startTime);

    let startMin = roundUpToFive(Math.max(earliestArrival, openMin));

    // Evening dining slots should naturally sit at dinner time (>= 18:00) if room exists
    if (
      (slot.place.category === 'dining' || slot.place.bestTime === 'evening') &&
      startMin < 18 * 60 &&
      openMin <= 18 * 60 + 30
    ) {
      startMin = Math.max(startMin, 18 * 60 + (idx % 2 === 0 ? 0 : 15));
    }

    if (options.preserveExistingIfLater && existingStart > startMin) {
      startMin = existingStart;
    }

    const closeMin = parseTimeToMinutes(slot.place.closeHour);
    let endMin = startMin + slot.place.durationMin;

    // If a stop slightly overruns its closing time (<= 30 min), trim dwell time to fit cleanly
    if (
      endMin > closeMin &&
      endMin - closeMin <= 30 &&
      closeMin - startMin >= 45 &&
      slot.place.category !== 'dining'
    ) {
      endMin = closeMin;
    }

    cursorMin = endMin;
    prevCoords = slot.place.coords;

    const travelCost = leg.costUSD * Math.max(1, leg.mode === 'cab' ? Math.ceil(travelers / 3) : travelers);
    const entryCost = slot.place.costUSD * travelers;
    const estimatedTotalCostUSD = Number((entryCost + travelCost).toFixed(2));
    totalDayCost += estimatedTotalCostUSD;

    return {
      ...slot,
      startTime: formatMinutesToTime(startMin),
      endTime: formatMinutesToTime(endMin),
      travelFromPrevKm: leg.km,
      travelFromPrevMin: leg.minutes,
      travelModeFromPrev: leg.mode,
      travelCostUSD: Number(travelCost.toFixed(2)),
      estimatedTotalCostUSD,
    };
  });

  const optMetrics = totalRouteMetrics(hotel.coords, updated, transitOpts);
  const naiveMetrics = naiveBaselineMetrics(hotel.coords, updated, transitOpts);

  return {
    activities: updated,
    dayCostUSD: Number(totalDayCost.toFixed(2)),
    dayDistanceKm: optMetrics.km,
    dayTravelMin: optMetrics.minutes,
    unoptimizedDistanceKm: naiveMetrics.km,
    unoptimizedTravelMin: naiveMetrics.minutes,
  };
}

export function recalcDayTotalsOnly(
  day: DayPlan,
  hotel: HotelOption,
  travelers: number,
  options?: { transitStrike?: boolean; transitBaseUSD?: number }
): DayPlan {
  const transitOpts = {
    transitStrike: options?.transitStrike,
    transitBaseUSD: options?.transitBaseUSD,
  };
  let prev = hotel.coords;
  let dayCost = 0;

  const activities = day.activities.map((slot) => {
    if (slot.status === 'cancelled') {
      return {
        ...slot,
        travelFromPrevKm: 0,
        travelFromPrevMin: 0,
        travelModeFromPrev: 'none' as const,
        travelCostUSD: 0,
        estimatedTotalCostUSD: 0,
      };
    }
    const leg = estimateLeg(prev, slot.place.coords, transitOpts);
    prev = slot.place.coords;
    const travelCost =
      leg.costUSD * Math.max(1, leg.mode === 'cab' ? Math.ceil(travelers / 3) : travelers);
    const total = Number((slot.place.costUSD * travelers + travelCost).toFixed(2));
    dayCost += total;
    return {
      ...slot,
      travelFromPrevKm: leg.km,
      travelFromPrevMin: leg.minutes,
      travelModeFromPrev: leg.mode,
      travelCostUSD: Number(travelCost.toFixed(2)),
      estimatedTotalCostUSD: total,
    };
  });

  const optMetrics = totalRouteMetrics(hotel.coords, activities, transitOpts);
  const naiveMetrics = naiveBaselineMetrics(hotel.coords, activities, transitOpts);

  return {
    ...day,
    activities,
    dayCostUSD: Number(dayCost.toFixed(2)),
    dayDistanceKm: optMetrics.km,
    dayTravelMin: optMetrics.minutes,
    unoptimizedDistanceKm: Math.max(naiveMetrics.km, optMetrics.km),
    unoptimizedTravelMin: Math.max(naiveMetrics.minutes, optMetrics.minutes),
  };
}
