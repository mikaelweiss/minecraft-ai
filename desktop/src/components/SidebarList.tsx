// Adapted from Aspen Grove's SidebarList.tsx (same author, Apache-2.0)
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const PRESS =
  "transform-gpu transition-[background-color,color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]";
const PRESSED = "active:[transform:scale3d(0.988,0.988,1)]";
const PILL =
  "flex h-[33px] w-full cursor-pointer items-center gap-2 rounded-[13px] px-2.5 text-left text-xs";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-ring";

export interface SidebarRowProps extends ComponentProps<"div"> {
  current?: boolean;
}

export function SidebarRow({ current = false, className, ...props }: SidebarRowProps) {
  return (
    <div
      data-sidebar-row
      className={cn(
        "group/row relative flex h-[33px] min-w-0 items-center rounded-[13px] has-[[data-row-press]:active]:[transform:scale3d(0.988,0.988,1)]",
        PRESS,
        current
          ? "sidebar-tab-active text-sidebar-foreground"
          : "text-sidebar-foreground/75 hover:bg-accent hover:text-sidebar-foreground",
        className,
      )}
      {...props}
    />
  );
}

export interface SidebarRowButtonProps extends ComponentProps<"button"> {
  current?: boolean;
}

export function SidebarRowButton({
  current = false,
  className,
  type = "button",
  ...props
}: SidebarRowButtonProps) {
  return (
    <button
      type={type}
      data-row-press
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[13px] px-2.5 text-left text-xs",
        FOCUS,
        className,
      )}
      {...props}
    />
  );
}

export interface SidebarItemProps extends Omit<ComponentProps<"button">, "children"> {
  label: string;
  current?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  labelClassName?: string;
  rowClassName?: string;
}

export function SidebarItem({
  label,
  current = false,
  leading,
  trailing,
  labelClassName,
  rowClassName,
  ...props
}: SidebarItemProps) {
  return (
    <SidebarRow current={current} className={rowClassName}>
      <SidebarRowButton current={current} {...props}>
        {leading}
        <FadingLabel text={label} className={labelClassName} />
        {trailing}
      </SidebarRowButton>
    </SidebarRow>
  );
}

export function SidebarSectionLabel({
  tone,
  count,
  className,
  children,
  ...props
}: ComponentProps<"p"> & { tone?: string; count?: number }) {
  return (
    <p
      className={cn(
        "flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium",
        tone ?? "text-muted-foreground/75",
        className,
      )}
      {...props}
    >
      {children}
      {count !== undefined && <span className="tabular-nums opacity-70">{count}</span>}
    </p>
  );
}

export function SidebarList({ className, ...props }: ComponentProps<"ul">) {
  return <ul role="list" className={cn("flex flex-col gap-[2.5px]", className)} {...props} />;
}

export function SidebarSection({
  label,
  tone,
  count,
  showLabel = true,
  className,
  children,
  ...props
}: Omit<ComponentProps<"section">, "children"> & {
  label?: string;
  tone?: string;
  count?: number;
  showLabel?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className={className} {...props}>
      {label && showLabel && (
        <SidebarSectionLabel tone={tone} count={count}>
          {label}
        </SidebarSectionLabel>
      )}
      <SidebarList>{children}</SidebarList>
    </section>
  );
}

export function SidebarActionRow({
  className,
  type = "button",
  ...props
}: ComponentProps<"button">) {
  return (
    <button
      type={type}
      className={cn(
        PILL,
        PRESS,
        PRESSED,
        FOCUS,
        "text-muted-foreground hover:bg-accent hover:text-sidebar-foreground disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarFold({
  label,
  count,
  open,
  onToggle,
  className,
  children,
  ...props
}: Omit<ComponentProps<"section">, "children"> & {
  label: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className={className} {...props}>
      <SidebarActionRow aria-expanded={open} onClick={onToggle}>
        <ChevronRight
          aria-hidden
          className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
        />
        <span>{label}</span>
        {count !== undefined && <span className="tabular-nums opacity-70">{count}</span>}
      </SidebarActionRow>
      {open && <div className="mt-[2.5px]">{children}</div>}
    </section>
  );
}

const HOVER_SCROLL_DELAY_MS = 350;
const SIDEBAR_LEFT_FADE_PX = 6;

export function FadingLabel({ text, className }: { text: string; className?: string }) {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [pan, setPan] = useState<{ shift: number; duration: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const panRef = useRef(pan);
  panRef.current = pan;

  useEffect(() => {
    const row = viewportRef.current?.closest("[data-sidebar-row]");
    if (!row) return;
    const onEnter = () => setHovered(true);
    const onLeave = () => setHovered(false);
    row.addEventListener("mouseenter", onEnter);
    row.addEventListener("mouseleave", onLeave);
    return () => {
      row.removeEventListener("mouseenter", onEnter);
      row.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const label = textRef.current;
    if (!viewport || !label) return;
    const measure = () => {
      const viewW = viewport.clientWidth - SIDEBAR_LEFT_FADE_PX;
      setOverflows(label.scrollWidth > viewW + 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [text]);

  useLayoutEffect(() => {
    if (!hovered) {
      if (panRef.current) {
        setPanning(false);
        const timer = window.setTimeout(() => setPan(null), 240);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    const viewport = viewportRef.current;
    const label = textRef.current;
    if (!viewport || !label) return;
    const viewW = viewport.clientWidth - SIDEBAR_LEFT_FADE_PX;
    const textW = label.scrollWidth;
    if (textW <= viewW + 1) {
      setPan(null);
      setPanning(false);
      return;
    }
    const shift = Math.ceil(textW - Math.max(0, viewW - 10));
    const duration = Math.max(1.5, shift / 24);
    let frame1 = 0;
    let frame2 = 0;
    const delay = window.setTimeout(() => {
      setPanning(false);
      setPan({ shift, duration });
      frame1 = requestAnimationFrame(() => {
        frame2 = requestAnimationFrame(() => setPanning(true));
      });
    }, HOVER_SCROLL_DELAY_MS);
    return () => {
      window.clearTimeout(delay);
      cancelAnimationFrame(frame1);
      cancelAnimationFrame(frame2);
    };
  }, [hovered, text]);

  const textStyle: CSSProperties | undefined = pan
    ? {
        transform: `translate3d(${panning ? -pan.shift : 0}px, 0, 0)`,
        transition: panning
          ? `transform ${pan.duration}s cubic-bezier(0.25, 0.1, 0.25, 1)`
          : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        willChange: "transform",
      }
    : undefined;

  const maskClass = pan
    ? "[mask-image:linear-gradient(to_right,transparent_0px,black_6px,black_calc(100%-10px),transparent_100%)]"
    : overflows
      ? "[mask-image:linear-gradient(to_right,black_calc(100%-18px),transparent_100%)]"
      : undefined;

  return (
    <span
      ref={viewportRef}
      className={cn(
        "relative -ml-[6px] min-w-0 flex-1 overflow-hidden pl-[6px]",
        maskClass,
      )}
    >
      <span ref={textRef} style={textStyle} className={cn("inline-block whitespace-nowrap", className)}>
        {text}
      </span>
    </span>
  );
}
