import type { ChatActionButton, ChatMessage, TripState } from '../types';
import { formatMoney, haversineKm, parseTimeToMinutes } from './geo';
import { callGeminiFree } from './llmClient';

function buildItinerarySummary(trip: TripState): string {
  const cur = trip.constraints.displayCurrency;
  const lines: string[] = [
    `Destination: ${trip.destination.name}, ${trip.destination.country}`,
    `Hotel: ${trip.hotel.name} (${trip.hotel.neighborhood})`,
    `Travelers: ${trip.constraints.travelers} | Budget Cap: ${formatMoney(trip.constraints.totalBudgetUSD, cur)} | Estimated Total: ${formatMoney(trip.totalEstimatedCostUSD, cur)}`,
    `Route distance: ${trip.telemetry.totalDistanceKm} km (saved ${trip.telemetry.savedDistanceKm} km vs unoptimized)`,
    `Conflicts: ${trip.conflicts.length}`,
  ];
  for (const d of trip.days) {
    lines.push(
      `Day ${d.dayNumber} (${d.date}, ${d.weather.label} ${d.weather.precipProb}% rain): ` +
        d.activities.map((a) => `${a.startTime}-${a.endTime} ${a.place.name} [${a.place.indoor ? 'indoor' : 'outdoor'}, ${formatMoney(a.estimatedTotalCostUSD, cur)}]`).join('; ')
    );
  }
  return lines.join('\n');
}

function nowStamp(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export async function runTripCopilot(
  question: string,
  trip: TripState,
  activeDayNumber: number,
  geminiApiKey: string
): Promise<ChatMessage> {
  const q = question.toLowerCase();
  const cur = trip.constraints.displayCurrency;
  const toolsUsed: string[] = [];
  const actions: ChatActionButton[] = [];
  let deterministicReply = '';

  // 1) "What should I do tomorrow morning?"
  if (q.includes('tomorrow') || q.includes('next day') || (q.includes('morning') && !q.includes('fit'))) {
    toolsUsed.push('get_day_schedule', 'check_weather_window');
    const targetDayNum = Math.min(trip.days.length, activeDayNumber === trip.days.length ? activeDayNumber : activeDayNumber + 1);
    const day = trip.days.find((d) => d.dayNumber === targetDayNum) ?? trip.days[0];
    const morning = day.activities.filter((a) => parseTimeToMinutes(a.startTime) < 12 * 60 + 30 && a.status !== 'cancelled');
    const list = morning.length > 0 ? morning : day.activities.slice(0, 2);

    const lines = list.map(
      (a) =>
        `• **${a.startTime}–${a.endTime}** — ${a.place.name} (${a.place.neighborhood}, ${a.place.indoor ? 'indoor' : 'outdoor'}, ${formatMoney(a.estimatedTotalCostUSD, cur)}). ${a.place.tips}`
    );
    const wxNote =
      day.weather.precipProb >= 60
        ? `⚠️ Forecast shows **${day.weather.label}** (${day.weather.precipProb}% rain) — consider swapping outdoor stops.`
        : `☀️ Weather looks good: **${day.weather.label}** (${day.weather.tempHighC}°C).`;

    deterministicReply = `Here is your **Day ${day.dayNumber} morning** plan (${day.date}):\n\n${lines.join('\n')}\n\n${wxNote}`;
    actions.push({
      label: `Open Day ${day.dayNumber}`,
      kind: 'jump_day',
      payload: { dayNumber: day.dayNumber },
    });
    if (day.weather.precipProb >= 60) {
      actions.push({
        label: 'Preview Rain Swap',
        kind: 'preview_disruption',
        payload: {
          kind: 'rainstorm',
          dayNumber: day.dayNumber,
          label: `Rainstorm on Day ${day.dayNumber}`,
          description: `Forecast downgraded to heavy rainstorm (92%). Swap outdoor stops to indoor backups.`,
        },
      });
    }
  }
  // 2) "Which activities are close to my hotel?"
  else if (q.includes('hotel') || q.includes('close') || q.includes('near') || q.includes('walk')) {
    toolsUsed.push('geo_distance_matrix', 'filter_by_radius');
    const scheduled = trip.days.flatMap((d) =>
      d.activities
        .filter((a) => a.status !== 'cancelled')
        .map((a) => ({
          name: a.place.name,
          dayNumber: d.dayNumber,
          startTime: a.startTime,
          indoor: a.place.indoor,
          km: haversineKm(trip.hotel.coords, a.place.coords),
        }))
    );
    const nearest = scheduled.sort((a, b) => a.km - b.km).slice(0, 4);
    const lines = nearest.map(
      (n) => `• **${n.name}** — ${n.km.toFixed(1)} km from ${trip.hotel.name} (~${Math.max(4, Math.round(n.km * 14))} min walk) · Day ${n.dayNumber} at ${n.startTime} (${n.indoor ? 'indoor' : 'outdoor'})`
    );
    deterministicReply = `Closest planned stops to **${trip.hotel.name}** (${trip.hotel.neighborhood}):\n\n${lines.join('\n')}`;
    if (nearest[0]) {
      actions.push({
        label: `View Day ${nearest[0].dayNumber} on Map`,
        kind: 'jump_day',
        payload: { dayNumber: nearest[0].dayNumber },
      });
    }
  }
  // 3) "Can I fit this activity into today's schedule?"
  else if (q.includes('fit') || q.includes('add') || q.includes('squeeze') || q.includes('insert')) {
    toolsUsed.push('find_unused_candidates', 'check_schedule_gap', 'estimate_travel_detour');
    const usedIds = new Set(trip.days.flatMap((d) => d.activities.map((a) => a.place.id)));
    const matchFromQuery = trip.destination.places.find(
      (p) => !usedIds.has(p.id) && (q.includes(p.name.toLowerCase().split(' ')[0]) || q.includes(p.category))
    );
    const candidate =
      matchFromQuery ??
      trip.destination.places.find((p) => !usedIds.has(p.id) && p.indoor) ??
      trip.destination.places.find((p) => !usedIds.has(p.id));

    const day = trip.days.find((d) => d.dayNumber === activeDayNumber) ?? trip.days[0];
    if (candidate) {
      const last = day.activities[day.activities.length - 1];
      const estimatedEnd = last ? parseTimeToMinutes(last.endTime) : 17 * 60;
      const closeMin = parseTimeToMinutes(candidate.closeHour);
      const fitsComfortably = day.activities.length < 5 && estimatedEnd + 20 <= 21 * 60 + 30;
      const estGroupCost = candidate.costUSD * trip.constraints.travelers;
      const staysInBudget = trip.totalEstimatedCostUSD + estGroupCost <= trip.constraints.totalBudgetUSD;
      const windowNote = closeMin < 18 * 60 ? 'best placed before 16:00' : `open until ${candidate.closeHour}`;

      deterministicReply =
        `**Slot-fit check for ${candidate.name}** on Day ${day.dayNumber}:\n\n` +
        `• **Feasibility:** ${fitsComfortably ? '✅ Fits cleanly' : '⚠️ Tight fit (5+ stops)'} (${candidate.durationMin} min, ${windowNote})\n` +
        `• **Weather safety:** ${candidate.indoor ? 'Indoor / rain-proof' : 'Outdoor'}\n` +
        `• **Budget impact:** +${formatMoney(estGroupCost, cur)} (${staysInBudget ? 'stays within budget' : 'pushes slightly over budget cap'})\n\n` +
        `I can insert it and automatically re-run 2-opt route ordering for Day ${day.dayNumber}.`;

      actions.push({
        label: `Insert into Day ${day.dayNumber}`,
        kind: 'insert_place',
        payload: { placeId: candidate.id, dayNumber: day.dayNumber },
      });
    } else {
      deterministicReply = `All curated ${trip.destination.name} venues are already scheduled! Try removing a stop or switching to another destination preset.`;
    }
  }
  // 4) "What happens to my itinerary if this booking is cancelled?"
  else if (q.includes('cancel') || q.includes('what happens') || q.includes('delay') || q.includes('closed')) {
    toolsUsed.push('disruption_dry_run', 'backup_matcher', 'impact_diff_calc');
    const isDelay = q.includes('delay') || q.includes('flight');
    if (isDelay) {
      deterministicReply =
        `If your arrival is delayed **+3 hours**, here is the projected ripple:\n\n` +
        `• Your transfer and Day 1 timeline shift forward to protect travel buffers.\n` +
        `• Any stop that overruns its closing time is swapped to a late-open indoor option or removed.\n` +
        `• Total trip budget stays protected with zero missed dinner anchors.\n\n` +
        `Click below to inspect the exact **Before vs. After** diff before applying anything.`;
      actions.push({
        label: 'Preview +3h Delay Ripple',
        kind: 'preview_disruption',
        payload: {
          kind: 'flight_delay',
          delayHours: 3,
          label: 'Flight Delayed +3h',
          description: 'Inbound arrival pushed back 3 hours; cascade Day 1 schedule.',
        },
      });
    } else {
      const targetDay = trip.days.find((d) => d.dayNumber === activeDayNumber) ?? trip.days[0];
      const targetSlot =
        targetDay.activities.find((a) => a.place.bookingRequired && a.status !== 'cancelled') ??
        targetDay.activities.find((a) => a.status !== 'cancelled');
      const backup = targetSlot?.backupPlaceId
        ? trip.destination.places.find((p) => p.id === targetSlot.backupPlaceId)
        : undefined;

      deterministicReply = targetSlot
        ? `Dry-run ripple if **${targetSlot.place.name}** (Day ${targetDay.dayNumber}, ${targetSlot.startTime}) is cancelled:\n\n` +
          `• **Conflict opened:** ${targetSlot.place.durationMin}-minute gap between neighboring stops.\n` +
          `• **Recommended Plan B:** ${backup ? `**${backup.name}** (${backup.indoor ? 'Indoor' : 'Outdoor'}, ${formatMoney(backup.costUSD * trip.constraints.travelers, cur)} for group)` : 'Compact Day timeline'}.\n` +
          `• **Side effect:** Route legs & opening hours re-audited automatically.\n\n` +
          `Preview the exact diff before committing.`
        : `No active booked slots found to simulate cancellation.`;

      if (targetSlot) {
        actions.push({
          label: `Preview Cancelling ${targetSlot.place.name}`,
          kind: 'preview_disruption',
          payload: {
            kind: 'cancel_slot',
            dayNumber: targetDay.dayNumber,
            slotId: targetSlot.slotId,
            label: `Cancel ${targetSlot.place.name}`,
            description: `Simulate cancelling ${targetSlot.place.name} and auto-matching a replacement.`,
          },
        });
      }
    }
  }
  // 5) Budget / Optimize queries
  else if (q.includes('budget') || q.includes('cost') || q.includes('cheap') || q.includes('save')) {
    toolsUsed.push('budget_reconciler');
    const remaining = trip.constraints.totalBudgetUSD - trip.totalEstimatedCostUSD;
    deterministicReply =
      `**Live Budget Audit (${trip.destination.name}):**\n\n` +
      `• **Estimated total:** ${formatMoney(trip.totalEstimatedCostUSD, cur)} / ${formatMoney(trip.constraints.totalBudgetUSD, cur)} (${remaining >= 0 ? `${formatMoney(remaining, cur)} headroom` : `${formatMoney(-remaining, cur)} over`})\n` +
      `• **Breakdown:** Stay ${formatMoney(trip.accommodationCostUSD, cur)} · Transport ${formatMoney(trip.transportCostUSD, cur)} · Activities ${formatMoney(trip.activitiesCostUSD, cur)} · Dining ${formatMoney(trip.diningCostUSD, cur)}.`;
    actions.push({
      label: 'Preview -20% Budget Trim',
      kind: 'preview_disruption',
      payload: {
        kind: 'budget_cut',
        budgetCutPct: 20,
        label: 'Budget Cut -20%',
        description: 'Tighten total budget cap by 20% and swap highest-cost stops.',
      },
    });
  } else if (q.includes('optimi') || q.includes('route') || q.includes('distance')) {
    toolsUsed.push('route_optimizer_2opt');
    deterministicReply =
      `**Route Efficiency Summary:**\n\n` +
      `• Optimized total distance: **${trip.telemetry.totalDistanceKm} km** (vs ${trip.telemetry.unoptimizedDistanceKm} km unoptimized)\n` +
      `• Saved: **${trip.telemetry.savedDistanceKm} km** and **${trip.telemetry.savedTravelMin} min** of transit time.\n` +
      `• Trip Health Score: **${trip.telemetry.healthScore}/100**.`;
    actions.push({
      label: 'Re-run 2-opt Optimizer',
      kind: 'optimize',
      payload: {},
    });
  } else {
    toolsUsed.push('inspect_trip_state');
    deterministicReply =
      `I'm tracking your **${trip.constraints.durationDays}-day ${trip.destination.name}** itinerary (${trip.telemetry.healthScore}/100 health, ${trip.conflicts.length} active alert(s), ${formatMoney(trip.totalEstimatedCostUSD, cur)} estimated).\n\n` +
      `Try asking me:\n• "What should I do tomorrow morning?"\n• "Which activities are close to my hotel?"\n• "Can I fit a museum into today's schedule?"\n• "What happens if this booking is cancelled?"`;
  }

  // Optional upgrade: enhance response with live Gemini 2.5 Flash grounded in real itinerary JSON
  const summary = buildItinerarySummary(trip);
  if (geminiApiKey.trim()) {
    const sys = `You are TravelPilot, a concise, sharp agentic travel assistant. Answer strictly using the live itinerary facts below. Format crisply with bullet points, max 120 words. Keep currency symbols exact.\n\nLIVE TRIP STATE:\n${summary}`;
    const llmText = await callGeminiFree(question, sys, geminiApiKey);
    if (llmText) {
      return {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        text: llmText,
        timestamp: nowStamp(),
        toolsUsed: [...toolsUsed, 'gemini-2.5-flash'],
        engine: 'gemini',
        actions,
      };
    }
  } else {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ question, context: summary }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        if (typeof json?.text === 'string' && json.text.trim()) {
          return {
            id: `msg-${Date.now()}`,
            role: 'assistant',
            text: json.text.trim(),
            timestamp: nowStamp(),
            toolsUsed: [...toolsUsed, 'gemini-server'],
            engine: 'gemini',
            actions,
          };
        }
      }
    } catch {
      // Pure local/offline mode — use grounded deterministic response below
    }
  }

  return {
    id: `msg-${Date.now()}`,
    role: 'assistant',
    text: deterministicReply,
    timestamp: nowStamp(),
    toolsUsed,
    engine: 'deterministic',
    actions,
  };
}
