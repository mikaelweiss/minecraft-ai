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
  isTauriRuntime,
  listChats,
  loadChat,
  type ChatDetail,
  type ChatListResult,
  type ChatSummary,
} from "@/lib/chats";
import { cn } from "@/lib/utils";

const DEFAULT_SIDEBAR_WIDTH = 268;
const MIN_SIDEBAR_WIDTH = 216;
const MAX_SIDEBAR_WIDTH = 400;

export function App() {
  const [listResult, setListResult] = useState<ChatListResult>({
    rootDir: "~/Library/Application Support/ModrinthApp/profiles",
    profiles: [],
    chats: [],
  });
  const [selectedProfile, setSelectedProfile] = useState("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChatDetail | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [draggingSidebar, setDraggingSidebar] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedChat = listResult.chats.find((c) => c.key === selectedKey) ?? null;

  const refreshList = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const next = await listChats();
      setListResult(next);
      setSelectedKey((prev) => {
        if (prev && next.chats.some((c) => c.key === prev)) return prev;
        const firstActive = next.chats.find((c) => !c.archived) ?? next.chats[0];
        return firstActive?.key ?? null;
      });
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const loadSelected = useCallback(async (chat: ChatSummary, isCancelled?: () => boolean) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const loaded = await loadChat(chat.profile, chat.id);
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

  useEffect(() => {
    if (!selectedChat) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    let cancelled = false;
    void loadSelected(selectedChat, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [selectedChat?.key, loadSelected]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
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
        if (listResult.chats.length === 0) return;
        event.preventDefault();
        const visible =
          selectedProfile === "all"
            ? listResult.chats
            : listResult.chats.filter((c) => c.profile === selectedProfile);
        if (visible.length === 0) return;
        const index = visible.findIndex((c) => c.key === selectedKey);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIndex =
          index < 0
            ? 0
            : (index + delta + visible.length) % visible.length;
        setSelectedKey(visible[nextIndex].key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [listResult.chats, selectedKey, selectedProfile]);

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
            Minecraft AI
          </span>
          <span
            data-tauri-drag-region
            className="text-xs text-muted-foreground tabular-nums"
          >
            {listResult.chats.length > 0 ? `· ${listResult.chats.length} chats` : ""}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setPreviewOpen((v) => !v)}
            aria-label={previewOpen ? "Hide simulation pane" : "Show simulation pane"}
            title={previewOpen ? "Hide simulation pane (⇧⌘P)" : "Show simulation pane (⇧⌘P)"}
            className="text-muted-foreground hover:text-sidebar-foreground"
          >
            <PanelRight className="size-4" />
          </Button>
        </div>
      </header>

      {listError && (
        <div className="px-3 pb-2">
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Couldn&apos;t scan Modrinth profiles</AlertTitle>
            <AlertDescription>{listError}</AlertDescription>
          </Alert>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside
          aria-hidden={!sidebarOpen || undefined}
          className={cn(
            "relative h-full shrink-0 overflow-hidden bg-sidebar text-sidebar-foreground",
            !draggingSidebar && "transition-[width,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
            !sidebarOpen && "pointer-events-none opacity-0",
          )}
          style={{ width: sidebarOpen ? sidebarWidth : 0 }}
        >
          <div className="h-full" style={{ width: sidebarWidth }}>
            <ChatSidebar
              profiles={listResult.profiles}
              selectedProfile={selectedProfile}
              onSelectProfile={setSelectedProfile}
              chats={listResult.chats}
              selectedKey={selectedKey}
              onSelectChat={(chat) => setSelectedKey(chat.key)}
              loading={listLoading}
              onRefresh={() => void refreshList()}
              rootDir={listResult.rootDir}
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
                <ResizablePanel id="chat" defaultSize="65%" minSize="40%">
                  <ChatView
                    detail={detail}
                    loading={listLoading || detailLoading}
                    error={detailError}
                    previewOpen={previewOpen}
                    onTogglePreview={() => setPreviewOpen((v) => !v)}
                    onRetry={() => {
                      if (selectedChat) void loadSelected(selectedChat);
                      else void refreshList();
                    }}
                  />
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel id="simulation" defaultSize="35%" minSize="22%" maxSize="55%">
                  <SimulationPane detail={detail} />
                </ResizablePanel>
              </ResizablePanelGroup>
            ) : (
              <div className="h-full min-h-0 min-w-0 flex-1">
                <ChatView
                  detail={detail}
                  loading={listLoading || detailLoading}
                  error={detailError}
                  previewOpen={previewOpen}
                  onTogglePreview={() => setPreviewOpen((v) => !v)}
                  onRetry={() => {
                    if (selectedChat) void loadSelected(selectedChat);
                    else void refreshList();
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
