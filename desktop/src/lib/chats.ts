import { invoke } from "@tauri-apps/api/core";

export interface Message {
  author: string;
  text: string;
}

export interface ChatSummary {
  key: string;
  id: string;
  profile: string;
  title: string;
  provider: string | null;
  archived: boolean;
  messageCount: number;
  preview: string;
  updatedAtMs: number;
  hasBuild: boolean;
}

export interface ChatListResult {
  rootDir: string;
  profiles: string[];
  chats: ChatSummary[];
}

export interface SchematicPlacement {
  id: string;
  name: string;
  origin: [number, number, number] | null;
  rotation: number | null;
  enabled: boolean | null;
}

export interface WorkspaceContext {
  dimension: string | null;
  mode: string | null;
  player: [number, number, number] | null;
  facing: string | null;
  canBuild: boolean | null;
  singleplayer: boolean | null;
  markCount: number;
  schematics: SchematicPlacement[];
}

export interface BuildBounds {
  width: number;
  height: number;
  depth: number;
}

export interface BuildManifest {
  label: string | null;
  blockCount: number | null;
  entityCount: number | null;
  bounds: BuildBounds | null;
  lintOk: boolean | null;
  lintErrors: number;
  lintWarnings: number;
}

export interface ChatDetail {
  summary: ChatSummary;
  workspacePath: string;
  messages: Message[];
  context: WorkspaceContext | null;
  manifest: BuildManifest | null;
  renderFiles: string[];
  trials: string[];
  schematics: string[];
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const PREVIEW_DETAIL: ChatDetail = {
  summary: {
    key: "Main/preview-demo",
    id: "preview-demo",
    profile: "Main",
    title: "Iron Farm Build and AFK Setup",
    provider: "Claude Code",
    archived: false,
    messageCount: 2,
    preview: "Exported out/build.litematic (12×24×12, 1,640 blocks) and verified iron golem spawn rates.",
    updatedAtMs: Date.now() - 1000 * 60 * 18,
    hasBuild: true,
  },
  workspacePath: "~/Library/Application Support/ModrinthApp/profiles/Main/minecraft-ai/preview-demo",
  messages: [
    {
      author: "You",
      text: "Design a compact iron farm I can build in survival layer by layer with Litematica.",
    },
    {
      author: "Claude Code",
      text: "Built a 12×24×12 iron farm in `out/build.litematic`.\n\n- **Spawn platform**: 9×9 water flush into a 3×3 lava blade chute\n- **Villager pods**: 3 beds + zombie scare cycle on a daylight toggle\n- **Collection**: Hopper line into a double chest at `Y = 63`\n\nRun `./mcai game preview` in-game to inspect the hologram before placing blocks.",
    },
  ],
  context: {
    dimension: "minecraft:overworld",
    mode: "survival",
    player: [-1066, 63, 1227],
    facing: "west",
    canBuild: false,
    singleplayer: false,
    markCount: 3,
    schematics: [
      {
        id: "preview-placement",
        name: "iron_farm",
        origin: [-1109, 63, 1254],
        rotation: 0,
        enabled: true,
      },
    ],
  },
  manifest: {
    label: "iron_farm_nether",
    blockCount: 1640,
    entityCount: 0,
    bounds: { width: 12, height: 24, depth: 12 },
    lintOk: true,
    lintErrors: 0,
    lintWarnings: 0,
  },
  renderFiles: [],
  trials: [],
  schematics: ["out/build.litematic"],
};

export async function listChats(): Promise<ChatListResult> {
  if (!isTauriRuntime()) {
    return {
      rootDir: "~/Library/Application Support/ModrinthApp/profiles",
      profiles: ["Main"],
      chats: [PREVIEW_DETAIL.summary],
    };
  }
  return invoke<ChatListResult>("list_chats");
}

export async function loadChat(profile: string, id: string): Promise<ChatDetail> {
  if (!isTauriRuntime()) {
    return PREVIEW_DETAIL;
  }
  return invoke<ChatDetail>("load_chat", { profile, id });
}

export async function readPreviewImage(
  profile: string,
  id: string,
  filename: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("Render previews require the Tauri desktop runtime.");
  }
  return invoke<string>("read_preview_image", { profile, id, filename });
}

export function formatRelativeTime(timestampMs: number): string {
  if (!timestampMs) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
  return new Date(timestampMs).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatDimension(dimension: string | null): string {
  if (!dimension) return "Unknown";
  switch (dimension) {
    case "minecraft:overworld":
      return "Overworld";
    case "minecraft:the_nether":
      return "Nether";
    case "minecraft:the_end":
      return "The End";
    default:
      return dimension.replace(/^minecraft:/, "");
  }
}

export function providerDotClass(provider: string | null): string {
  switch (provider) {
    case "Claude Code":
      return "bg-status-attention";
    case "Codex":
      return "bg-status-done";
    case "Antigravity":
      return "bg-status-working";
    default:
      return "bg-muted-foreground/45";
  }
}
