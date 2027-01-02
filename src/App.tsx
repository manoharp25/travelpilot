import { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Building2,
  CalendarDays,
  CheckCircle2,
  CloudRain,
  Compass,
  Cpu,
  Download,
  Globe,
  KeyRound,
  Map as MapIcon,
  MessageSquare,
  PlaneLanding,
  RotateCcw,
  Share2,
  Sparkles,
  TrainFront,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { DESTINATIONS, getDestinationById } from './data/destinations';
import { buildTripPlan } from './agent/planner';
import {
  addCustomActivityToDay,
  applyBackupSwap,
  insertPlaceIntoDay,
  moveSlotInDay,
  moveSlotToDay,
  reoptimizeAllDays,
  simulateRecoveryBranches,
} from './agent/disruptionEngine';
import { fetchDestinationWeather } from './agent/weather';
import { fetchLiveFxRates } from './agent/liveData';
import { formatMoney } from './agent/geo';
import { runTripCopilot } from './agent/chatAgent';
import { getSavedGeminiKey, saveGeminiKey } from './agent/llmClient';
import type {
  ChatActionButton,
  ChatMessage,
  DisruptionEvent,
  PlaceCandidate,
  RecoveryBranch,
  TripConstraints,
  TripDiff,
  TripState,
} from './types';
import { ItineraryMapView } from './components/ItineraryMapView';
import { BookingsView } from './components/BookingsView';
import { BudgetBackupsView } from './components/BudgetBackupsView';
import { AgentTraceView } from './components/AgentTraceView';
import { DiffPreviewModal } from './components/DiffPreviewModal';
import { CopilotPanel } from './components/CopilotPanel';
import { TripSetupModal } from './components/TripSetupModal';
import { AddActivityModal } from './components/AddActivityModal';
import { SettingsModal } from './components/SettingsModal';
import { ShareCardModal } from './components/ShareCardModal';

type TabId = 'itinerary' | 'bookings' | 'budget' | 'trace';

const STORAGE_TRIP_KEY = 'travelpilot_trip_state_v1';

function defaultStartDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  return d.toISOString().slice(0, 10);
}

function defaultConstraints(destinationId = 'kyoto'): TripConstraints {
  const dest = getDestinationById(destinationId);
  return {
    destinationId: dest.id,
    startDate: defaultStartDate(),
    durationDays: dest.id === 'kyoto' ? 4 : 3,
    travelers: 2,
    totalBudgetUSD: dest.id === 'jaipur' ? 680 : 1250,
    displayCurrency: dest.defaultCurrency,
    pace: 'balanced',
    interests: ['heritage', 'food', 'nature', 'art'],
    dietaryPreference: 'No restriction',
    mobilityNote: 'Comfortable walking',
    arrivalTime: '09:30',
    departureTime: '19:30',
    hotelId: dest.hotels[0].id,
  };
}

function loadInitialTrip(): TripState {
  try {
    const raw = localStorage.getItem(STORAGE_TRIP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TripState;
      if (parsed?.days?.length && parsed?.destination?.places?.length) {
        return parsed;
      }
    }
  } catch {
    // Fallback to clean fresh plan
  }
  return buildTripPlan(defaultConstraints('kyoto'));
}

export default function App() {
  const [trip, setTrip] = useState<TripState>(loadInitialTrip);
  const [history, setHistory] = useState<TripState[]>([]);
  const [activeTab, setActiveTab] = useState<TabId>('itinerary');
  const [activeDayNumber, setActiveDayNumber] = useState<number>(1);
  const [pendingBranches, setPendingBranches] = useState<RecoveryBranch[] | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [showAddActivity, setShowAddActivity] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showShareCard, setShowShareCard] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [geminiKey, setGeminiKey] = useState<string>(getSavedGeminiKey);
  const [toast, setToast] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [fxLiveDate, setFxLiveDate] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hi! I'm TravelPilot Copilot. I continuously reason over your live itinerary, opening hours, travel matrix, weather, and budget.\n\nPick a prompt above or ask me to stress-test a disruption.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      toolsUsed: ['state_sync'],
      engine: 'deterministic',
    },
  ]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3400);
  };

  // Persist trip to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TRIP_KEY, JSON.stringify(trip));
    } catch {
      // Ignore quota errors
    }
  }, [trip]);

  // Fetch live Frankfurter FX rates (zero API key) once on mount
  useEffect(() => {
    fetchLiveFxRates().then((res) => {
      if (res.updated && res.date) {
        setFxLiveDate(res.date);
      }
    });
  }, []);

  // Enrich with live Open-Meteo weather (zero API key) on destination change if not disrupted
  useEffect(() => {
    let cancelled = false;
    const hasDisruptionWx = trip.days.some((d) => d.weather.source === 'disruption');
    if (hasDisruptionWx || trip.days[0]?.weather.source === 'open-meteo') return;

    fetchDestinationWeather(trip.destination, trip.constraints.startDate, trip.constraints.durationDays).then(
      (wxDays) => {
        if (cancelled || wxDays[0]?.source !== 'open-meteo') return;
        setTrip((prev) => {
          if (prev.destination.id !== trip.destination.id) return prev;
          const next = buildTripPlan(prev.constraints, wxDays);
          return prev.disruptionsApplied.length > 0 ? prev : next;
        });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [trip.destination.id]);

  const switchDestination = async (destId: string) => {
    const c = defaultConstraints(destId);
    const dest = getDestinationById(destId);
    const fresh = buildTripPlan(c);
    setHistory([]);
    setTrip(fresh);
    setActiveDayNumber(1);
    setActiveTab('itinerary');
    showToast(`Built optimized ${dest.name} itinerary (${fresh.telemetry.savedDistanceKm} km saved)`);

    const wx = await fetchDestinationWeather(dest, c.startDate, c.durationDays);
    if (wx[0]?.source === 'open-meteo') {
      setTrip((prev) =>
        prev.destination.id === destId && prev.version === fresh.version ? buildTripPlan(c, wx) : prev
      );
    }
  };

  const handleRebuildConstraints = async (nextConstraints: TripConstraints) => {
    setShowSetup(false);
    setHistory((h) => [trip, ...h].slice(0, 8));
    const dest = getDestinationById(nextConstraints.destinationId);
    const wx = await fetchDestinationWeather(dest, nextConstraints.startDate, nextConstraints.durationDays);
    const rebuilt = buildTripPlan(nextConstraints, wx);
    setTrip(rebuilt);
    setActiveDayNumber(1);
    setActiveTab('itinerary');
    showToast(`Built live ${dest.name} plan · ${rebuilt.telemetry.savedDistanceKm} km saved`);
  };

  const handleTriggerDisruption = (event: DisruptionEvent) => {
    const branches = simulateRecoveryBranches(trip, event);
    setPendingBranches(branches);
  };

  const handleApplyDiff = (selectedDiff: TripDiff) => {
    setHistory((h) => [trip, ...h].slice(0, 8));
    setTrip(selectedDiff.afterTrip);
    const label = selectedDiff.event.label;
    setPendingBranches(null);
    showToast(`Applied "${label}" · Health ${selectedDiff.afterHealthScore}/100`);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const [prev, ...rest] = history;
    setTrip(prev);
    setHistory(rest);
    showToast('Reverted to previous itinerary version');
  };

  const handleSwapBackup = (slotId: string, backupPlaceId: string) => {
    setHistory((h) => [trip, ...h].slice(0, 8));
    const next = applyBackupSwap(trip, slotId, backupPlaceId);
    setTrip(next);
    showToast('Swapped to Plan B & re-audited route');
  };

  const handleMoveSlot = (dayNumber: number, fromIdx: number, toIdx: number) => {
    setHistory((h) => [trip, ...h].slice(0, 8));
    const next = moveSlotInDay(trip, dayNumber, fromIdx, toIdx);
    setTrip(next);
    showToast(`Reordered Day ${dayNumber} · Route & conflicts updated`);
  };

  const handleMoveSlotToDay = (slotId: string, targetDayNumber: number) => {
    setHistory((h) => [trip, ...h].slice(0, 8));
    const next = moveSlotToDay(trip, slotId, targetDayNumber);
    setTrip(next);
    setActiveDayNumber(targetDayNumber);
    showToast(`Moved stop to Day ${targetDayNumber} & re-optimized both days`);
  };

  const handleAddCustomActivity = (place: PlaceCandidate, dayNumber: number) => {
    setShowAddActivity(false);
    setHistory((h) => [trip, ...h].slice(0, 8));
    const next = addCustomActivityToDay(trip, place, dayNumber);
    setTrip(next);
    setActiveDayNumber(dayNumber);
    showToast(`Inserted "${place.name}" into Day ${dayNumber} & optimized`);
  };

  const handleReoptimize = () => {
    setHistory((h) => [trip, ...h].slice(0, 8));
    const next = reoptimizeAllDays(trip);
    setTrip(next);
    showToast(`2-opt optimization complete (${next.telemetry.totalDistanceKm} km total)`);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(trip, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `travelpilot-${trip.destination.id}-itinerary.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported trip JSON snapshot');
  };

  const handleSendChat = async (text: string) => {
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatLoading(true);
    const reply = await runTripCopilot(text, trip, activeDayNumber, geminiKey);
    setMessages((prev) => [...prev, reply]);
    setChatLoading(false);
  };

  const handleChatAction = (action: ChatActionButton) => {
    if (action.kind === 'jump_day') {
      const d = Number(action.payload.dayNumber) || 1;
      setActiveDayNumber(d);
      setActiveTab('itinerary');
      setCopilotOpen(false);
    } else if (action.kind === 'insert_place') {
      const placeId = String(action.payload.placeId);
      const dayNumber = Number(action.payload.dayNumber) || activeDayNumber;
      setHistory((h) => [trip, ...h].slice(0, 8));
      const updated = insertPlaceIntoDay(trip, placeId, dayNumber);
      setTrip(updated);
      setActiveDayNumber(dayNumber);
      setActiveTab('itinerary');
      showToast(`Inserted activity into Day ${dayNumber} & re-optimized`);
    } else if (action.kind === 'optimize') {
      handleReoptimize();
    } else if (action.kind === 'preview_disruption') {
      handleTriggerDisruption(action.payload as unknown as DisruptionEvent);
      setCopilotOpen(false);
    }
  };

  const cur = trip.constraints.displayCurrency;
  const overBudget = trip.totalEstimatedCostUSD > trip.constraints.totalBudgetUSD;
  const healthClass =
    trip.telemetry.healthScore >= 85 ? '' : trip.telemetry.healthScore >= 65 ? 'warn' : 'crit';
  const activeWx = trip.days[Math.min(activeDayNumber - 1, trip.days.length - 1)]?.weather;
  const isCustomCity = !DESTINATIONS.some((d) => d.id === trip.destination.id);
  const heroSrc = isCustomCity
    ? trip.destination.heroImage
    : getDestinationById(trip.destination.id).heroImage;

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <Compass size={19} />
            </div>
            <div>
              <div className="brand-name">TravelPilot</div>
              <div className="brand-sub">Agentic Trip &amp; Disruption Manager</div>
            </div>
          </div>

          <div className="topbar-center" role="group" aria-label="Sample destinations">
            {DESTINATIONS.map((d) => (
              <button
                key={d.id}
                id={`dest-btn-${d.id}`}
                className={`dest-pill ${trip.destination.id === d.id ? 'active' : ''}`}
                onClick={() => switchDestination(d.id)}
              >
                {d.name}
              </button>
            ))}
            {isCustomCity && (
              <button className="dest-pill active" onClick={() => setShowSetup(true)}>
                {trip.destination.name} (Live)
              </button>
            )}
          </div>

          <div className="topbar-actions">
            {history.length > 0 && (
              <button className="btn btn-subtle btn-sm" onClick={handleUndo} title="Undo last change">
                <RotateCcw size={13} />
                Undo
              </button>
            )}
            <button
              id="open-settings-btn"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowSettings(true)}
              title="Free AI Engine Settings"
            >
              <KeyRound size={13} color={geminiKey ? '#0c7457' : '#4f5966'} />
              {geminiKey ? 'Gemini Live' : 'Zero-Key'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowShareCard(true)}>
              <Share2 size={13} />
              Share Card
            </button>
            <button className="btn btn-ghost btn-sm" onClick={handleExportJson} title="Export JSON">
              <Download size={13} />
            </button>
            <button
              id="edit-constraints-btn"
              className="btn btn-dark btn-sm"
              onClick={() => setShowSetup(true)}
            >
              <Globe size={13} />
              Plan Any City
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">
        {/* Editorial Destination Hero + Core Telemetry */}
        <section
          className="hero-strip"
          style={{
            background: 'linear-gradient(135deg, #1b2838 0%, #0f4c81 60%, #0c7457 100%)',
          }}
        >
          {heroSrc && (
            <img
              key={trip.destination.id}
              src={heroSrc}
              alt={`${trip.destination.name}, ${trip.destination.country}`}
              className="hero-bg"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          )}
          <div className="hero-scrim" />
          <div className="hero-content">
            <div>
              <div className="hero-eyebrow">
                {trip.destination.regionLabel} · {trip.destination.country} · Trip v{trip.version}
                {fxLiveDate ? ` · Live FX` : ''}
                {isCustomCity ? ' · Live Wikipedia + Open-Meteo' : ''}
              </div>
              <h1 className="hero-title">{trip.destination.name}</h1>
              <div className="hero-meta">
                <span className="hero-meta-item">
                  <CalendarDays size={14} />
                  {trip.constraints.durationDays} days · from {trip.constraints.startDate}
                </span>
                <span className="hero-meta-item">
                  <Users size={14} />
                  {trip.constraints.travelers} traveler{trip.constraints.travelers > 1 ? 's' : ''}
                </span>
                <span className="hero-meta-item">
                  <Building2 size={14} />
                  {trip.hotel.name}
                </span>
              </div>
            </div>

            <div className="hero-kpis">
              <div className="kpi-glass">
                <div className="kpi-label">Est. Cost</div>
                <div className="kpi-val">{formatMoney(trip.totalEstimatedCostUSD, cur, true)}</div>
                <div className="kpi-sub">
                  {overBudget ? 'Over' : 'Cap'} {formatMoney(trip.constraints.totalBudgetUSD, cur, true)}
                </div>
              </div>
              <div className="kpi-glass">
                <div className="kpi-label">Route Loop</div>
                <div className="kpi-val">{trip.telemetry.totalDistanceKm} km</div>
                <div className="kpi-sub">Saved {trip.telemetry.savedDistanceKm} km</div>
              </div>
              <div className="kpi-glass">
                <div className="kpi-label">Health</div>
                <div className="kpi-val">{trip.telemetry.healthScore}/100</div>
                <div className="kpi-sub">{trip.conflicts.length} alert(s)</div>
              </div>
              <div className="kpi-glass">
                <div className="kpi-label">Day {activeDayNumber} Wx</div>
                <div className="kpi-val">{activeWx ? `${activeWx.tempHighC}°C` : '--'}</div>
                <div className="kpi-sub">
                  {activeWx?.label ?? 'Mild'} ({activeWx?.source === 'open-meteo' ? 'Live' : 'Sim'})
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Signature One-Click Disruption Lab ("Break My Trip") */}
        <section className="disruption-bar" aria-label="Disruption Simulator">
          <div className="disruption-label">
            <div className="disruption-icon">
              <Zap size={16} />
            </div>
            <div>
              <div className="disruption-title">Live Disruption Lab</div>
              <div className="disruption-desc">
                Trigger chaos &amp; compare 3 recovery branches (Balanced · Budget-First · All-Indoor).
              </div>
            </div>
          </div>
          <div className="disruption-pills">
            <button
              id="sim-flight-delay"
              className="sim-btn"
              onClick={() =>
                handleTriggerDisruption({
                  kind: 'flight_delay',
                  delayHours: 3,
                  label: 'Flight Delayed +3h',
                  description:
                    'Inbound arrival shifts 3 hours later. Cascades transfer pickup, Day 1 timings, and closing-time guards.',
                })
              }
            >
              <PlaneLanding size={13} />
              Delay Flight +3h
            </button>
            <button
              id="sim-rainstorm"
              className="sim-btn"
              onClick={() =>
                handleTriggerDisruption({
                  kind: 'rainstorm',
                  dayNumber: activeDayNumber,
                  label: `Rainstorm (Day ${activeDayNumber})`,
                  description: `Heavy rainstorm forecast (92%) hits Day ${activeDayNumber}. Swaps exposed outdoor stops to indoor backups.`,
                })
              }
            >
              <CloudRain size={13} />
              Heavy Rainstorm
            </button>
            <button
              id="sim-venue-closed"
              className="sim-btn"
              onClick={() =>
                handleTriggerDisruption({
                  kind: 'venue_closed',
                  dayNumber: activeDayNumber,
                  label: `Top Venue Closed (Day ${activeDayNumber})`,
                  description:
                    'Primary Day attraction closes unexpectedly. Matches an open, nearby alternative and re-optimizes order.',
                })
              }
            >
              <Ban size={13} />
              Venue Closed
            </button>
            <button
              id="sim-budget-cut"
              className="sim-btn"
              onClick={() =>
                handleTriggerDisruption({
                  kind: 'budget_cut',
                  budgetCutPct: 20,
                  label: 'Budget Cut -20%',
                  description:
                    'Tightens total trip budget cap by 20% and swaps highest-cost activities for free/low-cost stops.',
                })
              }
            >
              <Wallet size={13} />
              Cut Budget -20%
            </button>
            <button
              id="sim-transit-strike"
              className="sim-btn"
              onClick={() =>
                handleTriggerDisruption({
                  kind: 'transit_strike',
                  label: 'Transit Strike',
                  description:
                    'Public transit goes offline. Reroutes legs >1.25 km to rideshare estimates and tightens walkable loops.',
                })
              }
            >
              <TrainFront size={13} />
              Transit Strike
            </button>
          </div>
        </section>

        {/* Workspace Navigation Tabs */}
        <nav className="view-nav" aria-label="Dashboard sections">
          <div className="tabs-row">
            <button
              id="tab-itinerary"
              className={`tab-btn ${activeTab === 'itinerary' ? 'active' : ''}`}
              onClick={() => setActiveTab('itinerary')}
            >
              <MapIcon size={15} />
              Itinerary &amp; Map
            </button>
            <button
              id="tab-bookings"
              className={`tab-btn ${activeTab === 'bookings' ? 'active' : ''}`}
              onClick={() => setActiveTab('bookings')}
            >
              <Building2 size={15} />
              Bookings &amp; Transit
              <span className="count-badge">{trip.bookings.length}</span>
            </button>
            <button
              id="tab-budget"
              className={`tab-btn ${activeTab === 'budget' ? 'active' : ''}`}
              onClick={() => setActiveTab('budget')}
            >
              <Wallet size={15} />
              Budget &amp; Backups
            </button>
            <button
              id="tab-trace"
              className={`tab-btn ${activeTab === 'trace' ? 'active' : ''}`}
              onClick={() => setActiveTab('trace')}
            >
              <Cpu size={15} />
              Agent Trace
              <span className="count-badge">{trip.trace.length}</span>
            </button>
          </div>

          <div className="nav-right">
            {trip.disruptionsApplied.length > 0 && (
              <span className="tag swapped">
                Adapted: {trip.disruptionsApplied.length} event(s)
              </span>
            )}
            <span className={`health-chip ${healthClass}`}>
              <Activity size={13} />
              {trip.conflicts.length === 0
                ? 'Schedule Clear'
                : `${trip.conflicts.length} Conflict Alert(s)`}
            </span>
          </div>
        </nav>

        {/* Active View */}
        {activeTab === 'itinerary' && (
          <ItineraryMapView
            trip={trip}
            activeDayNumber={activeDayNumber}
            onSelectDay={setActiveDayNumber}
            onSwapBackup={handleSwapBackup}
            onTriggerDisruption={handleTriggerDisruption}
            onReoptimize={handleReoptimize}
            onMoveSlot={handleMoveSlot}
            onMoveSlotToDay={handleMoveSlotToDay}
            onOpenAddActivity={() => setShowAddActivity(true)}
          />
        )}
        {activeTab === 'bookings' && (
          <BookingsView trip={trip} onTriggerDisruption={handleTriggerDisruption} />
        )}
        {activeTab === 'budget' && (
          <BudgetBackupsView trip={trip} onSwapBackup={handleSwapBackup} />
        )}
        {activeTab === 'trace' && <AgentTraceView trip={trip} />}
      </main>

      {/* Floating Copilot Trigger */}
      {!copilotOpen && (
        <button
          id="open-copilot-fab"
          className="copilot-fab"
          onClick={() => setCopilotOpen(true)}
        >
          <Sparkles size={16} />
          Ask Copilot
          <MessageSquare size={14} style={{ opacity: 0.7 }} />
        </button>
      )}

      {/* Slide-Over Copilot */}
      <CopilotPanel
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        messages={messages}
        loading={chatLoading}
        hasGeminiKey={Boolean(geminiKey)}
        onSend={handleSendChat}
        onAction={handleChatAction}
      />

      {/* Modals */}
      {pendingBranches && (
        <DiffPreviewModal
          branches={pendingBranches}
          onApply={handleApplyDiff}
          onDiscard={() => setPendingBranches(null)}
        />
      )}
      {showSetup && (
        <TripSetupModal
          initial={trip.constraints}
          onSave={handleRebuildConstraints}
          onClose={() => setShowSetup(false)}
        />
      )}
      {showAddActivity && (
        <AddActivityModal
          trip={trip}
          activeDayNumber={activeDayNumber}
          onAdd={handleAddCustomActivity}
          onClose={() => setShowAddActivity(false)}
        />
      )}
      {showSettings && (
        <SettingsModal
          initialKey={geminiKey}
          onSaveKey={(k) => {
            saveGeminiKey(k);
            setGeminiKey(k);
            showToast(k ? 'Gemini 2.5 Flash Live enabled' : 'Switched to Zero-Key Agent Mode');
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showShareCard && <ShareCardModal trip={trip} onClose={() => setShowShareCard(false)} />}

      {/* Toast */}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={15} color="#34d399" />
          {toast}
        </div>
      )}
    </div>
  );
}
