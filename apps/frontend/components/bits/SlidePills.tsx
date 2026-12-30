"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useSpring } from "framer-motion";
import { cn } from "@/lib/utils";

// ─── SlidePills ──────────────────────────────────────────────────────────────
// Segmented control whose active pill slides between options on a spring —
// the same "buttery" toggle used for the subscription billing cycle.
// One `id` per group so concurrent groups don't share layout animation.

export interface SlidePillOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
}

export function SlidePills<T extends string>({
  id,
  options,
  value,
  onChange,
  size = "md",
  tone = "paper",
  className,
}: {
  id: string;
  options: SlidePillOption<T>[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  tone?: "paper" | "card";
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const start = useRef<number | null>(null);
  const skipClick = useRef(false);
  const stretch = useSpring(1, { stiffness: 470, damping: 18 });
  const shift = useSpring(0, { stiffness: 520, damping: 24 });
  const reset = () => {
    start.current = null;
    stretch.set(1);
    shift.set(0);
  };

  return (
    <div
      role="tablist"
      aria-label={id}
      className={cn(
        "flex p-1 rounded-full w-fit max-w-full overflow-x-auto",
        tone === "paper" ? "bg-ink/[0.05]" : "bg-muted",
        className,
      )}
    >
      {options.map((opt, index) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            role="tab"
            aria-selected={active}
            type="button"
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => {
              const next = (
                {
                  Home: 0,
                  End: options.length - 1,
                  ArrowRight: (index + 1) % options.length,
                  ArrowLeft: (index + options.length - 1) % options.length,
                } as Record<string, number>
              )[e.key];
              if (next === undefined) return;
              e.preventDefault();
              e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
              onChange(options[next]!.value);
            }}
            style={{ touchAction: active ? "pan-y" : "manipulation" }}
            onPointerDown={(e) => {
              skipClick.current = false;
              if (!active || !e.isPrimary || e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              start.current = e.clientX;
            }}
            onPointerMove={(e) => {
              if (start.current === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const dx = e.clientX - start.current;
              if (Math.abs(dx) < 5 || reduceMotion) return;
              stretch.set(1 + Math.min(0.3, Math.abs(dx) / 300));
              shift.set(Math.tanh(dx / 70) * 14);
            }}
            onPointerCancel={reset}
            onPointerUp={(e) => {
              if (start.current === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              if (Math.abs(e.clientX - start.current) > 5) {
                skipClick.current = true;
                const tabs = e.currentTarget.parentElement!.querySelectorAll("button");
                const next = Array.from(tabs).findIndex((t) => {
                  const box = t.getBoundingClientRect();
                  return (
                    e.clientX >= box.left &&
                    e.clientX <= box.right &&
                    e.clientY >= box.top &&
                    e.clientY <= box.bottom
                  );
                });
                if (next >= 0 && next !== index) {
                  tabs[next]?.focus();
                  onChange(options[next]!.value);
                }
              }
              reset();
            }}
            onClick={(e) => {
              if (!skipClick.current || e.detail === 0) onChange(opt.value);
              skipClick.current = false;
            }}
            className={cn(
              "relative rounded-full font-medium whitespace-nowrap transition-colors duration-200",
              "focus-visible:outline-2 focus-visible:outline-brand focus-visible:outline-offset-2",
              size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-[13px]",
              active ? "text-white" : "text-ink/55 hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                style={{ scaleX: stretch, x: shift }}
                layoutId={`slide-pill-${id}`}
                transition={
                  reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 38 }
                }
                className="absolute inset-0 rounded-full bg-ink"
              />
            )}
            <span className="relative flex items-center gap-1.5">
              {opt.icon}
              {opt.label}
              {opt.badge}
            </span>
          </button>
        );
      })}
    </div>
  );
}
