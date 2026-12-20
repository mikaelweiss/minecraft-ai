import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { Archive, ArchiveRestore, Box, Pencil, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SidebarFold, SidebarItem, SidebarList, SidebarSection } from "@/components/SidebarList";
import { formatRelativeTime, toolDotClass, toolLabel, type ChatSummary } from "@/lib/lab";
import { cn } from "@/lib/utils";

interface ChatSidebarProps {
  chats: ChatSummary[];
  selectedId: string | null;
  onSelectChat: (chat: ChatSummary) => void;
  onNewChat: () => void;
  onRenameChat: (id: string, title: string) => void;
  onSetArchived: (id: string, archived: boolean) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
}

interface ContextMenuState {
  chat: ChatSummary;
  x: number;
  y: number;
}

export function ChatSidebar({
  chats,
  selectedId,
  onSelectChat,
  onNewChat,
  onRenameChat,
  onSetArchived,
  searchInputRef,
}: ChatSidebarProps) {
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (renamingId) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 0);
    }
  }, [renamingId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (chat) =>
        chat.title.toLowerCase().includes(q) ||
        toolLabel(chat.tool).toLowerCase().includes(q),
    );
  }, [chats, query]);

  const activeChats = useMemo(() => filtered.filter((c) => !c.archived), [filtered]);
  const archivedChats = useMemo(() => filtered.filter((c) => c.archived), [filtered]);

  const beginRename = (chat: ChatSummary) => {
    setMenu(null);
    setRenamingId(chat.id);
    setRenameDraft(chat.title);
  };

  const commitRename = (chat: ChatSummary) => {
    const next = renameDraft.trim();
    setRenamingId(null);
    if (next && next !== chat.title) {
      onRenameChat(chat.id, next);
    }
  };

  const handleContextMenu = (event: MouseEvent, chat: ChatSummary) => {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, window.innerWidth - 170);
    const y = Math.min(event.clientY, window.innerHeight - 100);
    setMenu({ chat, x, y });
  };

  const renderRow = (chat: ChatSummary) => {
    if (renamingId === chat.id) {
      return (
        <li key={chat.id} className="min-w-0 px-1 py-0.5">
          <Input
            ref={renameInputRef}
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitRename(chat)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitRename(chat);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setRenamingId(null);
              }
            }}
            aria-label="Rename conversation"
            className="h-8 bg-background px-2 text-xs"
          />
        </li>
      );
    }

    return (
      <li
        key={chat.id}
        className="min-w-0"
        onContextMenu={(e) => handleContextMenu(e, chat)}
      >
        <SidebarItem
          label={chat.title}
          current={chat.id === selectedId}
          onClick={() => onSelectChat(chat)}
          title={`${chat.title}\n${toolLabel(chat.tool)} · ${chat.messageCount} messages`}
          leading={
            chat.busy ? (
              <span
                aria-label="Working"
                className="size-2 shrink-0 animate-pulse rounded-full bg-status-working"
              />
            ) : (
              <span
                aria-hidden
                className={cn("size-2 shrink-0 rounded-full", toolDotClass(chat.tool))}
              />
            )
          }
          trailing={
            <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
              {chat.worldState === "running" && (
                <span
                  title="Test world running"
                  className="size-1.5 rounded-full bg-status-done"
                />
              )}
              {chat.hasBuild && <Box aria-hidden className="size-3 opacity-65" />}
              <span>{formatRelativeTime(chat.activityAt)}</span>
            </span>
          }
        />
      </li>
    );
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col select-none">
      <div className="flex shrink-0 flex-col gap-2 px-2.5 pt-1 pb-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onNewChat}
          className="h-8 w-full justify-start gap-2 bg-background/70 text-xs font-medium dark:bg-background/35"
          title="New Chat (⌘N)"
        >
          <Plus className="size-3.5" />
          New Chat
        </Button>

        <div className="relative min-w-0">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter chats…"
            aria-label="Filter chats"
            className="h-8 bg-background/70 pr-7 pl-8 text-xs dark:bg-background/35"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      <nav
        aria-label="Redstone Lab conversations"
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pb-3"
      >
        {filtered.length === 0 ? (
          <div className="grid gap-2 px-2 py-8 text-center">
            <p className="text-xs font-medium text-sidebar-foreground">
              {chats.length === 0 ? "No conversations yet" : "No matching chats"}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {chats.length === 0
                ? "Start a new chat to create an isolated test world and workspace."
                : "Try clearing the filter."}
            </p>
            <div className="mt-1 flex justify-center">
              {chats.length === 0 ? (
                <Button variant="outline" size="sm" onClick={onNewChat}>
                  <Plus className="size-3.5" />
                  New Chat
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                  Reset filter
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {activeChats.length > 0 && (
              <SidebarSection label="Chats" count={activeChats.length}>
                {activeChats.map(renderRow)}
              </SidebarSection>
            )}

            {archivedChats.length > 0 && (
              <SidebarFold
                label="Archived"
                count={archivedChats.length}
                open={showArchived || activeChats.length === 0 || Boolean(query.trim())}
                onToggle={() => setShowArchived((v) => !v)}
              >
                <SidebarList>{archivedChats.map(renderRow)}</SidebarList>
              </SidebarFold>
            )}
          </div>
        )}
      </nav>

      {menu && (
        <div
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 min-w-[152px] rounded-lg border bg-popover p-1 text-xs text-popover-foreground shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => beginRename(menu.chat)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
          >
            <Pencil className="size-3.5 text-muted-foreground" />
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={menu.chat.busy}
            onClick={() => {
              const target = menu.chat;
              setMenu(null);
              onSetArchived(target.id, !target.archived);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent disabled:pointer-events-none disabled:opacity-45"
          >
            {menu.chat.archived ? (
              <>
                <ArchiveRestore className="size-3.5 text-muted-foreground" />
                Unarchive
              </>
            ) : (
              <>
                <Archive className="size-3.5 text-muted-foreground" />
                Archive
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
