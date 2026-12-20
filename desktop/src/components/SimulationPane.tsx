import { useEffect, useState } from "react";
import {
  Box,
  Compass,
  FileCode2,
  Image as ImageIcon,
  Layers,
  MapPin,
  Play,
  RotateCcw,
  StepForward,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatDimension,
  readPreviewImage,
  type ChatDetail,
} from "@/lib/chats";
import { cn } from "@/lib/utils";

type PaneTab = "simulation" | "renders";

interface SimulationPaneProps {
  detail: ChatDetail | null;
}

export function SimulationPane({ detail }: SimulationPaneProps) {
  const [tab, setTab] = useState<PaneTab>("simulation");
  const [selectedRender, setSelectedRender] = useState<string | null>(null);
  const [renderSrc, setRenderSrc] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const renderFiles = detail?.renderFiles ?? [];
  const hasRenders = renderFiles.length > 0;

  useEffect(() => {
    setTab("simulation");
    setSelectedRender(detail?.renderFiles[0] ?? null);
    setRenderSrc(null);
    setRenderError(null);
  }, [detail?.summary.key]);

  useEffect(() => {
    if (tab !== "renders" || !detail || !selectedRender) return;
    let active = true;
    setRenderError(null);
    void readPreviewImage(detail.summary.profile, detail.summary.id, selectedRender)
      .then((url) => {
        if (active) setRenderSrc(url);
      })
      .catch((err: unknown) => {
        if (active) setRenderError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [tab, detail?.summary.profile, detail?.summary.id, selectedRender]);

  return (
    <aside
      aria-label="Simulation preview"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3.5">
        <div className="flex items-center gap-1.5">
          <Box aria-hidden className="size-3.5 text-muted-foreground" />
          <span className="text-sm font-medium">Simulation</span>
        </div>

        {hasRenders && (
          <div
            role="tablist"
            aria-label="Preview view"
            className="flex items-center gap-0.5 rounded-lg bg-foreground/[0.05] p-[2px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "simulation"}
              onClick={() => setTab("simulation")}
              className={cn(
                "h-6 rounded-md px-2 text-xs transition-colors",
                tab === "simulation"
                  ? "bg-background font-medium text-foreground shadow-xs dark:bg-input/40"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Viewport
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "renders"}
              onClick={() => setTab("renders")}
              className={cn(
                "flex h-6 items-center gap-1 rounded-md px-2 text-xs transition-colors",
                tab === "renders"
                  ? "bg-background font-medium text-foreground shadow-xs dark:bg-input/40"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ImageIcon aria-hidden className="size-3" />
              Renders
            </button>
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {tab === "renders" && hasRenders ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1">
              {renderFiles.map((file) => (
                <Button
                  key={file}
                  type="button"
                  size="xs"
                  variant={selectedRender === file ? "secondary" : "outline"}
                  onClick={() => setSelectedRender(file)}
                >
                  {file.replace(/\.png$/, "")}
                </Button>
              ))}
            </div>
            <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border bg-card">
              {renderError ? (
                <p className="px-4 text-center text-xs text-destructive">{renderError}</p>
              ) : renderSrc ? (
                <img
                  src={renderSrc}
                  alt={selectedRender ?? "Schematic render"}
                  className="h-full w-full object-contain"
                />
              ) : (
                <p className="text-xs text-muted-foreground">Loading render…</p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="relative flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed bg-card/60 p-4 text-center">
              <IsometricGridSvg />
              <div className="relative z-10 grid justify-items-center gap-1.5">
                <Badge variant="outline" className="bg-background/85 text-[11px] backdrop-blur-xs">
                  Simulation view placeholder
                </Badge>
                <p className="max-w-[230px] text-xs leading-relaxed text-muted-foreground">
                  {detail?.manifest?.label
                    ? `Ready for ${detail.manifest.label} tick playback and 3D block inspection.`
                    : "GameTestServer tick playback and 3D schematic preview will render here."}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-2">
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  disabled
                  aria-label="Play simulation"
                  title="Simulation playback coming soon"
                >
                  <Play />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled
                  aria-label="Step one tick"
                  title="Step tick coming soon"
                >
                  <StepForward />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled
                  aria-label="Reset simulation"
                  title="Reset coming soon"
                >
                  <RotateCcw />
                </Button>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                tick 0 · 20 tps
              </span>
            </div>
          </div>
        )}

        {detail?.manifest && (
          <section aria-label="Build output" className="grid gap-2">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Layers aria-hidden className="size-3.5" />
                Build output
              </h2>
              {detail.manifest.lintOk !== null && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs font-medium",
                    detail.manifest.lintErrors > 0
                      ? "text-status-failed"
                      : detail.manifest.lintWarnings > 0
                        ? "text-status-attention"
                        : "text-status-done",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 rounded-full",
                      detail.manifest.lintErrors > 0
                        ? "bg-status-failed"
                        : detail.manifest.lintWarnings > 0
                          ? "bg-status-attention"
                          : "bg-status-done",
                    )}
                  />
                  {detail.manifest.lintErrors > 0
                    ? `${detail.manifest.lintErrors} lint error${detail.manifest.lintErrors === 1 ? "" : "s"}`
                    : detail.manifest.lintWarnings > 0
                      ? `${detail.manifest.lintWarnings} warning${detail.manifest.lintWarnings === 1 ? "" : "s"}`
                      : "Lint passed"}
                </span>
              )}
            </div>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border text-xs">
              <StatCell label="Schematic" value={detail.manifest.label ?? "build.litematic"} />
              <StatCell
                label="Dimensions"
                value={
                  detail.manifest.bounds
                    ? `${detail.manifest.bounds.width}×${detail.manifest.bounds.height}×${detail.manifest.bounds.depth}`
                    : "—"
                }
                mono
              />
              <StatCell
                label="Blocks"
                value={
                  detail.manifest.blockCount !== null
                    ? detail.manifest.blockCount.toLocaleString()
                    : "—"
                }
                mono
              />
              <StatCell
                label="Entities"
                value={
                  detail.manifest.entityCount !== null
                    ? detail.manifest.entityCount.toLocaleString()
                    : "0"
                }
                mono
              />
            </dl>
          </section>
        )}

        {detail && (detail.trials.length > 0 || detail.schematics.length > 0) && (
          <section aria-label="Workspace files" className="grid gap-2">
            <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <FileCode2 aria-hidden className="size-3.5" />
              Workspace artifacts
            </h2>
            <div className="grid gap-2 rounded-lg border bg-card p-2.5 text-xs">
              {detail.schematics.length > 0 && (
                <div className="grid gap-1">
                  <span className="text-[11px] text-muted-foreground">
                    Schematics &amp; areas ({detail.schematics.length})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {detail.schematics.map((file) => (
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
              {detail.trials.length > 0 && (
                <div className="grid gap-1">
                  <span className="text-[11px] text-muted-foreground">
                    Java simulation trials ({detail.trials.length})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {detail.trials.map((trial) => (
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

        {detail?.context && (
          <section aria-label="World context" className="grid gap-2">
            <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Compass aria-hidden className="size-3.5" />
              Last world context
            </h2>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border text-xs">
              <StatCell label="Dimension" value={formatDimension(detail.context.dimension)} />
              <StatCell
                label="Mode"
                value={
                  detail.context.mode
                    ? detail.context.mode.charAt(0).toUpperCase() + detail.context.mode.slice(1)
                    : "—"
                }
              />
              <StatCell
                label="Player"
                value={detail.context.player ? detail.context.player.join(", ") : "—"}
                mono
              />
              <StatCell
                label="Guide marks"
                value={String(detail.context.markCount)}
                mono
              />
            </dl>

            {detail.context.schematics.length > 0 && (
              <div className="grid gap-1.5 pt-1">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <MapPin aria-hidden className="size-3" />
                  Litematica placements ({detail.context.schematics.length})
                </p>
                <ul className="divide-y rounded-lg border bg-card text-xs">
                  {detail.context.schematics.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                    >
                      <span className="min-w-0 truncate font-medium">{item.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {item.origin ? item.origin.join(", ") : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

function StatCell({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="bg-card px-2.5 py-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-medium", mono && "font-mono tabular-nums")}>
        {value}
      </dd>
    </div>
  );
}

function IsometricGridSvg() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 320 240"
      className="pointer-events-none absolute inset-0 h-full w-full text-foreground/[0.08]"
    >
      <g stroke="currentColor" strokeWidth="1" fill="none">
        {Array.from({ length: 9 }, (_, i) => {
          const offset = (i - 4) * 24;
          return (
            <g key={i}>
              <line x1={160 + offset - 120} y1={130 + offset * 0.5 - 60} x2={160 + offset + 120} y2={130 + offset * 0.5 + 60} />
              <line x1={160 + offset + 120} y1={130 - offset * 0.5 - 60} x2={160 + offset - 120} y2={130 - offset * 0.5 + 60} />
            </g>
          );
        })}
        <polygon
          points="160,64 204,86 160,108 116,86"
          className="fill-status-done/12 stroke-status-done/40"
        />
        <polygon
          points="116,86 160,108 160,154 116,132"
          className="fill-foreground/[0.04] stroke-foreground/20"
        />
        <polygon
          points="204,86 160,108 160,154 204,132"
          className="fill-foreground/[0.07] stroke-foreground/20"
        />
      </g>
    </svg>
  );
}
