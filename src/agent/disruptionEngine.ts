import type {
  AgentTraceStep,
  DiffChange,
  DisruptionEvent,
  PlaceCandidate,
  RecoveryBranch,
  ScheduledActivity,
  TripDiff,
  TripState,
} from '../types';
import { formatMinutesToTime, formatMoney, getDayOfWeek, parseTimeToMinutes } from './geo';
import { optimizeDayOrder, recalcDayTotalsOnly, scheduleDayTimings } from './optimizer';
import { computeTripCosts, findBestBackup } from './planner';
import { auditTripConflicts, computeTelemetry } from './validator';

function cloneTrip(trip: TripState): TripState {
  return JSON.parse(JSON.stringify(trip)) as TripState;
}

function traceStep(
  agent: AgentTraceStep['agent'],
  title: string,
  detail: string,
  durationMs: number,
  status: AgentTraceStep['status'] = 'done'
): AgentTraceStep {
  return {
    id: `${agent}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    agent,
    status,
    durationMs,
    title,
    detail,
  };
}

function syncTicketBookings(trip: TripState): void {
  for (const b of trip.bookings) {
    if (!b.relatedSlotId) continue;
    for (const d of trip.days) {
      const slot = d.activities.find((a) => a.slotId === b.relatedSlotId);
      if (slot) {
        b.startTime = slot.startTime;
        b.endTime = slot.endTime;
        b.title = slot.place.name;
        b.location = slot.place.neighborhood;
        b.costUSD = slot.place.costUSD * trip.constraints.travelers;
        b.status = slot.status === 'cancelled' ? 'cancelled' : slot.status === 'at_risk' ? 'at_risk' : 'confirmed';
      }
    }
  }
}

function finalizeTrip(trip: TripState, transitStrike = false): TripState {
  const usedIds = new Set(
    trip.days.flatMap((d) => d.activities.filter((a) => a.status !== 'cancelled').map((a) => a.place.id))
  );
  trip.days = trip.days.map((d) => {
    const weekday = getDayOfWeek(d.date);
    const refreshed = {
      ...d,
      activities: d.activities.map((a) => {
        if (!a.backupPlaceId || a.backupPlaceId === a.place.id) {
          const nextBk = findBestBackup(a.place, trip.destination.places, usedIds, weekday);
          return { ...a, backupPlaceId: nextBk?.id };
        }
        return a;
      }),
    };
    return recalcDayTotalsOnly(refreshed, trip.hotel, trip.constraints.travelers, {
      transitStrike,
      transitBaseUSD: trip.destination.transitBaseUSD,
    });
  });
  syncTicketBookings(trip);
  const costs = computeTripCosts(trip.days, trip.bookings);
  trip.accommodationCostUSD = costs.accommodationCostUSD;
  trip.transportCostUSD = costs.transportCostUSD;
  trip.activitiesCostUSD = costs.activitiesCostUSD;
  trip.diningCostUSD = costs.diningCostUSD;
  trip.totalEstimatedCostUSD = costs.totalEstimatedCostUSD;
  trip.conflicts = auditTripConflicts(
    trip.days,
    trip.bookings,
    trip.constraints,
    trip.totalEstimatedCostUSD
  );
  trip.telemetry = computeTelemetry(trip.days, trip.conflicts);
  trip.lastUpdated = new Date().toISOString();
  trip.version += 1;
  return trip;
}

/**
 * Simulates a disruption event and computes an inspectable Before vs After TripDiff.
 * Does NOT mutate the original trip until the user clicks "Apply Changes".
 */
export function simulateDisruption(currentTrip: TripState, event: DisruptionEvent): TripDiff {
  const beforeTrip = cloneTrip(currentTrip);
  const afterTrip = cloneTrip(currentTrip);
  const changes: DiffChange[] = [];
  const reasoningSteps: AgentTraceStep[] = [];
  const transitStrike = event.kind === 'transit_strike' || afterTrip.disruptionsApplied.includes('Transit Strike');

  reasoningSteps.push(
    traceStep(
      'DisruptionSolver',
      `Detected disruption: ${event.label}`,
      event.description,
      24,
      'warning'
    )
  );

  // Track which places are currently used across the trip so swaps stay unique
  const usedIds = new Set(
    afterTrip.days.flatMap((d) => d.activities.filter((a) => a.status !== 'cancelled').map((a) => a.place.id))
  );

  if (event.kind === 'flight_delay') {
    const delayHours = event.delayHours ?? 3;
    const day1 = afterTrip.days[0];
    const flightIn = afterTrip.bookings.find((b) => b.type === 'flight_in');
    const transferIn = afterTrip.bookings.find((b) => b.type === 'transfer');

    if (flightIn) {
      const oldTime = flightIn.startTime;
      const newArr = Math.min(20 * 60, parseTimeToMinutes(oldTime) + delayHours * 60);
      flightIn.startTime = formatMinutesToTime(newArr);
      flightIn.endTime = formatMinutesToTime(newArr + afterTrip.destination.hub.transferToCenterMin);
      flightIn.status = 'delayed';
      flightIn.notes = `Delayed +${delayHours}h — downstream Day 1 schedule automatically shifted.`;
      changes.push({
        id: 'chg-flight-in',
        kind: 'booking_updated',
        dayNumber: 1,
        title: flightIn.title,
        before: oldTime,
        after: flightIn.startTime,
        reason: `Inbound arrival delayed +${delayHours} hours`,
      });
      if (transferIn) {
        const oldTr = transferIn.startTime;
        transferIn.startTime = formatMinutesToTime(newArr + 15);
        transferIn.endTime = formatMinutesToTime(
          newArr + 15 + afterTrip.destination.hub.transferToCenterMin
        );
        transferIn.status = 'at_risk';
        changes.push({
          id: 'chg-tr-in',
          kind: 'booking_updated',
          dayNumber: 1,
          title: 'Airport / Rail Transfer',
          before: oldTr,
          after: transferIn.startTime,
          reason: 'Auto-synced transfer pickup to delayed arrival',
        });
      }

      // Compute new start window for Day 1
      const newDayStart = newArr + 15 + afterTrip.destination.hub.transferToCenterMin + 25;
      const oldActivities = cloneTrip(beforeTrip).days[0].activities;
      const scheduled = scheduleDayTimings(day1.activities, afterTrip.hotel, afterTrip.constraints.travelers, {
        startMinute: newDayStart,
        transitStrike,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      });

      // Drop non-dinner activities that would finish past their close time or past 21:30
      const kept: ScheduledActivity[] = [];
      for (let i = 0; i < scheduled.activities.length; i++) {
        const a = scheduled.activities[i];
        const prev = oldActivities[i];
        const closeMin = parseTimeToMinutes(a.place.closeHour);
        const endMin = parseTimeToMinutes(a.endTime);

        if (endMin > closeMin && a.place.priority > 1) {
          // Try swapping to a later-open indoor spot near hotel
          const lateBackup = afterTrip.destination.places.find(
            (p) =>
              !usedIds.has(p.id) &&
              p.indoor &&
              parseTimeToMinutes(p.closeHour) >= endMin + 15
          );
          if (lateBackup) {
            usedIds.add(lateBackup.id);
            kept.push({ ...a, place: lateBackup, status: 'swapped', notes: `Swapped after +${delayHours}h arrival delay` });
            changes.push({
              id: `chg-d1-swap-${a.slotId}`,
              kind: 'swapped',
              dayNumber: 1,
              title: a.place.name,
              before: `${prev.startTime}–${prev.endTime}`,
              after: `${lateBackup.name} (${a.startTime})`,
              reason: `${a.place.name} closes at ${a.place.closeHour}; swapped to late-open option`,
            });
          } else {
            changes.push({
              id: `chg-d1-rm-${a.slotId}`,
              kind: 'removed',
              dayNumber: 1,
              title: a.place.name,
              before: `${prev.startTime}–${prev.endTime}`,
              after: 'Removed to protect Day 1',
              reason: `Would overrun closing time (${a.place.closeHour}) after +${delayHours}h delay`,
            });
          }
        } else {
          kept.push(a);
          if (prev && prev.startTime !== a.startTime) {
            changes.push({
              id: `chg-d1-shift-${a.slotId}`,
              kind: 'shifted',
              dayNumber: 1,
              title: a.place.name,
              before: `${prev.startTime}–${prev.endTime}`,
              after: `${a.startTime}–${a.endTime}`,
              reason: 'Cascaded forward after flight delay',
            });
          }
        }
      }
      day1.activities = kept;
      const reOpt = scheduleDayTimings(day1.activities, afterTrip.hotel, afterTrip.constraints.travelers, {
        startMinute: newDayStart,
        transitStrike,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      });
      day1.activities = reOpt.activities;
      reasoningSteps.push(
        traceStep(
          'HoursAuditor',
          'Cascaded Day 1 timings & verified closing windows',
          `Shifted transfer and ${kept.length} activities forward after +${delayHours}h delay.`,
          31,
          'fixed'
        )
      );
    }
  } else if (event.kind === 'rainstorm') {
    const targetDayNum = event.dayNumber ?? Math.min(2, afterTrip.days.length);
    const day = afterTrip.days.find((d) => d.dayNumber === targetDayNum) ?? afterTrip.days[0];
    const weekday = getDayOfWeek(day.date);

    day.weather = {
      ...day.weather,
      condition: 'storm',
      label: 'Heavy Rainstorm',
      precipProb: 92,
      tempHighC: Math.max(12, day.weather.tempHighC - 4),
      source: 'disruption',
    };
    changes.push({
      id: `chg-wx-${day.dayNumber}`,
      kind: 'weather_alert',
      dayNumber: day.dayNumber,
      title: `Day ${day.dayNumber} Forecast Update`,
      before: beforeTrip.days[day.dayNumber - 1].weather.label,
      after: 'Heavy Rainstorm (92%)',
      reason: 'Weather Sentinel triggered indoor re-routing',
    });

    const swappedNames: string[] = [];
    day.activities = day.activities.map((slot) => {
      if (slot.status === 'cancelled' || slot.place.indoor) return slot;
      const preferred = slot.backupPlaceId
        ? afterTrip.destination.places.find((p) => p.id === slot.backupPlaceId && p.indoor && !usedIds.has(p.id) && !p.closedDays.includes(weekday))
        : undefined;
      const fallback =
        preferred ??
        afterTrip.destination.places
          .filter((p) => p.indoor && !usedIds.has(p.id) && !p.closedDays.includes(weekday))
          .sort((a, b) => a.costUSD - b.costUSD)[0];

      if (fallback) {
        usedIds.add(fallback.id);
        swappedNames.push(`${slot.place.name} → ${fallback.name}`);
        changes.push({
          id: `chg-rain-${slot.slotId}`,
          kind: 'swapped',
          dayNumber: day.dayNumber,
          title: slot.place.name,
          before: `${slot.place.name} (Outdoor)`,
          after: `${fallback.name} (Indoor)`,
          reason: 'Weather-safe swap prevents rainstorm disruption',
        });
        return {
          ...slot,
          place: fallback,
          status: 'swapped',
          notes: `Auto-swapped for ${slot.place.name} due to heavy rainstorm.`,
        };
      }
      return slot;
    });

    // Re-optimize route order around new indoor stops
    const optOrder = optimizeDayOrder(day.activities, afterTrip.hotel.coords, {
      transitStrike,
      transitBaseUSD: afterTrip.destination.transitBaseUSD,
    });
    day.activities = scheduleDayTimings(optOrder, afterTrip.hotel, afterTrip.constraints.travelers, {
      transitStrike,
      transitBaseUSD: afterTrip.destination.transitBaseUSD,
    }).activities;

    reasoningSteps.push(
      traceStep(
        'BackupMatcher',
        `Swapped ${swappedNames.length} outdoor stop(s) to indoor backups`,
        swappedNames.length ? swappedNames.join(' · ') : 'All activities already sheltered.',
        38,
        'fixed'
      )
    );
    reasoningSteps.push(
      traceStep(
        'RouteOptimizer',
        `Re-clustered Day ${day.dayNumber} loop for indoor spots`,
        `Re-ran 2-opt TSP sequence to minimize wet-weather transit time.`,
        26,
        'fixed'
      )
    );
  } else if (event.kind === 'venue_closed' || event.kind === 'cancel_slot') {
    const targetDay =
      (event.dayNumber ? afterTrip.days.find((d) => d.dayNumber === event.dayNumber) : undefined) ??
      afterTrip.days.find((d) => d.activities.some((a) => a.slotId === event.slotId)) ??
      afterTrip.days[0];
    const targetSlot =
      targetDay.activities.find((a) => a.slotId === event.slotId) ??
      targetDay.activities.find((a) => a.status !== 'cancelled' && a.place.priority === 1) ??
      targetDay.activities[0];

    if (targetSlot) {
      const weekday = getDayOfWeek(targetDay.date);
      const backup = findBestBackup(targetSlot.place, afterTrip.destination.places, usedIds, weekday);

      if (backup) {
        usedIds.add(backup.id);
        changes.push({
          id: `chg-close-${targetSlot.slotId}`,
          kind: 'swapped',
          dayNumber: targetDay.dayNumber,
          title: targetSlot.place.name,
          before: `${targetSlot.place.name} (${targetSlot.startTime})`,
          after: `${backup.name} (${targetSlot.startTime})`,
          reason:
            event.kind === 'venue_closed'
              ? 'Unexpected venue closure — replaced with nearby open alternative'
              : 'Booking cancelled — filled gap with matched nearby backup',
        });
        targetDay.activities = targetDay.activities.map((a) =>
          a.slotId === targetSlot.slotId
            ? {
                ...a,
                place: backup,
                status: 'swapped',
                notes: `Replaces ${targetSlot.place.name} (${event.kind === 'venue_closed' ? 'unexpected closure' : 'cancelled'}).`,
              }
            : a
        );
      } else {
        targetDay.activities = targetDay.activities.filter((a) => a.slotId !== targetSlot.slotId);
        changes.push({
          id: `chg-del-${targetSlot.slotId}`,
          kind: 'removed',
          dayNumber: targetDay.dayNumber,
          title: targetSlot.place.name,
          before: `${targetSlot.startTime}–${targetSlot.endTime}`,
          after: 'Removed & compacted',
          reason: 'No open substitute available in window',
        });
      }

      const reOrd = optimizeDayOrder(targetDay.activities, afterTrip.hotel.coords, {
        transitStrike,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      });
      targetDay.activities = scheduleDayTimings(reOrd, afterTrip.hotel, afterTrip.constraints.travelers, {
        transitStrike,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      }).activities;

      reasoningSteps.push(
        traceStep(
          'BackupMatcher',
          backup ? `Matched backup: ${backup.name}` : `Compacted Day ${targetDay.dayNumber} timeline`,
          backup
            ? `Open on Day ${targetDay.dayNumber}, sheltered (${backup.indoor ? 'Indoor' : 'Outdoor'}), and minimizes detour distance.`
            : 'Removed cancelled activity and re-balanced transfer gaps.',
          29,
          'fixed'
        )
      );
    }
  } else if (event.kind === 'budget_cut') {
    const pct = event.budgetCutPct ?? 25;
    const oldCap = afterTrip.constraints.totalBudgetUSD;
    const newCap = Math.round(oldCap * (1 - pct / 100));
    afterTrip.constraints.totalBudgetUSD = newCap;

    changes.push({
      id: 'chg-budget-cap',
      kind: 'booking_updated',
      dayNumber: 1,
      title: 'Trip Budget Target',
      before: `$${Math.round(oldCap)}`,
      after: `$${newCap} (-${pct}%)`,
      reason: 'User tightened budget constraint',
    });

    // Replace most expensive non-locked activities with free/low-cost alternatives
    const freePool = afterTrip.destination.places
      .filter((p) => !usedIds.has(p.id) && p.costUSD <= 6)
      .sort((a, b) => a.costUSD - b.costUSD);

    let replaced = 0;
    for (const day of afterTrip.days) {
      const expensive = [...day.activities]
        .filter((a) => a.place.costUSD >= 12 && a.status !== 'cancelled')
        .sort((a, b) => b.place.costUSD - a.place.costUSD);

      for (const slot of expensive) {
        if (computeTripCosts(afterTrip.days, afterTrip.bookings).totalEstimatedCostUSD <= newCap) break;
        const cheaper = freePool.shift();
        if (cheaper) {
          usedIds.add(cheaper.id);
          replaced++;
          changes.push({
            id: `chg-bud-${slot.slotId}`,
            kind: 'swapped',
            dayNumber: day.dayNumber,
            title: slot.place.name,
            before: `${slot.place.name} ($${slot.place.costUSD}/pp)`,
            after: `${cheaper.name} ($${cheaper.costUSD}/pp)`,
            reason: `Saves $${(slot.place.costUSD - cheaper.costUSD) * afterTrip.constraints.travelers} for group`,
          });
          day.activities = day.activities.map((a) =>
            a.slotId === slot.slotId
              ? { ...a, place: cheaper, status: 'swapped', notes: `Budget swap from ${slot.place.name}` }
              : a
          );
        }
      }
      const reOrd = optimizeDayOrder(day.activities, afterTrip.hotel.coords, {
        transitStrike,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      });
      day.activities = scheduleDayTimings(reOrd, afterTrip.hotel, afterTrip.constraints.travelers, {
        transitStrike,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      }).activities;
    }

    reasoningSteps.push(
      traceStep(
        'BudgetReconciler',
        `Swapped ${replaced} paid stop(s) to protect -${pct}% budget`,
        `Re-evaluated every day's activity spend against new cap of $${newCap}.`,
        33,
        'fixed'
      )
    );
  } else if (event.kind === 'transit_strike') {
    // Transit unavailable → switch all legs >1.25km to cabs and re-order tightly to minimize cab km
    for (const day of afterTrip.days) {
      const beforeKm = day.dayDistanceKm;
      const reOrd = optimizeDayOrder(day.activities, afterTrip.hotel.coords, {
        transitStrike: true,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      });
      const scheduled = scheduleDayTimings(reOrd, afterTrip.hotel, afterTrip.constraints.travelers, {
        transitStrike: true,
        transitBaseUSD: afterTrip.destination.transitBaseUSD,
      });
      day.activities = scheduled.activities;
      changes.push({
        id: `chg-strike-${day.dayNumber}`,
        kind: 'rerouted',
        dayNumber: day.dayNumber,
        title: `Day ${day.dayNumber} Transit → Cab/Walk`,
        before: `Metro/Bus · ${beforeKm} km`,
        after: `Walk/Cab Loop · ${scheduled.dayDistanceKm} km`,
        reason: 'Public transit outage; minimized rideshare distance & adjusted buffers',
      });
    }
    reasoningSteps.push(
      traceStep(
        'RouteOptimizer',
        'Rerouted all days for public transit outage',
        'Prioritized walkable clusters (<1.25 km) and converted long hops to rideshare estimates.',
        41,
        'warning'
      )
    );
  }

  afterTrip.disruptionsApplied.push(event.label);
  finalizeTrip(afterTrip, transitStrike);
  afterTrip.trace = [...reasoningSteps, ...afterTrip.trace].slice(0, 30);

  const deltaCostUSD = Number((afterTrip.totalEstimatedCostUSD - beforeTrip.totalEstimatedCostUSD).toFixed(2));
  const deltaDistanceKm = Number((afterTrip.telemetry.totalDistanceKm - beforeTrip.telemetry.totalDistanceKm).toFixed(1));
  const deltaTravelMin = afterTrip.telemetry.totalTravelMin - beforeTrip.telemetry.totalTravelMin;
  const resolvedConflictCount = Math.max(
    0,
    changes.filter((c) => c.kind === 'swapped' || c.kind === 'shifted' || c.kind === 'rerouted').length
  );

  return {
    event,
    beforeTrip,
    afterTrip,
    detectedConflicts: afterTrip.conflicts,
    resolvedConflictCount,
    changes,
    deltaCostUSD,
    deltaDistanceKm,
    deltaTravelMin,
    beforeHealthScore: beforeTrip.telemetry.healthScore,
    afterHealthScore: afterTrip.telemetry.healthScore,
    summaryHeadline: `TravelPilot handled "${event.label}" with ${changes.length} coordinated update(s).`,
    reasoningSteps,
  };
}

/** Directly swaps one slot with a chosen backup place and re-computes routes/conflicts. */
export function applyBackupSwap(trip: TripState, slotId: string, backupPlaceId: string): TripState {
  const next = cloneTrip(trip);
  const place = next.destination.places.find((p) => p.id === backupPlaceId);
  if (!place) return trip;

  for (const day of next.days) {
    const idx = day.activities.findIndex((a) => a.slotId === slotId);
    if (idx >= 0) {
      const oldName = day.activities[idx].place.name;
      day.activities[idx] = {
        ...day.activities[idx],
        place,
        status: 'swapped',
        notes: `Manually swapped from ${oldName}`,
      };
      next.trace = [
        traceStep(
          'BackupMatcher',
          `Swapped ${oldName} → ${place.name}`,
          `Updated Day ${day.dayNumber} route legs, travel cost, and conflict audit.`,
          16,
          'fixed'
        ),
        ...next.trace,
      ].slice(0, 30);
    }
  }
  return finalizeTrip(next, next.disruptionsApplied.includes('Transit Strike'));
}

/** Re-runs 2-opt route optimization across every day of an existing trip. */
export function reoptimizeAllDays(trip: TripState): TripState {
  const next = cloneTrip(trip);
  const strike = next.disruptionsApplied.includes('Transit Strike');
  let saved = 0;

  next.days = next.days.map((d) => {
    const prevKm = d.dayDistanceKm;
    const ord = optimizeDayOrder(d.activities, next.hotel.coords, {
      transitStrike: strike,
      transitBaseUSD: next.destination.transitBaseUSD,
    });
    const res = scheduleDayTimings(ord, next.hotel, next.constraints.travelers, {
      transitStrike: strike,
      transitBaseUSD: next.destination.transitBaseUSD,
    });
    saved += Math.max(0, prevKm - res.dayDistanceKm);
    return {
      ...d,
      activities: res.activities,
      dayCostUSD: res.dayCostUSD,
      dayDistanceKm: res.dayDistanceKm,
      dayTravelMin: res.dayTravelMin,
      unoptimizedDistanceKm: Math.max(d.unoptimizedDistanceKm, res.unoptimizedDistanceKm),
      unoptimizedTravelMin: Math.max(d.unoptimizedTravelMin, res.unoptimizedTravelMin),
    };
  });

  next.trace = [
    traceStep(
      'RouteOptimizer',
      `Re-optimized all ${next.days.length} day routes`,
      saved > 0.1 ? `Trimmed an additional ${saved.toFixed(1)} km of transit backtracking.` : 'Routes are already at 2-opt local optimum.',
      28,
      'fixed'
    ),
    ...next.trace,
  ].slice(0, 30);

  return finalizeTrip(next, strike);
}

/** Inserts an unused place into the best day gap (used by Copilot "Can I fit this?"). */
export function insertPlaceIntoDay(trip: TripState, placeId: string, dayNumber: number): TripState {
  const next = cloneTrip(trip);
  const place = next.destination.places.find((p) => p.id === placeId);
  const day = next.days.find((d) => d.dayNumber === dayNumber);
  if (!place || !day) return trip;

  const strike = next.disruptionsApplied.includes('Transit Strike');
  const newSlot: ScheduledActivity = {
    slotId: `d${dayNumber}-add-${place.id}-${Date.now()}`,
    place,
    startTime: '14:00',
    endTime: '15:15',
    locked: false,
    status: 'planned',
    backupPlaceId: findBestBackup(
      place,
      next.destination.places,
      new Set(next.days.flatMap((d) => d.activities.map((a) => a.place.id)))
    )?.id,
    travelFromPrevMin: 0,
    travelFromPrevKm: 0,
    travelModeFromPrev: 'none',
    travelCostUSD: 0,
    estimatedTotalCostUSD: 0,
  };

  day.activities.push(newSlot);
  const ord = optimizeDayOrder(day.activities, next.hotel.coords, {
    transitStrike: strike,
    transitBaseUSD: next.destination.transitBaseUSD,
  });
  day.activities = scheduleDayTimings(ord, next.hotel, next.constraints.travelers, {
    transitStrike: strike,
    transitBaseUSD: next.destination.transitBaseUSD,
  }).activities;

  next.trace = [
    traceStep(
      'CopilotTool',
      `Inserted ${place.name} into Day ${dayNumber}`,
      `Re-ran 2-opt route ordering and conflict validation after insertion.`,
      25,
      'fixed'
    ),
    ...next.trace,
  ].slice(0, 30);

  return finalizeTrip(next, strike);
}

/** Moves a slot up or down manually inside a day and recomputes timings, legs, and conflicts live. */
export function moveSlotInDay(
  trip: TripState,
  dayNumber: number,
  fromIdx: number,
  toIdx: number
): TripState {
  const next = cloneTrip(trip);
  const day = next.days.find((d) => d.dayNumber === dayNumber);
  if (!day || fromIdx < 0 || toIdx < 0 || fromIdx >= day.activities.length || toIdx >= day.activities.length) {
    return trip;
  }
  const strike = next.disruptionsApplied.includes('Transit Strike');
  const [moved] = day.activities.splice(fromIdx, 1);
  day.activities.splice(toIdx, 0, moved);

  const res = scheduleDayTimings(day.activities, next.hotel, next.constraints.travelers, {
    transitStrike: strike,
    transitBaseUSD: next.destination.transitBaseUSD,
  });
  day.activities = res.activities;
  day.dayCostUSD = res.dayCostUSD;
  day.dayDistanceKm = res.dayDistanceKm;
  day.dayTravelMin = res.dayTravelMin;

  next.trace = [
    traceStep(
      'HoursAuditor',
      `Reordered Day ${dayNumber}: ${moved.place.name} → stop #${toIdx + 1}`,
      `Recalculated travel buffers, route km (${res.dayDistanceKm} km), and conflict alerts.`,
      15,
      'done'
    ),
    ...next.trace,
  ].slice(0, 30);

  return finalizeTrip(next, strike);
}

/** Moves an activity slot from its current day to another day and re-optimizes both days. */
export function moveSlotToDay(trip: TripState, slotId: string, targetDayNumber: number): TripState {
  const next = cloneTrip(trip);
  const strike = next.disruptionsApplied.includes('Transit Strike');
  const sourceDay = next.days.find((d) => d.activities.some((a) => a.slotId === slotId));
  const targetDay = next.days.find((d) => d.dayNumber === targetDayNumber);
  if (!sourceDay || !targetDay || sourceDay.dayNumber === targetDay.dayNumber) return trip;

  const idx = sourceDay.activities.findIndex((a) => a.slotId === slotId);
  if (idx < 0) return trip;
  const [moved] = sourceDay.activities.splice(idx, 1);
  targetDay.activities.push(moved);

  for (const d of [sourceDay, targetDay]) {
    const ord = optimizeDayOrder(d.activities, next.hotel.coords, {
      transitStrike: strike,
      transitBaseUSD: next.destination.transitBaseUSD,
    });
    const res = scheduleDayTimings(ord, next.hotel, next.constraints.travelers, {
      transitStrike: strike,
      transitBaseUSD: next.destination.transitBaseUSD,
    });
    d.activities = res.activities;
    d.dayCostUSD = res.dayCostUSD;
    d.dayDistanceKm = res.dayDistanceKm;
    d.dayTravelMin = res.dayTravelMin;
  }

  next.trace = [
    traceStep(
      'GeoClusterer',
      `Moved ${moved.place.name} (Day ${sourceDay.dayNumber} → Day ${targetDayNumber})`,
      `Re-clustered and re-optimized route loops for both affected days.`,
      24,
      'fixed'
    ),
    ...next.trace,
  ].slice(0, 30);

  return finalizeTrip(next, strike);
}

/** Evaluates how cleanly a custom activity fits into each day (detour km, budget delta, stop load). */
export function evaluateSlotFit(
  trip: TripState,
  candidate: PlaceCandidate
): Array<{
  dayNumber: number;
  detourKm: number;
  costDeltaUSD: number;
  stopCountAfter: number;
  fitsComfortably: boolean;
  recommended: boolean;
}> {
  const results = trip.days.map((d) => {
    const testTrip = addCustomActivityToDay(trip, candidate, d.dayNumber, true);
    const updatedDay = testTrip.days.find((x) => x.dayNumber === d.dayNumber)!;
    const detourKm = Number((updatedDay.dayDistanceKm - d.dayDistanceKm).toFixed(1));
    const costDeltaUSD = Number((testTrip.totalEstimatedCostUSD - trip.totalEstimatedCostUSD).toFixed(2));
    const stopCountAfter = updatedDay.activities.length;
    const fitsComfortably = stopCountAfter <= 5 && updatedDay.dayTravelMin <= 145;
    return {
      dayNumber: d.dayNumber,
      detourKm,
      costDeltaUSD,
      stopCountAfter,
      fitsComfortably,
      recommended: false,
    };
  });
  const best = [...results].sort(
    (a, b) => a.detourKm + (a.stopCountAfter > 5 ? 8 : 0) - (b.detourKm + (b.stopCountAfter > 5 ? 8 : 0))
  )[0];
  if (best) best.recommended = true;
  return results;
}

/** Inserts a user-created custom activity into a selected day and adds it to the trip's place pool. */
export function addCustomActivityToDay(
  trip: TripState,
  place: PlaceCandidate,
  dayNumber: number,
  silent = false
): TripState {
  const next = cloneTrip(trip);
  const day = next.days.find((d) => d.dayNumber === dayNumber);
  if (!day) return trip;
  const strike = next.disruptionsApplied.includes('Transit Strike');

  if (!next.destination.places.some((p) => p.id === place.id)) {
    next.destination.places.push(place);
  }

  const newSlot: ScheduledActivity = {
    slotId: `custom-${dayNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    place,
    startTime: '14:00',
    endTime: '15:15',
    locked: false,
    status: 'planned',
    travelFromPrevMin: 0,
    travelFromPrevKm: 0,
    travelModeFromPrev: 'none',
    travelCostUSD: 0,
    estimatedTotalCostUSD: 0,
  };
  day.activities.push(newSlot);

  const ord = optimizeDayOrder(day.activities, next.hotel.coords, {
    transitStrike: strike,
    transitBaseUSD: next.destination.transitBaseUSD,
  });
  const res = scheduleDayTimings(ord, next.hotel, next.constraints.travelers, {
    transitStrike: strike,
    transitBaseUSD: next.destination.transitBaseUSD,
  });
  day.activities = res.activities;
  day.dayCostUSD = res.dayCostUSD;
  day.dayDistanceKm = res.dayDistanceKm;
  day.dayTravelMin = res.dayTravelMin;

  if (!silent) {
    next.trace = [
      traceStep(
        'CopilotTool',
        `Added custom stop: ${place.name} (Day ${dayNumber})`,
        `Re-ran 2-opt route sequence (${res.dayDistanceKm} km) and updated conflict & budget checks.`,
        22,
        'fixed'
      ),
      ...next.trace,
    ].slice(0, 30);
  }

  return finalizeTrip(next, strike);
}

/**
 * Generates 3 selectable recovery branches when a disruption hits:
 *  - Balanced Recovery (default smart shift/swap)
 *  - Budget-First (swaps priciest stop for free/cheapest alternative)
 *  - All-Indoor Comfort (moves remaining outdoor stops indoors)
 */
export function simulateRecoveryBranches(
  currentTrip: TripState,
  event: DisruptionEvent
): RecoveryBranch[] {
  const balanced = simulateDisruption(currentTrip, event);
  const cur = currentTrip.constraints.displayCurrency;

  // Branch 2: Budget-First
  const budgetTrip = cloneTrip(balanced.afterTrip);
  const usedBudget = new Set(budgetTrip.days.flatMap((d) => d.activities.map((a) => a.place.id)));
  const cheapChanges: DiffChange[] = [...balanced.changes];
  const dayForCheap = budgetTrip.days.find((d) => d.dayNumber === (event.dayNumber ?? 1)) ?? budgetTrip.days[0];
  const freePool = budgetTrip.destination.places
    .filter((p) => !usedBudget.has(p.id) && p.costUSD <= 6)
    .sort((a, b) => a.costUSD - b.costUSD);

  const priciest = [...dayForCheap.activities]
    .filter((a) => a.place.costUSD >= 8 && a.status !== 'cancelled')
    .sort((a, b) => b.place.costUSD - a.place.costUSD)[0];
  const cheapSub = freePool[0];
  if (priciest && cheapSub) {
    usedBudget.add(cheapSub.id);
    cheapChanges.push({
      id: `branch-cheap-${priciest.slotId}`,
      kind: 'swapped',
      dayNumber: dayForCheap.dayNumber,
      title: priciest.place.name,
      before: `${priciest.place.name} (${formatMoney(priciest.place.costUSD, cur)}/pp)`,
      after: `${cheapSub.name} (${formatMoney(cheapSub.costUSD, cur)}/pp)`,
      reason: 'Budget-First branch swaps highest-cost stop to free/low-cost pick',
    });
    dayForCheap.activities = dayForCheap.activities.map((a) =>
      a.slotId === priciest.slotId
        ? { ...a, place: cheapSub, status: 'swapped', notes: `Budget-safe swap from ${priciest.place.name}` }
        : a
    );
    const ord = optimizeDayOrder(dayForCheap.activities, budgetTrip.hotel.coords, {
      transitBaseUSD: budgetTrip.destination.transitBaseUSD,
    });
    dayForCheap.activities = scheduleDayTimings(ord, budgetTrip.hotel, budgetTrip.constraints.travelers, {
      transitBaseUSD: budgetTrip.destination.transitBaseUSD,
    }).activities;
    finalizeTrip(budgetTrip, budgetTrip.disruptionsApplied.includes('Transit Strike'));
  }

  const budgetDiff: TripDiff = {
    ...balanced,
    afterTrip: budgetTrip,
    changes: cheapChanges,
    deltaCostUSD: Number((budgetTrip.totalEstimatedCostUSD - currentTrip.totalEstimatedCostUSD).toFixed(2)),
    deltaDistanceKm: Number((budgetTrip.telemetry.totalDistanceKm - currentTrip.telemetry.totalDistanceKm).toFixed(1)),
    deltaTravelMin: budgetTrip.telemetry.totalTravelMin - currentTrip.telemetry.totalTravelMin,
    afterHealthScore: budgetTrip.telemetry.healthScore,
    summaryHeadline: `Budget-First branch protects spend while resolving "${event.label}".`,
  };

  // Branch 3: All-Indoor Comfort
  const indoorTrip = cloneTrip(balanced.afterTrip);
  const usedIndoor = new Set(indoorTrip.days.flatMap((d) => d.activities.map((a) => a.place.id)));
  const indoorChanges: DiffChange[] = [...balanced.changes];
  const dayForIndoor = indoorTrip.days.find((d) => d.dayNumber === (event.dayNumber ?? 1)) ?? indoorTrip.days[0];
  let swappedIndoor = 0;

  dayForIndoor.activities = dayForIndoor.activities.map((a) => {
    if (a.place.indoor || a.status === 'cancelled') return a;
    const weekday = getDayOfWeek(dayForIndoor.date);
    const shelter = indoorTrip.destination.places.find(
      (p) => p.indoor && !usedIndoor.has(p.id) && !p.closedDays.includes(weekday)
    );
    if (!shelter) return a;
    usedIndoor.add(shelter.id);
    swappedIndoor++;
    indoorChanges.push({
      id: `branch-in-${a.slotId}`,
      kind: 'swapped',
      dayNumber: dayForIndoor.dayNumber,
      title: a.place.name,
      before: `${a.place.name} (Outdoor)`,
      after: `${shelter.name} (Indoor)`,
      reason: 'Max-comfort branch shelters remaining outdoor stop indoors',
    });
    return { ...a, place: shelter, status: 'swapped', notes: `Indoor comfort swap from ${a.place.name}` };
  });

  if (swappedIndoor > 0) {
    const ord = optimizeDayOrder(dayForIndoor.activities, indoorTrip.hotel.coords, {
      transitBaseUSD: indoorTrip.destination.transitBaseUSD,
    });
    dayForIndoor.activities = scheduleDayTimings(ord, indoorTrip.hotel, indoorTrip.constraints.travelers, {
      transitBaseUSD: indoorTrip.destination.transitBaseUSD,
    }).activities;
    finalizeTrip(indoorTrip, indoorTrip.disruptionsApplied.includes('Transit Strike'));
  }

  const indoorDiff: TripDiff = {
    ...balanced,
    afterTrip: indoorTrip,
    changes: indoorChanges,
    deltaCostUSD: Number((indoorTrip.totalEstimatedCostUSD - currentTrip.totalEstimatedCostUSD).toFixed(2)),
    deltaDistanceKm: Number((indoorTrip.telemetry.totalDistanceKm - currentTrip.telemetry.totalDistanceKm).toFixed(1)),
    deltaTravelMin: indoorTrip.telemetry.totalTravelMin - currentTrip.telemetry.totalTravelMin,
    afterHealthScore: indoorTrip.telemetry.healthScore,
    summaryHeadline: `All-Indoor branch shelters Day ${dayForIndoor.dayNumber} with maximum weather protection.`,
  };

  return [
    {
      id: 'balanced',
      label: 'Balanced Recovery',
      subtitle: 'Keeps top must-sees & minimal detour',
      diff: balanced,
    },
    {
      id: 'budget',
      label: 'Budget-First',
      subtitle: 'Swaps priciest stop to protect spend',
      diff: budgetDiff,
    },
    {
      id: 'indoor',
      label: 'All-Indoor Comfort',
      subtitle: 'Moves remaining outdoor stops inside',
      diff: indoorDiff,
    },
  ];
}
