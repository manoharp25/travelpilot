import type {
  BookingItem,
  DayPlan,
  OptimizationTelemetry,
  ScheduleConflict,
  TripConstraints,
} from '../types';
import { formatMoney, getDayOfWeek, parseTimeToMinutes } from './geo';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function auditTripConflicts(
  days: DayPlan[],
  bookings: BookingItem[],
  constraints: TripConstraints,
  totalEstimatedCostUSD: number
): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];

  for (const day of days) {
    const weekday = getDayOfWeek(day.date);
    const active = day.activities.filter((a) => a.status !== 'cancelled');
    const isWet = day.weather.condition === 'rain' || day.weather.condition === 'storm';

    for (let i = 0; i < day.activities.length; i++) {
      const slot = day.activities[i];

      if (slot.status === 'cancelled') {
        conflicts.push({
          id: `cancel-${slot.slotId}`,
          type: 'cancelled_booking',
          severity: 'warning',
          dayNumber: day.dayNumber,
          slotId: slot.slotId,
          title: `${slot.place.name} cancelled`,
          detail: `Slot ${slot.startTime}–${slot.endTime} is now open on Day ${day.dayNumber}.`,
          suggestedFix: 'Swap with pre-paired nearby backup or compress day.',
        });
        continue;
      }

      // Closed day check
      if (slot.place.closedDays.includes(weekday)) {
        conflicts.push({
          id: `closed-day-${slot.slotId}`,
          type: 'closed_day',
          severity: 'critical',
          dayNumber: day.dayNumber,
          slotId: slot.slotId,
          title: `Closed on ${WEEKDAYS[weekday]}s`,
          detail: `${slot.place.name} does not operate on ${WEEKDAYS[weekday]} (${day.date}).`,
          suggestedFix: 'Move to another day or swap to an open indoor backup.',
        });
      }

      // Opening hours check
      const start = parseTimeToMinutes(slot.startTime);
      const end = parseTimeToMinutes(slot.endTime);
      const open = parseTimeToMinutes(slot.place.openHour);
      const close = parseTimeToMinutes(slot.place.closeHour);
      if (start < open || end > close) {
        conflicts.push({
          id: `hours-${slot.slotId}`,
          type: 'closed_hours',
          severity: 'critical',
          dayNumber: day.dayNumber,
          slotId: slot.slotId,
          title: `Outside opening hours`,
          detail: `${slot.place.name} is scheduled ${slot.startTime}–${slot.endTime}, but operates ${slot.place.openHour}–${slot.place.closeHour}.`,
          suggestedFix: `Reschedule inside ${slot.place.openHour}–${slot.place.closeHour} or swap nearby.`,
        });
      }

      // Weather exposure check
      if (isWet && !slot.place.indoor && slot.place.weatherSensitive) {
        conflicts.push({
          id: `wx-${slot.slotId}`,
          type: 'weather_exposure',
          severity: day.weather.condition === 'storm' ? 'critical' : 'warning',
          dayNumber: day.dayNumber,
          slotId: slot.slotId,
          title: `Weather risk: ${day.weather.label}`,
          detail: `${slot.place.name} is outdoor (${day.weather.precipProb}% rain chance on Day ${day.dayNumber}).`,
          suggestedFix: 'Swap to an indoor museum, covered market, or studio backup.',
        });
      }
    }

    // Sequential overlaps & tight transfers
    for (let i = 1; i < active.length; i++) {
      const prev = active[i - 1];
      const curr = active[i];
      const prevEnd = parseTimeToMinutes(prev.endTime);
      const currStart = parseTimeToMinutes(curr.startTime);
      const gap = currStart - prevEnd;

      if (gap < 0) {
        conflicts.push({
          id: `overlap-${prev.slotId}-${curr.slotId}`,
          type: 'time_overlap',
          severity: 'critical',
          dayNumber: day.dayNumber,
          slotId: curr.slotId,
          title: `Time overlap on Day ${day.dayNumber}`,
          detail: `${prev.place.name} ends at ${prev.endTime}, overlapping ${curr.place.name} starting at ${curr.startTime}.`,
          suggestedFix: 'Auto-shift afternoon slots forward or drop lowest-priority stop.',
        });
      } else if (gap < curr.travelFromPrevMin) {
        conflicts.push({
          id: `tight-${prev.slotId}-${curr.slotId}`,
          type: 'tight_transfer',
          severity: 'warning',
          dayNumber: day.dayNumber,
          slotId: curr.slotId,
          title: `Tight transfer (${gap}m gap, ${curr.travelFromPrevMin}m travel)`,
          detail: `Moving from ${prev.place.name} to ${curr.place.name} (${curr.travelFromPrevKm} km) needs ~${curr.travelFromPrevMin} min.`,
          suggestedFix: 'Add buffer time or switch transfer mode to cab.',
        });
      }
    }
  }

  // Budget overrun check
  if (totalEstimatedCostUSD > constraints.totalBudgetUSD) {
    const over = totalEstimatedCostUSD - constraints.totalBudgetUSD;
    const cur = constraints.displayCurrency;
    conflicts.push({
      id: 'budget-overrun',
      type: 'budget_overrun',
      severity: over > constraints.totalBudgetUSD * 0.12 ? 'critical' : 'warning',
      dayNumber: 1,
      title: `Over trip budget by ~${formatMoney(over, cur)}`,
      detail: `Estimated trip total exceeds your target cap of ${formatMoney(constraints.totalBudgetUSD, cur)}.`,
      suggestedFix: 'Replace paid experiences with free heritage/viewpoint spots or optimize transit.',
    });
  }

  // Delayed flights/bookings check
  for (const b of bookings) {
    if (b.status === 'delayed') {
      conflicts.push({
        id: `delay-${b.id}`,
        type: 'transit_disruption',
        severity: 'warning',
        dayNumber: 1,
        title: `Booking delayed: ${b.title}`,
        detail: `${b.title} (${b.reference}) is delayed to ${b.startTime}. Downstream schedule adjusted.`,
        suggestedFix: 'Review Day 1 arrival flow.',
      });
    }
  }

  return conflicts;
}

export function computeTelemetry(
  days: DayPlan[],
  conflicts: ScheduleConflict[]
): OptimizationTelemetry {
  let totalDistanceKm = 0;
  let unoptimizedDistanceKm = 0;
  let totalTravelMin = 0;
  let unoptimizedTravelMin = 0;
  let transitCostUSD = 0;
  let totalSlots = 0;
  let slotsWithBackup = 0;

  for (const d of days) {
    totalDistanceKm += d.dayDistanceKm;
    unoptimizedDistanceKm += d.unoptimizedDistanceKm;
    totalTravelMin += d.dayTravelMin;
    unoptimizedTravelMin += d.unoptimizedTravelMin;
    for (const a of d.activities) {
      if (a.status !== 'cancelled') {
        transitCostUSD += a.travelCostUSD;
        totalSlots++;
        if (a.backupPlaceId) slotsWithBackup++;
      }
    }
  }

  const criticalCount = conflicts.filter((c) => c.severity === 'critical').length;
  const warningCount = conflicts.filter((c) => c.severity === 'warning').length;
  const healthScore = Math.max(12, Math.min(100, 100 - criticalCount * 16 - warningCount * 6));

  return {
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    unoptimizedDistanceKm: Number(unoptimizedDistanceKm.toFixed(1)),
    savedDistanceKm: Number(Math.max(0, unoptimizedDistanceKm - totalDistanceKm).toFixed(1)),
    totalTravelMin,
    unoptimizedTravelMin,
    savedTravelMin: Math.max(0, unoptimizedTravelMin - totalTravelMin),
    healthScore,
    indoorBackupCoveragePct: totalSlots ? Math.round((slotsWithBackup / totalSlots) * 100) : 100,
    transitCostUSD: Number(transitCostUSD.toFixed(2)),
  };
}
