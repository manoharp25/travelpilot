export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'JPY';

export type InterestTag =
  | 'heritage'
  | 'food'
  | 'nature'
  | 'art'
  | 'markets'
  | 'nightlife'
  | 'wellness'
  | 'family'
  | 'views';

export type PaceLevel = 'relaxed' | 'balanced' | 'packed';

export type ActivityCategory =
  | 'sightseeing'
  | 'culture'
  | 'dining'
  | 'nature'
  | 'market'
  | 'museum'
  | 'experience'
  | 'transit';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PlaceCandidate {
  id: string;
  name: string;
  neighborhood: string;
  category: ActivityCategory;
  description: string;
  coords: LatLng;
  openHour: string; // "09:00"
  closeHour: string; // "17:30"
  closedDays: number[]; // 0=Sun .. 6=Sat
  durationMin: number;
  costUSD: number;
  indoor: boolean;
  weatherSensitive: boolean;
  priority: 1 | 2 | 3; // 1 = must-see, 2 = strong, 3 = nice-to-have
  tags: InterestTag[];
  bestTime: 'morning' | 'afternoon' | 'evening' | 'any';
  bookingRequired: boolean;
  tips: string;
  backupForCategories?: ActivityCategory[];
}

export interface HotelOption {
  id: string;
  name: string;
  neighborhood: string;
  coords: LatLng;
  nightlyUSD: number;
  tier: 'budget' | 'comfort' | 'boutique';
  rating: number;
  checkInTime: string;
  checkOutTime: string;
}

export interface TransitHub {
  id: string;
  name: string;
  code: string;
  type: 'airport' | 'rail';
  coords: LatLng;
  transferToCenterMin: number;
  transferUSD: number;
}

export interface DestinationCatalog {
  id: string;
  name: string;
  country: string;
  regionLabel: string;
  heroImage: string;
  tagline: string;
  defaultCurrency: CurrencyCode;
  center: LatLng;
  defaultZoom: number;
  timezoneLabel: string;
  hub: TransitHub;
  hotels: HotelOption[];
  places: PlaceCandidate[];
  typicalTempC: number;
  seasonalNote: string;
  avgMealUSD: number;
  transitBaseUSD: number;
}

export interface TripConstraints {
  destinationId: string;
  customDestinationName?: string;
  startDate: string; // YYYY-MM-DD
  durationDays: number; // 2..6
  travelers: number;
  totalBudgetUSD: number; // stored canonically in USD, displayed in currency
  displayCurrency: CurrencyCode;
  pace: PaceLevel;
  interests: InterestTag[];
  dietaryPreference: string;
  mobilityNote: string;
  arrivalTime: string; // "10:00"
  departureTime: string; // "19:30"
  hotelId: string;
}

export interface ScheduledActivity {
  slotId: string;
  place: PlaceCandidate;
  startTime: string; // "09:30"
  endTime: string; // "11:00"
  locked: boolean; // fixed booking time
  status: 'planned' | 'booked' | 'at_risk' | 'cancelled' | 'swapped';
  notes?: string;
  backupPlaceId?: string;
  travelFromPrevMin: number;
  travelFromPrevKm: number;
  travelModeFromPrev: 'walk' | 'transit' | 'cab' | 'none';
  travelCostUSD: number;
  estimatedTotalCostUSD: number; // per group (costUSD * travelers + travel)
}

export interface WeatherDay {
  date: string;
  condition: 'sunny' | 'partly_cloudy' | 'cloudy' | 'rain' | 'storm' | 'heatwave';
  label: string;
  tempHighC: number;
  tempLowC: number;
  precipProb: number;
  source: 'open-meteo' | 'simulated' | 'disruption';
}

export interface DayPlan {
  dayNumber: number;
  date: string;
  title: string;
  neighborhoodFocus: string;
  weather: WeatherDay;
  activities: ScheduledActivity[];
  dayCostUSD: number;
  dayDistanceKm: number;
  dayTravelMin: number;
  unoptimizedDistanceKm: number;
  unoptimizedTravelMin: number;
}

export interface BookingItem {
  id: string;
  type: 'flight_in' | 'flight_out' | 'hotel' | 'transfer' | 'ticket';
  title: string;
  provider: string;
  reference: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  costUSD: number;
  status: 'confirmed' | 'delayed' | 'cancelled' | 'at_risk';
  relatedSlotId?: string;
  notes?: string;
}

export type ConflictSeverity = 'critical' | 'warning' | 'info';
export type ConflictType =
  | 'time_overlap'
  | 'tight_transfer'
  | 'closed_hours'
  | 'closed_day'
  | 'weather_exposure'
  | 'budget_overrun'
  | 'cancelled_booking'
  | 'transit_disruption';

export interface ScheduleConflict {
  id: string;
  type: ConflictType;
  severity: ConflictSeverity;
  dayNumber: number;
  slotId?: string;
  title: string;
  detail: string;
  suggestedFix: string;
}

export interface OptimizationTelemetry {
  totalDistanceKm: number;
  unoptimizedDistanceKm: number;
  savedDistanceKm: number;
  totalTravelMin: number;
  unoptimizedTravelMin: number;
  savedTravelMin: number;
  healthScore: number; // 0..100
  indoorBackupCoveragePct: number;
  transitCostUSD: number;
}

export interface AgentTraceStep {
  id: string;
  timestamp: string;
  agent:
    | 'ConstraintParser'
    | 'WeatherSentinel'
    | 'GeoClusterer'
    | 'RouteOptimizer'
    | 'HoursAuditor'
    | 'DisruptionSolver'
    | 'BackupMatcher'
    | 'BudgetReconciler'
    | 'CopilotTool';
  status: 'done' | 'warning' | 'fixed';
  durationMs: number;
  title: string;
  detail: string;
}

export interface TripState {
  id: string;
  constraints: TripConstraints;
  destination: DestinationCatalog;
  hotel: HotelOption;
  days: DayPlan[];
  bookings: BookingItem[];
  conflicts: ScheduleConflict[];
  telemetry: OptimizationTelemetry;
  totalEstimatedCostUSD: number;
  accommodationCostUSD: number;
  transportCostUSD: number;
  activitiesCostUSD: number;
  diningCostUSD: number;
  trace: AgentTraceStep[];
  lastUpdated: string;
  disruptionsApplied: string[];
  version: number;
}

export type DisruptionKind =
  | 'flight_delay'
  | 'rainstorm'
  | 'venue_closed'
  | 'budget_cut'
  | 'transit_strike'
  | 'cancel_slot';

export interface DisruptionEvent {
  kind: DisruptionKind;
  dayNumber?: number;
  slotId?: string;
  delayHours?: number;
  budgetCutPct?: number;
  label: string;
  description: string;
}

export interface DiffChange {
  id: string;
  kind: 'shifted' | 'swapped' | 'removed' | 'rerouted' | 'booking_updated' | 'weather_alert';
  dayNumber: number;
  title: string;
  before: string;
  after: string;
  reason: string;
}

export interface TripDiff {
  event: DisruptionEvent;
  beforeTrip: TripState;
  afterTrip: TripState;
  detectedConflicts: ScheduleConflict[];
  resolvedConflictCount: number;
  changes: DiffChange[];
  deltaCostUSD: number;
  deltaDistanceKm: number;
  deltaTravelMin: number;
  beforeHealthScore: number;
  afterHealthScore: number;
  summaryHeadline: string;
  reasoningSteps: AgentTraceStep[];
}

export interface RecoveryBranch {
  id: 'balanced' | 'budget' | 'indoor';
  label: string;
  subtitle: string;
  diff: TripDiff;
}

export interface ChatActionButton {
  label: string;
  kind: 'preview_disruption' | 'insert_place' | 'swap_backup' | 'optimize' | 'jump_day';
  payload: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  toolsUsed?: string[];
  engine?: 'gemini' | 'deterministic';
  actions?: ChatActionButton[];
}
