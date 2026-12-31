// Renderer-side API. In Electron this is window.forge (preload). When opened
// in a plain browser (preview/dev), a mock backed by the same engine is used.
import type { Account, Build } from "../engine/types";
import type { ArtifactInfo } from "../engine/dictionary";

export interface Settings {
  capture: {
    pythonPath: string; ports: number[]; decoderUrl: string; autoSync: boolean; minBytes: number; idleMs: number;
    iface: string; minEnhance: number; minStars: number; autoOffMinutes: number; minAutoIntervalSec: number;
  };
  penDefense: number; enemySpeed: [number, number]; speedRng: number;
  /** Speed gap between turn-order steps on Hunt and Labyrinth teams (0 = off). */
  pveSpeedGap?: number;
  /** Gear & Upgrade ROI: tier thresholds and forecast type, kept between sessions. */
  roiTiers?: { S: number; A: number; B: number };
  roiFocus?: string;
  /** Guild War defense teams the player has set. */
  gwDefTeams?: import("../engine/defenseTeams").DefenseTeam[];
  /** Account-Wide Optimizer "Use sets" (default on). */
  accountUseSets?: boolean;
  /** Account-Wide and Hero Optimizer: solve with recommended artifacts (default on). */
  useRecArtifacts?: boolean;
}

export interface InitData {
  version: string; workers: number; platform: string; killedPrior?: string[]; runtime?: { electron: string; chrome: string; node: string }; settings: Settings; account: Account | null;
  gameData: { herodata: Record<string, any>; tags: Record<string, string[]>; imprints?: Record<string, any>; /** Keyed by artifact name. */ artifacts?: Record<string, import("../engine/artifact").ArtifactBase>; artifactInfo?: Record<string, ArtifactInfo>; source: string; heroCount: number };
  capture: { state: string; error: string | null };
}

export interface ForgeApi {
  init(): Promise<InitData>;
  setSettings(s: Partial<Settings>): Promise<Settings>;
  importFile(): Promise<any>;
  importText(text: string): Promise<any>;
  exportFile(): Promise<string | null>;
  updateHero(a: { heroId: string; bonuses?: any; dataKey?: string; imprint?: import("../engine/imprint").HeroImprint | null; artifact?: import("../engine/artifact").HeroArtifact | null; team?: import("../engine/teamImprint").HeroTeamSetup | null }): Promise<any>;
  applyBuilds(b: Build[]): Promise<any>;
  /** Removes the item from E7 Forge (not from the game) and unequips it. */
  deleteItem(a: { itemId: string }): Promise<boolean>;
  /** Shows last-sync-sample.json in the file manager; false if no sync has run yet. */
  showSyncSample(): Promise<boolean>;
  updateItem(a: { itemId: string; enhance?: number; substats?: import("../engine/types").Substat[]; level?: number; mainValue?: number }): Promise<import("../engine/types").Item | null>;
  addHero(name: string): Promise<any>;
  snapshots(): Promise<any[]>;
  restoreSnapshot(id: number): Promise<boolean>;
  captureDiagnostics(): Promise<any>;
  installScapy(): Promise<{ ok: boolean; output: string }>;
  captureStart(): Promise<string>;
  captureStop(): Promise<string>;
  captureSync(): Promise<boolean>;
  optimize(p: any): Promise<any>;
  optimizeAccount(p: any): Promise<any>;
  recommend(p: any): Promise<any>;
  teams(p: any): Promise<any>;
  planTeam(p: any): Promise<any>;
  upgradeQueue(p: any): Promise<any>;
  counters(p: any): Promise<any>;
  warPlan(p: any): Promise<any>;
  warGear(p: any): Promise<any>;
  gwResults(): Promise<any[]>;
  gwLog(r: any): Promise<any[]>;
  meta(p?: { refresh?: boolean }): Promise<MetaBundle>;
  community(p: { hero: string; refresh?: boolean }): Promise<{ fetchedAt: string; builds: any[]; cached: boolean; stale?: boolean }>;
  updateData(): Promise<any>;
  refreshTags(names: string[]): Promise<Record<string, string[]>>;
  openExternal(url: string): Promise<void>;
  on(channel: string, cb: (p: any) => void): () => void;
}

declare global { interface Window { forge?: ForgeApi } }

let apiPromise: Promise<ForgeApi> | null = null;
export interface MetaBundle {
  tiers: import("../engine/meta").TierFile;
  presets: any;
  campingTopics: import("../engine/camping").TopicRow[];
  rta: import("../engine/meta").RtaMeta | null;
  camping: { fetchedAt: string; heroes: Record<string, import("../engine/camping").HeroCamp> } | null;
  analyzer: import("../engine/e7analyzer").AnalyzerSnapshot | null;
  week: import("../engine/metaHistory").MetaSnapshot | null;
  errors: string[];
}

export function getApi(): Promise<ForgeApi> {
  if (!apiPromise) apiPromise = window.forge ? Promise.resolve(window.forge) : import("./mockApi").then((m) => m.createMockApi());
  return apiPromise;
}
