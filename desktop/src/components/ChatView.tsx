import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  FileEdit,
  FileText,
  Globe,
  ListTodo,
  Loader2,
  MessageSquare,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Square,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  toolDotClass,
  toolLabel,
  type ChatDetail,
  type LiveTurnSnapshot,
  type Message,
  type MessageItem,
  type ModelInfo,
  type TodoItem,
  type ToolId,
} from "@/lib/lab";
import { cn } from "@/lib/utils";

interface ChatViewProps {
  detail: ChatDetail | null;
  loading: boolean;
  error: string | null;
  installedTools: ToolId[];
  modelsByTool: Partial<Record<ToolId, ModelInfo[]>>;
  modelsLoading: boolean;
  previewOpen: boolean;
  onTogglePreview: () => void;
  onNewChat: () => void;
  onSendMessage: (text: string) => Promise<void>;
  onStopTurn: () => void;
  onRenameChat: (title: string) => void;
  onSetArchived: (archived: boolean) => void;
  onChangeConfig: (cfg: { tool?: ToolId; model?: string; effort?: string }) => void;
  onRetryLoad: () => void;
}

export function ChatView({
  detail,
  loading,
  error,
  installedTools,
  modelsByTool,
  modelsLoading,
  previewOpen,
  onTogglePreview,
  onNewChat,
  onSendMessage,
  onStopTurn,
  onRenameChat,
  onSetArchived,
  onChangeConfig,
  onRetryLoad,
}: ChatViewProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [planCollapsed, setPlanCollapsed] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const stickToBottomRef = useRef(true);

  const chatId = detail?.summary.id ?? null;
  const liveTurn = detail?.liveTurn ?? null;
  const isBusy = Boolean(liveTurn?.busy);
  const isStopping = Boolean(liveTurn?.stopping);
  const isArchived = Boolean(detail?.summary.archived);

  // Focus input whenever a new/different unarchived chat opens.
  useEffect(() => {
    setRenaming(false);
    setSendError(null);
    setPlanCollapsed(false);
    stickToBottomRef.current = true;
    if (chatId && !isArchived) {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [chatId, isArchived]);

  // Auto-scroll to bottom when messages or live stream update (if user hasn't scrolled up).
  const streamSignature = liveTurn
    ? `${liveTurn.items.length}:${liveTurn.items.reduce((acc, i) => acc + (i.text?.length ?? 0) + (i.state?.length ?? 0) + (i.output?.length ?? 0), 0)}:${liveTurn.activity}`
    : "";

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [chatId, detail?.messages.length, streamSignature]);

  useEffect(() => {
    if (renaming) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 0);
    }
  }, [renaming]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
  };

  const toggleToolExpanded = (key: string) => {
    setExpandedTools((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmit = async () => {
    const text = draft.trim();
    if (!text || !detail || isArchived || isStopping || sending) return;
    setSending(true);
    setSendError(null);
    setDraft("");
    stickToBottomRef.current = true;
    try {
      await onSendMessage(text);
    } catch (err) {
      setDraft(text);
      setSendError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const startRename = () => {
    if (!detail) return;
    setRenameDraft(detail.summary.title);
    setRenaming(true);
  };

  const commitRename = () => {
    if (!detail) return;
    const next = renameDraft.trim();
    setRenaming(false);
    if (next && next !== detail.summary.title) {
      onRenameChat(next);
    }
  };

  if (error) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="grid w-full max-w-md gap-3">
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Couldn&apos;t load conversation</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={onRetryLoad}>
              <RefreshCw className="size-3.5" />
              Try again
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="grid max-w-sm justify-items-center gap-2.5 text-center">
          <MessageSquare
            aria-hidden
            className="mb-1 size-7 text-muted-foreground/55"
            strokeWidth={1.5}
          />
          <h1 className="text-base font-medium">
            {loading ? "Loading Redstone Lab…" : "Start a Redstone Lab experiment"}
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Each conversation gets its own isolated workspace and headless Minecraft test world.
          </p>
          {!loading && (
            <Button size="sm" onClick={onNewChat} className="mt-1">
              <Plus className="size-3.5" />
              New Chat
            </Button>
          )}
        </div>
      </div>
    );
  }

  const { summary, messages } = detail;
  const availableTools = installedTools.length > 0 ? installedTools : [summary.tool];
  const models = modelsByTool[summary.tool] ?? [];
  const selectedModelInfo = models.find((m) => m.id === summary.model) ?? null;
  const availableEfforts = selectedModelInfo?.efforts ?? [];
  const canChangeTool = !isBusy && messages.length === 0;
  const visiblePlan = isBusy && (liveTurn?.todos.length ?? 0) > 0 ? liveTurn!.todos : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            aria-hidden
            className={cn(
              "size-2 shrink-0 rounded-full",
              isBusy ? "animate-pulse bg-status-working" : toolDotClass(summary.tool),
            )}
          />
          {renaming ? (
            <Input
              ref={renameInputRef}
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setRenaming(false);
                }
              }}
              aria-label="Chat title"
              className="h-7 max-w-sm px-2 text-sm"
            />
          ) : (
            <button
              type="button"
              onClick={startRename}
              title="Click to rename"
              className="group/title flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-accent"
            >
              <h1 className="min-w-0 truncate text-sm font-medium">{summary.title}</h1>
              <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/title:opacity-75" />
            </button>
          )}
          {summary.archived && (
            <Badge variant="outline" className="text-[11px] text-muted-foreground">
              Archived
            </Badge>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant="secondary" className="text-[11px]">
            {toolLabel(summary.tool)}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={isBusy}
            onClick={() => onSetArchived(!summary.archived)}
            aria-label={summary.archived ? "Unarchive chat" : "Archive chat"}
            title={summary.archived ? "Unarchive chat" : "Archive chat"}
          >
            {summary.archived ? (
              <ArchiveRestore className="size-3.5" />
            ) : (
              <Archive className="size-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant={previewOpen ? "secondary" : "ghost"}
            size="icon-sm"
            onClick={onTogglePreview}
            aria-label={previewOpen ? "Hide right pane" : "Show right pane"}
            title={previewOpen ? "Hide right pane (⇧⌘P)" : "Show right pane (⇧⌘P)"}
          >
            <PanelRight className="size-3.5" />
          </Button>
        </div>
      </header>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-5 py-5"
      >
        {messages.length === 0 && !liveTurn?.items.length && !isBusy ? (
          <div className="grid h-full place-items-center">
            <div className="grid max-w-md justify-items-center gap-2 text-center">
              <p className="text-sm font-medium">Redstone Lab</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Ask an agent to design, build, and test a contraption. Sending your first message
                automatically starts this conversation&apos;s private Fabric + Carpet test world.
              </p>
            </div>
          </div>
        ) : (
          <div className="chat-content-lane flex flex-col gap-5 pb-4">
            {messages.map((message, index) => (
              <MessageRow
                key={`${summary.id}-msg-${index}`}
                msgKey={`${summary.id}-msg-${index}`}
                message={message}
                expandedTools={expandedTools}
                onToggleTool={toggleToolExpanded}
              />
            ))}

            {liveTurn && (liveTurn.items.length > 0 || liveTurn.busy) && (
              <LiveTurnRow
                chatId={summary.id}
                tool={summary.tool}
                liveTurn={liveTurn}
                expandedTools={expandedTools}
                onToggleTool={toggleToolExpanded}
              />
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t bg-background px-5 pt-2.5 pb-3.5">
        <div className="chat-content-lane flex flex-col gap-2">
          {visiblePlan.length > 0 && (
            <PlanCard
              todos={visiblePlan}
              collapsed={planCollapsed}
              onToggle={() => setPlanCollapsed((v) => !v)}
            />
          )}

          {isBusy && (
            <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 shrink-0 animate-spin text-status-working" />
              <span className="min-w-0 truncate">
                {liveTurn?.activity || liveTurn?.status || "Working…"}
              </span>
            </div>
          )}

          {sendError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription className="text-xs">{sendError}</AlertDescription>
            </Alert>
          )}

          {isArchived ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span>This conversation is archived. Unarchive it to send more messages.</span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onSetArchived(false)}
              >
                <ArchiveRestore className="size-3" />
                Unarchive
              </Button>
            </div>
          ) : (
            <div className="flex flex-col rounded-xl border bg-card shadow-xs focus-within:ring-2 focus-within:ring-ring/40">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={2}
                placeholder={
                  isBusy
                    ? "Send a follow-up to steer the agent…"
                    : "Describe a contraption or experiment (e.g. find the most efficient honey farm)…"
                }
                disabled={isStopping}
                className="max-h-40 min-h-[56px] w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-sm leading-relaxed text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-2.5 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="Agent tool"
                    value={summary.tool}
                    disabled={!canChangeTool}
                    title={
                      canChangeTool
                        ? "Choose AI agent"
                        : "Start a new chat to switch tools after sending a message"
                    }
                    onChange={(e) =>
                      onChangeConfig({
                        tool: e.target.value as ToolId,
                        model: "",
                        effort: "",
                      })
                    }
                    className="h-7 rounded-md border bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {availableTools.map((t) => (
                      <option key={t} value={t}>
                        {toolLabel(t)}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Model"
                    value={summary.model}
                    disabled={isBusy || modelsLoading}
                    title="Choose model"
                    onChange={(e) => {
                      const nextModel = e.target.value;
                      const info = models.find((m) => m.id === nextModel);
                      const nextEffort =
                        info && info.efforts.includes(summary.effort) ? summary.effort : "";
                      onChangeConfig({ model: nextModel, effort: nextEffort });
                    }}
                    className="h-7 max-w-[180px] rounded-md border bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="">
                      {modelsLoading ? "Loading models…" : "CLI Default"}
                    </option>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    {summary.model && !models.some((m) => m.id === summary.model) && (
                      <option value={summary.model}>{summary.model}</option>
                    )}
                  </select>

                  {availableEfforts.length > 0 && (
                    <select
                      aria-label="Reasoning effort"
                      value={summary.effort}
                      disabled={isBusy}
                      title="Reasoning effort"
                      onChange={(e) => onChangeConfig({ effort: e.target.value })}
                      className="h-7 rounded-md border bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Default effort</option>
                      {availableEfforts.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {isBusy && (
                    <Button
                      type="button"
                      variant="destructive"
                      size="xs"
                      onClick={onStopTurn}
                      title={
                        isStopping
                          ? "Click again to force stop"
                          : "Stop current turn"
                      }
                      className="h-7 gap-1 px-2.5 text-xs"
                    >
                      <Square className="size-3 fill-current" />
                      {isStopping ? "Force stop" : "Stop"}
                    </Button>
                  )}

                  <Button
                    type="button"
                    size="icon-xs"
                    disabled={!draft.trim() || sending || isStopping}
                    onClick={() => void handleSubmit()}
                    aria-label="Send message"
                    title="Send message (Enter)"
                    className="size-7 rounded-lg"
                  >
                    <ArrowUp className="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PlanCard({
  todos,
  collapsed,
  onToggle,
}: {
  todos: TodoItem[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  const doneCount = todos.filter((t) => t.status === "completed").length;

  return (
    <div className="overflow-hidden rounded-xl border bg-card text-xs">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-accent/60"
      >
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <ListTodo className="size-3.5 text-status-working" />
          Plan
          <span className="font-normal text-muted-foreground tabular-nums">
            {doneCount}/{todos.length}
          </span>
        </span>
        {collapsed ? (
          <ChevronRight className="size-3.5 text-muted-foreground" />
        ) : (
          <ChevronDown className="size-3.5 text-muted-foreground" />
        )}
      </button>

      {!collapsed && (
        <ul className="flex max-h-36 flex-col gap-1 overflow-y-auto border-t px-3 py-2">
          {todos.map((todo, idx) => (
            <li key={`${idx}-${todo.text}`} className="flex items-start gap-2 leading-snug">
              {todo.status === "completed" ? (
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-status-done" />
              ) : todo.status === "in_progress" ? (
                <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-status-working" />
              ) : (
                <Circle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/50" />
              )}
              <span
                className={cn(
                  "min-w-0 flex-1",
                  todo.status === "completed" && "text-muted-foreground line-through",
                )}
              >
                {todo.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LiveTurnRow({
  chatId,
  tool,
  liveTurn,
  expandedTools,
  onToggleTool,
}: {
  chatId: string;
  tool: ToolId;
  liveTurn: LiveTurnSnapshot;
  expandedTools: Record<string, boolean>;
  onToggleTool: (key: string) => void;
}) {
  const author = toolLabel(tool);
  return (
    <div data-message-role="assistant" className="flex flex-col items-start gap-1.5">
      <div className="flex items-center gap-1.5 px-0.5 text-xs text-muted-foreground">
        <span
          aria-hidden
          className={cn(
            "size-2 shrink-0 rounded-full",
            liveTurn.busy ? "animate-pulse bg-status-working" : toolDotClass(tool),
          )}
        />
        <span className="font-medium text-foreground/85">{author}</span>
      </div>

      {liveTurn.items.length > 0 ? (
        <InterleavedItems
          prefix={`${chatId}-live`}
          items={liveTurn.items}
          expandedTools={expandedTools}
          onToggleTool={onToggleTool}
        />
      ) : (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin text-status-working" />
          <span>{liveTurn.activity || liveTurn.status || "Working…"}</span>
        </div>
      )}
    </div>
  );
}

function MessageRow({
  msgKey,
  message,
  expandedTools,
  onToggleTool,
}: {
  msgKey: string;
  message: Message;
  expandedTools: Record<string, boolean>;
  onToggleTool: (key: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  if (message.author === "Error") {
    return (
      <div className="flex flex-col gap-2">
        {message.items && message.items.length > 0 && (
          <InterleavedItems
            prefix={msgKey}
            items={message.items}
            expandedTools={expandedTools}
            onToggleTool={onToggleTool}
          />
        )}
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Agent error</AlertTitle>
          <AlertDescription className="font-mono text-xs whitespace-pre-wrap">
            {message.text}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (message.author === "You") {
    return (
      <div data-message-role="user" className="group flex flex-col items-end gap-1">
        <div className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground/80">You</span>
        </div>
        <div className="max-w-[82%] rounded-2xl bg-message px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-message-foreground">
          {message.text}
        </div>
        <div className="flex items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => void copyText()}
            aria-label="Copy message"
            title="Copy message"
          >
            {copied ? <Check className="size-3 text-status-done" /> : <Copy className="size-3" />}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div data-message-role="assistant" className="group flex flex-col items-start gap-1.5">
      <div className="flex items-center gap-1.5 px-0.5 text-xs text-muted-foreground">
        <span
          aria-hidden
          className={cn("size-2 shrink-0 rounded-full", toolDotClass(message.author))}
        />
        <span className="font-medium text-foreground/85">{message.author}</span>
      </div>

      {message.items && message.items.length > 0 ? (
        <InterleavedItems
          prefix={msgKey}
          items={message.items}
          expandedTools={expandedTools}
          onToggleTool={onToggleTool}
        />
      ) : (
        <div className="chat-markdown w-full min-w-0 text-sm">
          <Markdown remarkPlugins={[remarkGfm]}>{message.text}</Markdown>
        </div>
      )}

      {message.text && (
        <div className="flex items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => void copyText()}
            aria-label="Copy reply"
            title="Copy reply"
          >
            {copied ? <Check className="size-3 text-status-done" /> : <Copy className="size-3" />}
          </Button>
        </div>
      )}
    </div>
  );
}

function InterleavedItems({
  prefix,
  items,
  expandedTools,
  onToggleTool,
}: {
  prefix: string;
  items: MessageItem[];
  expandedTools: Record<string, boolean>;
  onToggleTool: (key: string) => void;
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      {items.map((item, index) => {
        if (item.type === "tool") {
          const toolKey = `${prefix}-tool-${item.id || index}`;
          return (
            <ToolRow
              key={toolKey}
              item={item}
              expanded={Boolean(expandedTools[toolKey])}
              onToggle={() => onToggleTool(toolKey)}
            />
          );
        }
        const text = item.text ?? "";
        if (!text.trim()) return null;
        return (
          <div key={`${prefix}-text-${index}`} className="chat-markdown w-full min-w-0 text-sm">
            <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
          </div>
        );
      })}
    </div>
  );
}

function ToolRow({
  item,
  expanded,
  onToggle,
}: {
  item: MessageItem;
  expanded: boolean;
  onToggle: () => void;
}) {
  const running = item.state === "running";
  const failed = item.state === "failed";
  const verb = toolKindVerb(item.kind);
  const label = item.label || item.detail || verb;
  const detail = item.detail?.trim() || "";
  const output = item.output?.trim() || "";
  const hasExpandable = Boolean(detail || output || item.exitCode !== undefined);

  return (
    <div className="overflow-hidden rounded-lg border bg-card/70 text-xs">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-accent/60"
      >
        {hasExpandable ? (
          expanded ? (
            <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
          )
        ) : (
          <span className="size-3 shrink-0" />
        )}

        <ToolKindIcon kind={item.kind} />

        <span className="shrink-0 font-medium text-muted-foreground">{verb}</span>

        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-foreground/90">
          {label}
        </span>

        {item.exitCode !== null && item.exitCode !== undefined && item.exitCode !== 0 && (
          <span className="shrink-0 rounded bg-status-failed/15 px-1.5 py-px font-mono text-[10.5px] text-status-failed tabular-nums">
            exit {item.exitCode}
          </span>
        )}

        <span className="shrink-0">
          {running ? (
            <Loader2 className="size-3.5 animate-spin text-status-working" />
          ) : failed ? (
            <XCircle className="size-3.5 text-status-failed" />
          ) : (
            <CheckCircle2 className="size-3.5 text-status-done" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="flex flex-col gap-2 border-t bg-muted/35 px-3 py-2">
          {detail && (
            <div className="grid gap-0.5">
              <span className="text-[10.5px] font-medium tracking-wide text-muted-foreground uppercase">
                {item.kind === "command" ? "Command" : "Input"}
              </span>
              <pre className="max-h-36 overflow-auto rounded border bg-background/70 px-2 py-1.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-foreground">
                {detail}
              </pre>
            </div>
          )}

          {output ? (
            <div className="grid gap-0.5">
              <span className="text-[10.5px] font-medium tracking-wide text-muted-foreground uppercase">
                Output
              </span>
              <pre className="max-h-64 overflow-auto rounded border bg-background/70 px-2 py-1.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-foreground/90">
                {output}
              </pre>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              {running ? "Running…" : "No output."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function toolKindVerb(kind?: string): string {
  switch (kind) {
    case "command":
      return "Run";
    case "read":
      return "Read";
    case "edit":
      return "Edit";
    case "search":
      return "Search";
    case "web":
      return "Web";
    default:
      return "Tool";
  }
}

function ToolKindIcon({ kind }: { kind?: string }) {
  const cls = "size-3.5 shrink-0 text-muted-foreground";
  switch (kind) {
    case "command":
      return <Terminal aria-hidden className={cls} />;
    case "read":
      return <FileText aria-hidden className={cls} />;
    case "edit":
      return <FileEdit aria-hidden className={cls} />;
    case "search":
      return <Search aria-hidden className={cls} />;
    case "web":
      return <Globe aria-hidden className={cls} />;
    default:
      return <Wrench aria-hidden className={cls} />;
  }
}
