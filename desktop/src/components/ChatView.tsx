import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertCircle,
  Check,
  Copy,
  FolderOpen,
  Lock,
  MessageSquare,
  PanelRight,
  RefreshCw,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { providerDotClass, type ChatDetail, type Message } from "@/lib/chats";
import { cn } from "@/lib/utils";

interface ChatViewProps {
  detail: ChatDetail | null;
  loading: boolean;
  error: string | null;
  previewOpen: boolean;
  onTogglePreview: () => void;
  onRetry: () => void;
}

export function ChatView({
  detail,
  loading,
  error,
  previewOpen,
  onTogglePreview,
  onRetry,
}: ChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [detail?.summary.key, detail?.messages.length]);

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
            <Button variant="outline" size="sm" onClick={onRetry}>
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
        <div className="grid max-w-sm justify-items-center gap-2 text-center">
          <MessageSquare
            aria-hidden
            className="mb-1 size-7 text-muted-foreground/55"
            strokeWidth={1.5}
          />
          <h1 className="text-base font-medium">
            {loading ? "Loading conversations…" : "Select a chat"}
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Choose a Minecraft AI workspace from the sidebar to read its conversation history and
            inspect build context.
          </p>
        </div>
      </div>
    );
  }

  const { summary, messages, workspacePath } = detail;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            aria-hidden
            className={cn("size-2 shrink-0 rounded-full", providerDotClass(summary.provider))}
          />
          <h1 className="min-w-0 truncate text-sm font-medium">{summary.title}</h1>
          {summary.archived && (
            <Badge variant="outline" className="text-[11px] text-muted-foreground">
              Archived
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {summary.provider && (
            <Badge variant="secondary" className="text-[11px]">
              {summary.provider}
            </Badge>
          )}
          <Badge variant="outline" className="text-[11px] text-muted-foreground">
            {summary.profile}
          </Badge>
          <Button
            type="button"
            variant={previewOpen ? "secondary" : "ghost"}
            size="icon-sm"
            onClick={onTogglePreview}
            aria-label={previewOpen ? "Hide simulation pane" : "Show simulation pane"}
            title={previewOpen ? "Hide simulation pane" : "Show simulation pane"}
            className="ml-1"
          >
            <PanelRight className="size-3.5" />
          </Button>
        </div>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {messages.length === 0 ? (
          <div className="grid h-full place-items-center">
            <div className="grid max-w-sm justify-items-center gap-1.5 text-center">
              <p className="text-sm font-medium">No messages yet</p>
              <p className="text-xs text-muted-foreground">
                This workspace exists on disk, but its conversation.json has no entries.
              </p>
            </div>
          </div>
        ) : (
          <div className="chat-content-lane flex flex-col gap-5 pb-4">
            {messages.map((message, index) => (
              <MessageRow key={`${summary.key}-${index}`} message={message} />
            ))}
          </div>
        )}
      </div>

      <footer className="flex h-9 shrink-0 items-center justify-between gap-3 border-t px-4 text-xs text-muted-foreground">
        <div className="flex min-w-0 items-center gap-1.5" title={workspacePath}>
          <FolderOpen aria-hidden className="size-3.5 shrink-0 opacity-70" />
          <span className="truncate font-mono text-[11px]">{workspacePath}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Lock aria-hidden className="size-3 opacity-70" />
          <span>Read-only · {messages.length} messages</span>
        </div>
      </footer>
    </div>
  );
}

function MessageRow({ message }: { message: Message }) {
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
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>Agent error</AlertTitle>
        <AlertDescription className="whitespace-pre-wrap font-mono text-xs">
          {message.text}
        </AlertDescription>
      </Alert>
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
        <div className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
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
    <div data-message-role="assistant" className="group flex flex-col items-start gap-1">
      <div className="flex items-center gap-1.5 px-0.5 text-xs text-muted-foreground">
        <span
          aria-hidden
          className={cn("size-2 shrink-0 rounded-full", providerDotClass(message.author))}
        />
        <span className="font-medium text-foreground/85">{message.author}</span>
      </div>
      <div className="chat-markdown w-full min-w-0 text-sm">
        <Markdown remarkPlugins={[remarkGfm]}>{message.text}</Markdown>
      </div>
      <div className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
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
    </div>
  );
}
