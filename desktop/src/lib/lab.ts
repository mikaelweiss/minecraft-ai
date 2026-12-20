import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type ToolId = "claude" | "codex" | "antigravity";

export interface ModelChoice {
  model: string;
  effort: string;
}

export interface LabSettings {
  defaultTool: ToolId;
  choices: Partial<Record<ToolId, ModelChoice>>;
}

export interface ModelInfo {
  id: string;
  label: string;
  efforts: string[];
}

export interface ChatSummary {
  id: string;
  title: string;
  named: boolean;
  tool: ToolId;
  model: string;
  effort: string;
  archived: boolean;
  createdAt: number;
  activityAt: number;
  port: number;
  rconPort: number;
  messageCount: number;
  hasBuild: boolean;
  busy: boolean;
  worldState: string;
}

export interface LabState {
  chats: ChatSummary[];
  installedTools: ToolId[];
  settings: LabSettings;
}

export interface MessageItem {
  type: "text" | "tool";
  text?: string;
  id?: string;
  kind?: string;
  label?: string;
  detail?: string;
  state?: "running" | "done" | "failed" | string;
  exitCode?: number | null;
  output?: string;
}

export interface Message {
  author: string;
  text: string;
  items?: MessageItem[];
}

export interface TodoItem {
  text: string;
  status: "pending" | "in_progress" | "completed" | string;
}

export interface LiveTurnSnapshot {
  chatId: string;
  busy: boolean;
  stopping: boolean;
  status: string;
  activity: string;
  items: MessageItem[];
  todos: TodoItem[];
}

export interface WorldStatus {
  chatId: string;
  state: "stopped" | "starting" | "running" | string;
  port: number;
  rconPort: number;
  pid: number | null;
  tickInfo: string | null;
  players: string | null;
  error: string | null;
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

export interface RenderFile {
  name: string;
  modifiedMs: number;
  size: number;
}

export interface RendersSnapshot {
  chatId: string;
  renderFiles: RenderFile[];
  manifest: BuildManifest | null;
  trials: string[];
  schematics: string[];
}

export interface ChatDetail {
  summary: ChatSummary;
  workspacePath: string;
  simPath: string;
  messages: Message[];
  liveTurn: LiveTurnSnapshot | null;
  world: WorldStatus;
  manifest: BuildManifest | null;
  renderFiles: RenderFile[];
  trials: string[];
  schematics: string[];
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getLabState(): Promise<LabState> {
  if (!isTauriRuntime()) {
    return {
      chats: [],
      installedTools: ["antigravity", "claude", "codex"],
      settings: { defaultTool: "antigravity", choices: {} },
    };
  }
  return invoke<LabState>("get_lab_state");
}

export async function createChat(params?: {
  tool?: ToolId;
  model?: string;
  effort?: string;
}): Promise<ChatDetail> {
  return invoke<ChatDetail>("create_chat", {
    tool: params?.tool ?? null,
    model: params?.model ?? null,
    effort: params?.effort ?? null,
  });
}

export async function loadChat(id: string): Promise<ChatDetail> {
  return invoke<ChatDetail>("load_chat", { id });
}

export async function renameChat(id: string, title: string): Promise<ChatSummary> {
  return invoke<ChatSummary>("rename_chat", { id, title });
}

export async function setArchived(id: string, archived: boolean): Promise<ChatSummary> {
  return invoke<ChatSummary>("set_archived", { id, archived });
}

export async function setChatConfig(params: {
  id: string;
  tool?: ToolId;
  model?: string;
  effort?: string;
}): Promise<ChatSummary> {
  return invoke<ChatSummary>("set_chat_config", {
    id: params.id,
    tool: params.tool ?? null,
    model: params.model ?? null,
    effort: params.effort ?? null,
  });
}

export async function listModels(tool: ToolId): Promise<ModelInfo[]> {
  if (!isTauriRuntime()) return [];
  return invoke<ModelInfo[]>("list_models", { tool });
}

export async function sendMessage(id: string, text: string): Promise<void> {
  return invoke<void>("send_message", { id, text });
}

export async function stopTurn(id: string): Promise<void> {
  return invoke<void>("stop_turn", { id });
}

export async function getWorldStatus(id: string): Promise<WorldStatus> {
  return invoke<WorldStatus>("get_world_status", { id });
}

export async function startWorld(id: string): Promise<WorldStatus> {
  return invoke<WorldStatus>("start_world", { id });
}

export async function stopWorld(id: string): Promise<WorldStatus> {
  return invoke<WorldStatus>("stop_world", { id });
}

export async function readRenderImage(id: string, filename: string): Promise<string> {
  return invoke<string>("read_render_image", { id, filename });
}

export async function listenLabEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<T>(eventName, (event) => handler(event.payload));
}

export function sortChatsByActivity(chats: ChatSummary[]): ChatSummary[] {
  return [...chats].sort((a, b) => {
    if (b.activityAt !== a.activityAt) return b.activityAt - a.activityAt;
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return a.id.localeCompare(b.id);
  });
}

export function toolLabel(tool: ToolId | string): string {
  switch (tool) {
    case "claude":
    case "Claude Code":
      return "Claude Code";
    case "codex":
    case "Codex":
      return "Codex";
    case "antigravity":
    case "Antigravity":
      return "Antigravity";
    default:
      return String(tool);
  }
}

export function toolDotClass(tool: ToolId | string | null | undefined): string {
  switch (tool) {
    case "claude":
    case "Claude Code":
      return "bg-status-attention";
    case "codex":
    case "Codex":
      return "bg-status-done";
    case "antigravity":
    case "Antigravity":
      return "bg-status-working";
    default:
      return "bg-muted-foreground/45";
  }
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
