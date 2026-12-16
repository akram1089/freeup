export type BuddyState =
  | "idle"
  | "listening"
  | "thinking"
  | "working"
  | "waiting"
  | "paused"
  | "error"
  | "done";

export interface ProviderSpec {
  name: string;
  vendor: string;
  keyAccount: string | null;
  defaultModel: string;
  keyHint: string;
}

export interface AppSettings {
  mode: "dry-run" | "background" | "drive" | "guide";
  brainUrl: string;
  provider: string;
  model: string;
  decider: string;
  liveProvider: string;
  driveConsent: boolean;
  confirmRisky: boolean;
  countdownS: number;
  showBuddy: boolean;
  followCursor: boolean;
  cursorSpeed: "slow" | "normal" | "fast";
  speed: number;
  drawingOn: boolean;
  drawingsVisible: boolean;
  letModelSeeFreeup: boolean;
  captureMode: "screen" | "app";
  privateApp: string;
  autoStartBrain: boolean;
  voiceLocal: boolean;
  micDeviceId?: number | null;
  sttModel: string;
  voiceLanguage: string;
  voiceOn: boolean;
  voiceEngine: "system" | "openai";
  voiceRate: number;
  talkShortcut: string;
  hubShortcut: string;
  onboarded: boolean;
  disclosureAccepted: string[];
  memoryEnabled: boolean;
  memoryText: string;
  appNotesEnabled: boolean;
  theme: "dark" | "light" | "system";
}

export interface StepRecord {
  id: string;
  line: string;
  text: string;
  status: "done" | "active" | "waiting" | "failed" | string;
  ok: boolean;
  via: string;
  see?: number | null;
  send?: number | null;
  think?: number | null;
  act?: number | null;
  app?: number | null;
  check?: number | null;
  waitedMs?: number | null;
}

export interface TaskRecord {
  id: string;
  run: string;
  title: string;
  state: "active" | "queued" | "done" | "stopped" | string;
  startedMs: number;
  endedMs?: number | null;
  mode: string;
  notes: string[];
  steps: StepRecord[];
  routineCandidate?: Record<string, unknown> | null;
}

export interface UiStatusSnapshot {
  status: "off" | "connecting" | "connected" | "unreachable";
  buddyState: BuddyState;
  label: string;
  detail: string | null;
  brainNote: string | null;
  sessionId: string | null;
  provider: string | null;
  decider: string | null;
  voiceLocal: boolean;
  live: boolean;
  liveDetail: string | null;
  listening: boolean;
  answer: string | null;
  lastError: string | null;
  currentTask: TaskRecord | null;
  history: TaskRecord[];
}

export interface SpeechModelInfo {
  id: string;
  name: string;
  size: string;
  note: string;
  recommended: boolean;
  installed: boolean;
}

export interface SpeechModelsStatus {
  runtimeAvailable: boolean;
  runtimeNote: string;
  models: SpeechModelInfo[];
}

export interface DisplayInfo {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  primary: boolean;
}

export interface SystemReadiness {
  capture_supported: boolean;
  uia_available: boolean;
  elevated: boolean;
  displays: DisplayInfo[];
  notes: string[];
}

export interface AudioInputDevice {
  id: number;
  name: string;
}

export interface MicTestReport {
  ok: boolean;
  deviceName: string;
  peak: number;
  bytes: number;
  error?: string | null;
}

export interface ReadinessReport {
  system: SystemReadiness;
  micAvailable: boolean;
  audioDevices: AudioInputDevice[];
}

export interface RunningApp {
  exe: string;
  title: string;
  pid: number;
}

export interface SavedRoutine {
  name: string;
  plan: Record<string, unknown>;
}

export interface AgentCliInfo {
  id: string;
  account: string;
  route: string;
  status: string;
}

export interface BootstrapPayload {
  settings: AppSettings;
  snapshot: UiStatusSnapshot;
  providers: ProviderSpec[];
  savedKeys: string[];
  allKeyAccounts: string[];
  speechModels: SpeechModelsStatus;
  readiness: ReadinessReport;
  runningApps: RunningApp[];
  appNotes: Record<string, string[]>;
  routines: SavedRoutine[];
  recipients: string[];
  disclosureCovered: boolean;
}

export interface OverlayStateEvent {
  state?: BuddyState;
  label?: string;
  error?: string;
  visible?: boolean;
  followCursor?: boolean;
}

export interface OverlayTargetEvent {
  x?: number;
  y?: number;
  state?: BuddyState;
  cmdId?: string;
  withdrawn?: boolean;
}

export interface OverlayDrawEvent {
  verb: string;
  args?: Record<string, unknown>;
  color?: string;
  ttlMs?: number;
}

export interface ConfirmRequestEvent {
  confirmId: string;
  cmdId?: string;
  summary: string;
  countdownS: number;
  target?: [number, number] | null;
}

export interface LiveTranscriptEvent {
  role: "user" | "agent" | string;
  text: string;
  final?: boolean;
}

export interface LiveActivityEvent {
  who: "user" | "agent" | string;
  active: boolean;
  interrupted?: boolean;
}
