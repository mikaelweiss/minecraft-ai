import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Box,
  FileCode2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  Server,
  Square,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { readRenderImage, type ChatDetail } from "@/lib/lab";
import { cn } from "@/lib/utils";

interface SimulationPaneProps {
  detail: ChatDetail | null;
  onStartWorld: (chatId: string) => void;
  onStopWorld: (chatId: string) => void;
}

export function SimulationPane({
  detail,
  onStartWorld,
  onStopWorld,
}: SimulationPaneProps) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [renderSrc, setRenderSrc] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);

  const renderFiles = detail?.renderFiles ?? [];
  const newestKey = renderFiles.length > 0 ? `${renderFiles[0].name}:${renderFiles[0].modifiedMs}` : "";

  // Reset selection when switching chats or when a newer render arrives.
  useEffect(() => {
    if (!detail || renderFiles.length === 0) {
      setSelectedName(null);
      setRenderSrc(null);
      setRenderError(null);
      return;
    }
    setSelectedName((prev) => {
      if (prev && renderFiles.some((f) => f.name === prev)) {
        return prev;
      }
      return renderFiles[0].name;
    });
  }, [detail?.summary.id, newestKey]);

  // Auto-switch to the newest file when a build updates renders.
  useEffect(() => {
    if (renderFiles.length > 0) {
      setSelectedName(renderFiles[0].name);
    }
  }, [newestKey]);

  const selectedFile = useMemo(
    () => renderFiles.find((f) => f.name === selectedName) ?? renderFiles[0] ?? null,
    [renderFiles, selectedName],
  );

  // Re-fetch image whenever selected file or its modifiedMs/size changes.
  useEffect(() => {
    if (!detail || !selectedFile) {
      setRenderSrc(null);
      return;
    }
    let active = true;
    setRenderError(null);
    void readRenderImage(detail.summary.id, selectedFile.name)
      .then((url) => {
        if (active) setRenderSrc(url);
      })
      .catch((err: unknown) => {
        if (active) setRenderError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [detail?.summary.id, selectedFile?.name, selectedFile?.modifiedMs, selectedFile?.size]);

  useEffect(() => {
    if (detail?.world.state !== "running") {
      setStopping(false);
    }
  }, [detail?.world.state, detail?.summary.id]);

  if (!detail) {
    return (
      <aside
        aria-label="Test world and renders"
        className="flex h-full min-h-0 flex-col bg-background"
      >
        <header className="flex h-10 shrink-0 items-center gap-1.5 border-b px-3.5">
          <Box aria-hidden className="size-3.5 text-muted-foreground" />
          <span className="text-sm font-medium">Test World</span>
        </header>
        <div className="grid flex-1 place-items-center p-6 text-center text-xs text-muted-foreground">
          Select or create a chat to inspect its test world and renders.
        </div>
      </aside>
    );
  }

  const { world, manifest, trials, schematics } = detail;
  const isRunning = world.state === "running";
  const isStarting = world.state === "starting";

  return (
    <aside
      aria-label="Test world and renders"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3.5">
        <div className="flex items-center gap-1.5">
          <Server aria-hidden className="size-3.5 text-muted-foreground" />
          <span className="text-sm font-medium">Test World</span>
        </div>
        <WorldBadge state={world.state} />
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <section aria-label="Test world controls" className="grid gap-2.5">
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium">
                <span
                  aria-hidden
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    isRunning
                      ? "bg-status-done"
                      : isStarting
                        ? "animate-pulse bg-status-working"
                        : "bg-muted-foreground/45",
                  )}
                />
                <span>
                  {isRunning ? "Running" : isStarting ? "Starting…" : "Stopped"}
                </span>
                {world.pid && (
                  <span className="font-mono text-[11px] font-normal text-muted-foreground tabular-nums">
                    pid {world.pid}
                  </span>
                )}
              </div>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                localhost:{world.port} · RCON {world.rconPort}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {isRunning ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={stopping}
                  onClick={() => {
                    setStopping(true);
                    onStopWorld(detail.summary.id);
                  }}
                >
                  {stopping ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Square className="size-3 fill-current" />
                  )}
                  Stop
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={isStarting}
                  onClick={() => onStartWorld(detail.summary.id)}
                >
                  {isStarting ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Play className="size-3 fill-current" />
                  )}
                  {isStarting ? "Starting" : "Start"}
                </Button>
              )}
            </div>
          </div>

          {world.tickInfo && (
            <div className="rounded-lg border bg-card px-3 py-2 text-xs">
              <div className="text-[11px] text-muted-foreground">Tick status</div>
              <div className="mt-0.5 font-mono text-[11.5px] leading-relaxed text-foreground/90">
                {world.tickInfo}
              </div>
              {world.players && (
                <div className="mt-1 text-[11px] text-muted-foreground">{world.players}</div>
              )}
            </div>
          )}

          {world.error && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription className="text-xs whitespace-pre-wrap">
                {world.error}
              </AlertDescription>
            </Alert>
          )}
        </section>

        <section aria-label="Latest renders" className="grid gap-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ImageIcon aria-hidden className="size-3.5" />
              Renders
              {renderFiles.length > 0 && (
                <span className="tabular-nums opacity-75">({renderFiles.length})</span>
              )}
            </h2>
            {selectedFile && (
              <span className="font-mono text-[10.5px] text-muted-foreground">
                {selectedFile.name}
              </span>
            )}
          </div>

          {renderFiles.length === 0 ? (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-lg border border-dashed bg-card/50 p-4 text-center">
              <ImageIcon aria-hidden className="mb-2 size-6 text-muted-foreground/45" />
              <p className="text-xs font-medium text-foreground/80">No renders yet</p>
              <p className="mt-1 max-w-[220px] text-[11.5px] leading-relaxed text-muted-foreground">
                Renders in <code className="font-mono">workspace/out/*.png</code> appear here
                automatically as builds run.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border bg-card">
                {renderError ? (
                  <p className="px-4 text-center text-xs text-destructive">{renderError}</p>
                ) : renderSrc ? (
                  <img
                    src={renderSrc}
                    alt={selectedFile?.name ?? "Build render"}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">Loading render…</p>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                {renderFiles.map((file) => (
                  <Button
                    key={file.name}
                    type="button"
                    size="xs"
                    variant={selectedFile?.name === file.name ? "secondary" : "outline"}
                    onClick={() => setSelectedName(file.name)}
                    className="font-mono text-[11px]"
                  >
                    {file.name.replace(/\.png$/, "")}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </section>

        {manifest && (
          <section aria-label="Build output" className="grid gap-2">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Layers aria-hidden className="size-3.5" />
                Latest build
              </h2>
              {manifest.lintOk !== null && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs font-medium",
                    manifest.lintErrors > 0
                      ? "text-status-failed"
                      : manifest.lintWarnings > 0
                        ? "text-status-attention"
                        : "text-status-done",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 rounded-full",
                      manifest.lintErrors > 0
                        ? "bg-status-failed"
                        : manifest.lintWarnings > 0
                          ? "bg-status-attention"
                          : "bg-status-done",
                    )}
                  />
                  {manifest.lintErrors > 0
                    ? `${manifest.lintErrors} lint error${manifest.lintErrors === 1 ? "" : "s"}`
                    : manifest.lintWarnings > 0
                      ? `${manifest.lintWarnings} warning${manifest.lintWarnings === 1 ? "" : "s"}`
                      : "Lint passed"}
                </span>
              )}
            </div>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border text-xs">
              <StatCell label="Schematic" value={manifest.label ?? "build.litematic"} />
              <StatCell
                label="Dimensions"
                value={
                  manifest.bounds
                    ? `${manifest.bounds.width}×${manifest.bounds.height}×${manifest.bounds.depth}`
                    : "—"
                }
                mono
              />
              <StatCell
                label="Blocks"
                value={manifest.blockCount !== null ? manifest.blockCount.toLocaleString() : "—"}
                mono
              />
              <StatCell
                label="Entities"
                value={
                  manifest.entityCount !== null ? manifest.entityCount.toLocaleString() : "0"
                }
                mono
              />
            </dl>
          </section>
        )}

        {(trials.length > 0 || schematics.length > 0) && (
          <section aria-label="Workspace files" className="grid gap-2">
            <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <FileCode2 aria-hidden className="size-3.5" />
              Workspace artifacts
            </h2>
            <div className="grid gap-2 rounded-lg border bg-card p-2.5 text-xs">
              {schematics.length > 0 && (
                <div className="grid gap-1">
                  <span className="text-[11px] text-muted-foreground">
                    Schematics ({schematics.length})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {schematics.map((file) => (
                      <span
                        key={file}
                        className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85"
                      >
                        {file}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {trials.length > 0 && (
                <div className="grid gap-1">
                  <span className="text-[11px] text-muted-foreground">
                    Java trials ({trials.length})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {trials.map((trial) => (
                      <span
                        key={trial}
                        className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85"
                      >
                        {trial}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}

function WorldBadge({ state }: { state: string }) {
  if (state === "running") {
    return (
      <Badge variant="secondary" className="gap-1.5 text-[11px] text-status-done">
        <span className="size-1.5 rounded-full bg-status-done" />
        Running
      </Badge>
    );
  }
  if (state === "starting") {
    return (
      <Badge variant="secondary" className="gap-1.5 text-[11px] text-status-working">
        <Loader2 className="size-3 animate-spin" />
        Starting
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[11px] text-muted-foreground">
      Stopped
    </Badge>
  );
}

function StatCell({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="bg-card px-2.5 py-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-medium", mono && "font-mono tabular-nums")}>
        {value}
      </dd>
    </div>
  );
}
