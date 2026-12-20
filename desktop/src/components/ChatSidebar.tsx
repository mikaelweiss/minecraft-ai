import { useMemo, useState, type RefObject } from "react";
import { Box, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SidebarFold, SidebarItem, SidebarList, SidebarSection } from "@/components/SidebarList";
import { formatRelativeTime, providerDotClass, type ChatSummary } from "@/lib/chats";
import { cn } from "@/lib/utils";

interface ChatSidebarProps {
  profiles: string[];
  selectedProfile: string;
  onSelectProfile: (profile: string) => void;
  chats: ChatSummary[];
  selectedKey: string | null;
  onSelectChat: (chat: ChatSummary) => void;
  loading: boolean;
  onRefresh: () => void;
  rootDir: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
}

export function ChatSidebar({
  profiles,
  selectedProfile,
  onSelectProfile,
  chats,
  selectedKey,
  onSelectChat,
  loading,
  onRefresh,
  rootDir,
  searchInputRef,
}: ChatSidebarProps) {
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chats.filter((chat) => {
      if (selectedProfile !== "all" && chat.profile !== selectedProfile) return false;
      if (!q) return true;
      return (
        chat.title.toLowerCase().includes(q) ||
        chat.profile.toLowerCase().includes(q) ||
        (chat.provider?.toLowerCase().includes(q) ?? false) ||
        chat.preview.toLowerCase().includes(q)
      );
    });
  }, [chats, query, selectedProfile]);

  const activeChats = useMemo(() => filtered.filter((c) => !c.archived), [filtered]);
  const archivedChats = useMemo(() => filtered.filter((c) => c.archived), [filtered]);
  const showProfileTag = selectedProfile === "all" && profiles.length > 1;

  const renderRow = (chat: ChatSummary) => (
    <li key={chat.key} className="min-w-0">
      <SidebarItem
        label={chat.title}
        current={chat.key === selectedKey}
        onClick={() => onSelectChat(chat)}
        title={`${chat.title}\n${chat.profile}${chat.provider ? ` · ${chat.provider}` : ""} · ${chat.messageCount} messages`}
        leading={
          <span
            aria-hidden
            className={cn("size-2 shrink-0 rounded-full", providerDotClass(chat.provider))}
          />
        }
        trailing={
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
            {chat.hasBuild && <Box aria-hidden className="size-3 opacity-65" />}
            {showProfileTag && (
              <span className="max-w-[60px] truncate rounded bg-foreground/[0.06] px-1 py-px text-[10px]">
                {chat.profile}
              </span>
            )}
            <span>{formatRelativeTime(chat.updatedAtMs)}</span>
          </span>
        }
      />
    </li>
  );

  return (
    <div className="flex h-full min-h-0 flex-col select-none">
      <div className="flex shrink-0 flex-col gap-2 px-2.5 pt-1 pb-2">
        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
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
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh chats"
            title="Refresh chats"
            className="text-muted-foreground hover:text-sidebar-foreground"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </div>

        {profiles.length > 1 && (
          <div
            role="tablist"
            aria-label="Filter by Modrinth profile"
            className="flex flex-wrap gap-0.5 rounded-lg bg-foreground/[0.05] p-[2px]"
          >
            <ProfilePill
              active={selectedProfile === "all"}
              label="All"
              onClick={() => onSelectProfile("all")}
            />
            {profiles.map((profile) => (
              <ProfilePill
                key={profile}
                active={selectedProfile === profile}
                label={profile}
                onClick={() => onSelectProfile(profile)}
              />
            ))}
          </div>
        )}
      </div>

      <nav
        aria-label="Minecraft AI chats"
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pb-3"
      >
        {filtered.length === 0 ? (
          <div className="grid gap-2 px-2 py-8 text-center">
            <p className="text-xs font-medium text-sidebar-foreground">
              {chats.length === 0 ? "No Minecraft AI chats found" : "No matching chats"}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {chats.length === 0
                ? `Start a chat in-game and it will appear from ${rootDir}.`
                : "Try clearing the filter or switching profiles."}
            </p>
            <div className="mt-1 flex justify-center">
              {chats.length === 0 ? (
                <Button variant="outline" size="sm" onClick={onRefresh}>
                  Refresh
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    onSelectProfile("all");
                  }}
                >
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
    </div>
  );
}

function ProfilePill({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "h-6 max-w-[116px] truncate rounded-md px-2 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-background font-medium text-foreground shadow-xs dark:bg-input/40"
          : "text-muted-foreground hover:text-sidebar-foreground",
      )}
      title={label}
    >
      {label}
    </button>
  );
}
