export type ArmId =
  | "no-tools"
  | "litemapy"
  | "litemapy-full"
  | "mcschematic"
  | "mcschematic-full"
  | "rcon-mcp"
  | "mcai-blind"
  | "mcai-static"
  | "mcai-full";
export type TaskId = "sugarcane" | "castle" | "piston-door" | "windmill";
export type RunnerId = "agy" | "claude";

export const ALL_ARMS: ArmId[] = [
  "no-tools",
  "litemapy",
  "litemapy-full",
  "mcschematic",
  "mcschematic-full",
  "rcon-mcp",
  "mcai-blind",
  "mcai-static",
  "mcai-full",
];
export const ALL_TASKS: TaskId[] = ["sugarcane", "castle", "piston-door", "windmill"];

export interface BenchOptions {
  outDir: string;
  arms: ArmId[];
  tasks: TaskId[];
  runner: RunnerId;
  model: string;
  timeoutSec: number;
  noTimeLimit?: boolean;
  customPrompt?: string;
  jar?: string;
  assetsDir?: string;
  sprintTicks?: number;
  randomTickSpeed?: number;
}

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  costUsd: number | null;
  numTurns: number;
  durationSec: number;
  timedOut: boolean;
  status: string;
  toolCounts: Record<string, number>;
}

export interface SugarcaneScore {
  artifactFound: string | null;
  blockCount: number;
  uniqueBlocks: number;
  entityCount: number;
  size: [number, number, number];
  fits16x16x16: boolean;
  lintErrors: number;
  lintWarnings: number;
  harvestedTotal: number;
  initialStored: number;
  inContainers: number;
  inEntities: number;
  looseInside: number;
  looseOutside: number;
  efficiencyPct: number;
  renderPath: string | null;
  error?: string;
}

export interface VisualScore {
  artifactFound: string | null;
  blockCount: number;
  uniqueBlocks: number;
  entityCount: number;
  size: [number, number, number];
  lintErrors: number;
  lintWarnings: number;
  exteriorRenderPath: string | null;
  cutawayRenderPath: string | null;
  error?: string;
}

export interface PistonDoorScore {
  artifactFound: string | null;
  blockCount: number;
  size: [number, number, number];
  lintErrors: number;
  lintWarnings: number;
  leverFound: boolean;
  blocksChanged: number;
  door2x2Toggled: boolean;
  cleanRoundTrip: boolean;
  state0RenderPath: string | null;
  state1RenderPath: string | null;
  error?: string;
}

export interface ArmResult {
  task: TaskId;
  arm: ArmId;
  workDir: string;
  transcriptPath: string;
  usage: UsageSummary;
  sugarcane?: SugarcaneScore;
  castle?: VisualScore;
  pistonDoor?: PistonDoorScore;
  windmill?: VisualScore;
}
