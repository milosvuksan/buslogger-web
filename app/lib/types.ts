// Mirrors the app's shared models (shared/src/commonMain/.../model and cloud/CloudModels.kt).

export type Point = { label: string; value: number };

export type RideStationSelection = {
  stationId: string;
  nameSnapshot: string;
  stopCodeSnapshot?: string | null;
  platformSnapshot?: string | null;
  catalogVersion?: string | null;
  routeVariantId?: string | null;
  directionId?: string | null;
  sequence?: number | null;
};

export type EntryKind = "ride" | "sighting" | "unknown";

export type JournalEntry = {
  networkId?: string;
  mode?: string;
  operatorId?: string;
  vehicleId?: string;
  routeId?: string;
  serviceNumber?: string;
  entryKind?: EntryKind;
  id: string;
  garageNumber: string;
  lineNumber: string;
  lineTitle: string;
  busModel: string;
  busSize: string;
  dateOfSighting: string;
  timeOfSighting?: string;
  exitTime?: string;
  exitNextDay?: boolean;
  isOpen?: boolean;
  boardingStation?: RideStationSelection | null;
  exitStation?: RideStationSelection | null;
};

export type Journal = { networkId?: string; id: string; name: string; entries: JournalEntry[] };

export type LineOption = { mode?: string; routeId?: string; number: string; title: string };

export type Settings = { networkPreferences?: string; defaultJournalId: string | null; lineOptions: LineOption[]; busModels: string[] };

export type SyncMutation = {
  mutationId: string;
  entityType: "journal" | "entry" | "settings";
  entityId: string;
  operation: "upsert" | "delete";
  baseRevision: number;
  payload: Record<string, unknown>;
};

export type SyncChange = { cursor: number; entityType: string; entityId: string; action: string; revision: number; payload: Record<string, unknown> };

export type MutationResult = { duplicate?: boolean; revision?: number; conflict?: unknown; skipped?: string };

export type SyncResponse = { supportsNetworks?: boolean; supportsStationSelections?: boolean; supportsEntryKind?: boolean; supportsExitNextDay?: boolean; supportsOpenLogs?: boolean; cursor: number; hasMore: boolean; fullResync: boolean; changes: SyncChange[]; results: MutationResult[] };

export type SyncConflict = {
  id: string;
  entityType: string;
  entityId: string;
  baseRevision: number;
  localPayload: Record<string, unknown>;
  cloudPayload: Record<string, unknown>;
  sourceDeviceId: string;
  status: string;
};

export type JournalVersion = { id: string; journalId: string; version: number; reason: string; sourceDeviceId: string; created: string; snapshot: { entries?: unknown[] } };

export type CloudUser = { id: string; email: string; verified: boolean; display_name?: string; username?: string; bio?: string; is_public?: boolean };

export type Session = { token: string; record: CloudUser };

export type SyncState =
  | { kind: "disabled" }
  | { kind: "idle" }
  | { kind: "syncing" }
  | { kind: "error"; message: string }
  | { kind: "synced"; at: string };

export type PeriodKey = "today" | "week" | "month" | "all";

export type PeriodSummary = { logs: number; uniqueBuses: number; uniqueLines: number; activeSpotters: number };

export type LeaderboardRow = { username: string; displayName: string; logs: number; uniqueBuses: number; uniqueLines: number; currentStreak: number };

export type PublicLog = Omit<JournalEntry, "serviceNumber" | "boardingStation" | "exitStation" | "entryKind" | "timeOfSighting" | "exitTime" | "exitNextDay" | "isOpen"> & { username?: string; displayName?: string; created?: string };

export type ProfileSummary = {
  username: string;
  displayName: string;
  bio: string;
  totalLogs: number;
  uniqueBuses: number;
  uniqueLines: number;
  currentStreak: number;
  lastActive: string;
};

export type Breakdown = { topLines: Point[]; topModels: Point[]; topBuses: Point[]; sizes: Point[] };

export type Community = {
  generatedAt: string;
  periods: Record<PeriodKey, PeriodSummary>;
  leaderboards: Record<PeriodKey, LeaderboardRow[]>;
  breakdowns: Record<PeriodKey, Breakdown>;
  daily: Point[];
  feed: PublicLog[];
  items: ProfileSummary[];
};

export type PublicProfile = {
  username: string;
  displayName: string;
  bio: string;
  totalLogs: number;
  uniqueBuses: number;
  uniqueLines: number;
  currentStreak: number;
  repeatRatePercent: number;
  sizes?: Point[];
  singleBuses: number;
  doubleBuses: number;
  topLines: Point[];
  topModels: Point[];
  topBuses: Point[];
  garageRanges: Point[];
  weekdayActivity: Point[];
  monthlyActivity: Point[];
  daily: Point[];
  busiestMonthLabel: string;
  busiestMonthCount: number;
  longestGapDays: number;
  firstLog: string;
  recentLogs: PublicLog[];
};

export type PublicSettings = { publicNetworks?: string[]; username: string; displayName: string; bio: string; isPublic: boolean };
