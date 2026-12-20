import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, PanelLeft, PanelRight } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { ChatSidebar } from "@/components/ChatSidebar";
import { ChatView } from "@/components/ChatView";
import { SimulationPane } from "@/components/SimulationPane";
import {
  createChat,
  getLabState,
  isTauriRuntime,
  listenLabEvent,
  listModels,
  loadChat,
  renameChat,
  sendMessage,
  setArchived,
  setChatConfig,
  sortChatsByActivity,
  startWorld,
  stopTurn,
  stopWorld,
  type ChatDetail,
  type ChatSummary,
  type LiveTurnSnapshot,
  type Message,
  type ModelInfo,
  type RendersSnapshot,
  type ToolId,
  type WorldStatus,
} from "@/lib/lab";
import { cn } from "@/lib/utils";

const DEFAULT_SIDEBAR_WIDTH = 268;
const MIN_SIDEBAR_WIDTH = 216;
const MAX_SIDEBAR_WIDTH = 400;

export function App() {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [installedTools, setInstalledTools] = useState<ToolId[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChatDetail | null>(null);
  const [modelsByTool, setModelsByTool] = useState<Partial<Record<ToolId, ModelInfo[]>>>({});
  const [modelsLoading, setModelsLoading] = useState(false);
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [draggingSidebar, setDraggingSidebar] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const upsertChat = useCallback((summary: ChatSummary) => {
    setChats((prev) => {
      const idx = prev.findIndex((c) => c.id === summary.id);
      const next =
        idx >= 0 ? [...prev.slice(0, idx), summary, ...prev.slice(idx + 1)] : [summary, ...prev];
      return sortChatsByActivity(next);
    });
    setDetail((prev) =>
      prev && prev.summary.id === summary.id ? { ...prev, summary } : prev,
    );
  }, []);

  const ensureModelsLoaded = useCallback(
    async (tool: ToolId) => {
      if (modelsByTool[tool]) return;
      setModelsLoading(true);
      try {
        const list = await listModels(tool);
        setModelsByTool((prev) => ({ ...prev, [tool]: list }));
      } catch {
        // Ignore model list errors; user can still use CLI Default
      } finally {
        setModelsLoading(false);
      }
    },
    [modelsByTool],
  );

  const handleNewChat = useCallback(async () => {
    try {
      const created = await createChat();
      upsertChat(created.summary);
      setSelectedId(created.summary.id);
      setDetail(created);
      setDetailError(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : String(err));
    }
  }, [upsertChat]);

  const loadSelected = useCallback(async (id: string, isCancelled?: () => boolean) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const loaded = await loadChat(id);
      if (!isCancelled?.()) {
        setDetail(loaded);
      }
    } catch (err) {
      if (!isCancelled?.()) {
        setDetail(null);
        setDetailError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!isCancelled?.()) {
        setDetailLoading(false);
      }
    }
  }, []);

  // Boot: load existing conversations; if none exist, create a fresh empty one (without starting its world).
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      setBootLoading(true);
      setBootError(null);
      try {
        const state = await getLabState();
        if (cancelled) return;
        setInstalledTools(state.installedTools);
        const sorted = sortChatsByActivity(state.chats);
        if (sorted.length === 0 && isTauriRuntime()) {
          const created = await createChat();
          if (cancelled) return;
          setChats([created.summary]);
          setSelectedId(created.summary.id);
          setDetail(created);
        } else {
          setChats(sorted);
          const firstActive = sorted.find((c) => !c.archived) ?? sorted[0] ?? null;
          setSelectedId(firstActive?.id ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) {
          setBootLoading(false);
        }
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load detail when selectedId changes (unless already loaded by createChat).
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    if (detail?.summary.id === selectedId) {
      return;
    }
    let cancelled = false;
    void loadSelected(selectedId, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [selectedId, loadSelected]);

  // Fetch models whenever active tool changes.
  useEffect(() => {
    if (detail?.summary.tool) {
      void ensureModelsLoaded(detail.summary.tool);
    }
  }, [detail?.summary.tool, ensureModelsLoaded]);

  // Subscribe to backend live events.
  useEffect(() => {
    let active = true;
    const unlisteners: Array<() => void> = [];

    const setup = async () => {
      const subs = await Promise.all([
        listenLabEvent<ChatSummary>("lab:chat-updated", (summary) => {
          if (active) upsertChat(summary);
        }),
        listenLabEvent<{ chatId: string; messages: Message[] }>(
          "lab:messages-updated",
          (payload) => {
            if (!active) return;
            setDetail((prev) =>
              prev && prev.summary.id === payload.chatId
                ? { ...prev, messages: payload.messages }
                : prev,
            );
          },
        ),
        listenLabEvent<LiveTurnSnapshot>("lab:turn-state", (snap) => {
          if (!active) return;
          setChats((prev) =>
            prev.map((c) => (c.id === snap.chatId ? { ...c, busy: snap.busy } : c)),
          );
          setDetail((prev) =>
            prev && prev.summary.id === snap.chatId
              ? {
                  ...prev,
                  summary: { ...prev.summary, busy: snap.busy },
                  liveTurn: snap.busy || snap.items.length > 0 ? snap : null,
                }
              : prev,
          );
        }),
        listenLabEvent<WorldStatus>("lab:world-status", (world) => {
          if (!active) return;
          setChats((prev) =>
            prev.map((c) => (c.id === world.chatId ? { ...c, worldState: world.state } : c)),
          );
          setDetail((prev) =>
            prev && prev.summary.id === world.chatId
              ? {
                  ...prev,
                  summary: { ...prev.summary, worldState: world.state },
                  world,
                }
              : prev,
          );
        }),
        listenLabEvent<RendersSnapshot>("lab:renders-updated", (snap) => {
          if (!active) return;
          setDetail((prev) =>
            prev && prev.summary.id === snap.chatId
              ? {
                  ...prev,
                  renderFiles: snap.renderFiles,
                  manifest: snap.manifest,
                  trials: snap.trials,
                  schematics: snap.schematics,
                }
              : prev,
          );
        }),
      ]);
      if (active) {
        unlisteners.push(...subs);
      } else {
        subs.forEach((u) => u());
      }
    };

    void setup();
    return () => {
      active = false;
      unlisteners.forEach((u) => u());
    };
  }, [upsertChat]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        void handleNewChat();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSidebarOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      } else if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "p"
      ) {
        event.preventDefault();
        setPreviewOpen((v) => !v);
      } else if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        if (chats.length === 0) return;
        event.preventDefault();
        const index = chats.findIndex((c) => c.id === selectedId);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIndex = index < 0 ? 0 : (index + delta + chats.length) % chats.length;
        setSelectedId(chats[nextIndex].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chats, selectedId, handleNewChat]);

  const handleRenameChat = useCallback(
    async (id: string, title: string) => {
      try {
        const updated = await renameChat(id, title);
        upsertChat(updated);
      } catch (err) {
        setBootError(err instanceof Error ? err.message : String(err));
      }
    },
    [upsertChat],
  );

  const handleSetArchived = useCallback(
    async (id: string, archived: boolean) => {
      try {
        const updated = await setArchived(id, archived);
        upsertChat(updated);
        if (archived && selectedIdRef.current === id) {
          const nextActive = chats.find((c) => c.id !== id && !c.archived);
          if (nextActive) {
            setSelectedId(nextActive.id);
          } else {
            await handleNewChat();
          }
        } else if (!archived) {
          setSelectedId(id);
        }
      } catch (err) {
        setBootError(err instanceof Error ? err.message : String(err));
      }
    },
    [chats, handleNewChat, upsertChat],
  );

  const handleChangeConfig = useCallback(
    async (cfg: { tool?: ToolId; model?: string; effort?: string }) => {
      if (!selectedId) return;
      try {
        const updated = await setChatConfig({ id: selectedId, ...cfg });
        upsertChat(updated);
        if (cfg.tool) {
          void ensureModelsLoaded(cfg.tool);
        }
      } catch (err) {
        setBootError(err instanceof Error ? err.message : String(err));
      }
    },
    [selectedId, upsertChat, ensureModelsLoaded],
  );

  const handleSendMessage = useCallback(
    async (text: string) => {
      if (!selectedId) return;
      await sendMessage(selectedId, text);
    },
    [selectedId],
  );

  const handleStopTurn = useCallback(() => {
    if (!selectedId) return;
    void stopTurn(selectedId).catch((err: unknown) => {
      setBootError(err instanceof Error ? err.message : String(err));
    });
  }, [selectedId]);

  const handleStartWorld = useCallback((chatId: string) => {
    void startWorld(chatId).catch((err: unknown) => {
      setDetail((prev) =>
        prev && prev.summary.id === chatId
          ? {
              ...prev,
              world: {
                ...prev.world,
                state: "stopped",
                error: err instanceof Error ? err.message : String(err),
              },
            }
          : prev,
      );
    });
  }, []);

  const handleStopWorld = useCallback((chatId: string) => {
    void stopWorld(chatId).catch((err: unknown) => {
      setDetail((prev) =>
        prev && prev.summary.id === chatId
          ? {
              ...prev,
              world: {
                ...prev.world,
                error: err instanceof Error ? err.message : String(err),
              },
            }
          : prev,
      );
    });
  }, []);

  const startSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    setDraggingSidebar(true);

    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + (moveEvent.clientX - startX)),
      );
      setSidebarWidth(next);
    };
    const onUp = () => {
      setDraggingSidebar(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const activeCount = chats.filter((c) => !c.archived).length;

  return (
    <div
      data-shell-frame
      className="flex h-full min-h-0 w-full flex-col bg-sidebar text-sidebar-foreground"
    >
      <header
        data-tauri-drag-region
        className={cn(
          "flex h-[40px] w-full shrink-0 items-center justify-between gap-2 pr-3 select-none",
          isTauriRuntime() ? "pl-[78px]" : "pl-3",
        )}
      >
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            title={sidebarOpen ? "Hide sidebar (⌘\\)" : "Show sidebar (⌘\\)"}
            className="text-muted-foreground hover:text-sidebar-foreground"
          >
            <PanelLeft className="size-4" />
          </Button>
          <span
            data-tauri-drag-region
            className="text-xs font-semibold tracking-tight text-sidebar-foreground"
          >
            Minecraft AI Lab
          </span>
          <span
            data-tauri-drag-region
            className="text-xs text-muted-foreground tabular-nums"
          >
            {activeCount > 0 ? `· ${activeCount} ${activeCount === 1 ? "chat" : "chats"}` : ""}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setPreviewOpen((v) => !v)}
            aria-label={previewOpen ? "Hide test world pane" : "Show test world pane"}
            title={previewOpen ? "Hide test world pane (⇧⌘P)" : "Show test world pane (⇧⌘P)"}
            className="text-muted-foreground hover:text-sidebar-foreground"
          >
            <PanelRight className="size-4" />
          </Button>
        </div>
      </header>

      {bootError && (
        <div className="px-3 pb-2">
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Redstone Lab error</AlertTitle>
            <AlertDescription>{bootError}</AlertDescription>
          </Alert>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside
          aria-hidden={!sidebarOpen || undefined}
          className={cn(
            "relative h-full shrink-0 overflow-hidden bg-sidebar text-sidebar-foreground",
            !draggingSidebar &&
              "transition-[width,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
            !sidebarOpen && "pointer-events-none opacity-0",
          )}
          style={{ width: sidebarOpen ? sidebarWidth : 0 }}
        >
          <div className="h-full" style={{ width: sidebarWidth }}>
            <ChatSidebar
              chats={chats}
              selectedId={selectedId}
              onSelectChat={(chat) => setSelectedId(chat.id)}
              onNewChat={() => void handleNewChat()}
              onRenameChat={(id, title) => void handleRenameChat(id, title)}
              onSetArchived={(id, archived) => void handleSetArchived(id, archived)}
              searchInputRef={searchInputRef}
            />
          </div>
        </aside>

        <div className="relative flex h-full min-h-0 min-w-0 flex-1 pt-0 pr-[5px] pb-[5px] pl-[5px]">
          {sidebarOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize sidebar"
              onPointerDown={startSidebarResize}
              onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
              className="group absolute top-[var(--radius-window-card)] bottom-[calc(var(--radius-window-card)+5px)] -left-[1px] z-30 flex w-[8px] cursor-col-resize items-center justify-center"
            >
              <span className="h-full w-[2px] rounded-full bg-transparent transition-colors group-hover:bg-foreground/25 group-active:bg-foreground/40" />
            </div>
          )}

          <main className="window-card flex h-full min-h-0 min-w-0 flex-1 overflow-hidden bg-background text-foreground">
            {previewOpen ? (
              <ResizablePanelGroup orientation="horizontal">
                <ResizablePanel id="chat" defaultSize="64%" minSize="40%">
                  <ChatView
                    detail={detail}
                    loading={bootLoading || detailLoading}
                    error={detailError}
                    installedTools={installedTools}
                    modelsByTool={modelsByTool}
                    modelsLoading={modelsLoading}
                    previewOpen={previewOpen}
                    onTogglePreview={() => setPreviewOpen((v) => !v)}
                    onNewChat={() => void handleNewChat()}
                    onSendMessage={handleSendMessage}
                    onStopTurn={handleStopTurn}
                    onRenameChat={(title) => {
                      if (selectedId) void handleRenameChat(selectedId, title);
                    }}
                    onSetArchived={(archived) => {
                      if (selectedId) void handleSetArchived(selectedId, archived);
                    }}
                    onChangeConfig={(cfg) => void handleChangeConfig(cfg)}
                    onRetryLoad={() => {
                      if (selectedId) void loadSelected(selectedId);
                    }}
                  />
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel id="simulation" defaultSize="36%" minSize="22%" maxSize="55%">
                  <SimulationPane
                    detail={detail}
                    onStartWorld={handleStartWorld}
                    onStopWorld={handleStopWorld}
                  />
                </ResizablePanel>
              </ResizablePanelGroup>
            ) : (
              <div className="h-full min-h-0 min-w-0 flex-1">
                <ChatView
                  detail={detail}
                  loading={bootLoading || detailLoading}
                  error={detailError}
                  installedTools={installedTools}
                  modelsByTool={modelsByTool}
                  modelsLoading={modelsLoading}
                  previewOpen={previewOpen}
                  onTogglePreview={() => setPreviewOpen((v) => !v)}
                  onNewChat={() => void handleNewChat()}
                  onSendMessage={handleSendMessage}
                  onStopTurn={handleStopTurn}
                  onRenameChat={(title) => {
                    if (selectedId) void handleRenameChat(selectedId, title);
                  }}
                  onSetArchived={(archived) => {
                    if (selectedId) void handleSetArchived(selectedId, archived);
                  }}
                  onChangeConfig={(cfg) => void handleChangeConfig(cfg)}
                  onRetryLoad={() => {
                    if (selectedId) void loadSelected(selectedId);
                  }}
                />
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

export default App;
