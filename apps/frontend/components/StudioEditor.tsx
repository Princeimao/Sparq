"use client";
import { useWorkspaceClock } from "./WorkspaceClock";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Props = {
  open: boolean;
  close: () => void;
  title: string;
  steps: string[];
  step: number;
  hint?: string;
  summary?: ReactNode;
  children: ReactNode;
  back: (step: number) => void;
  busy: boolean;
  done?: boolean;
};
export function StudioEditor({
  open,
  close,
  title,
  steps,
  step,
  hint,
  summary,
  children,
  back,
  busy,
  done,
}: Props) {
  const { night } = useWorkspaceClock();
  const reduce = useReducedMotion();
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent
        className="sp-editor"
        showCloseButton={false}
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <header>
          <button
            className="inline-flex items-center gap-2 text-sm text-ink min-h-11"
            onClick={close}
            disabled={busy}
            aria-label="Back to workspace"
          >
            <ArrowLeft size={19} /> Workspace
          </button>
          <button className="sp-exit" onClick={close} disabled={busy}>
            {done ? "Done" : "Cancel"}
          </button>
        </header>
        <div className="sp-editor-body">
          <aside data-night={night}>
            <p className="sp-label">{done ? "Saved" : `Step 0${step + 1} of 0${steps.length}`}</p>
            <DialogTitle>{title}</DialogTitle>
            <nav aria-label="Progress">
              {steps.map((s, i) => (
                <button
                  key={s + i}
                  disabled={i >= step || busy || done}
                  aria-current={i === step && !done ? "step" : undefined}
                  onClick={() => back(i)}
                >
                  <motion.span animate={{ scale: reduce || i !== step ? 1 : [0.8, 1.18, 1] }}>
                    {done || i < step ? <Check size={16} /> : i + 1}
                  </motion.span>
                  {s}
                </button>
              ))}
            </nav>
            {summary}
          </aside>
          <div className="sp-stage">
            <div className="sp-progress">
              <motion.div
                initial={false}
                animate={{ scaleX: done ? 1 : (step + 1) / steps.length }}
                transition={{ type: "spring", stiffness: 320, damping: 26 }}
              />
            </div>
            <h3 aria-live="polite">{done ? "All set" : steps[step]}</h3>
            <DialogDescription>{done ? "Your changes are saved." : hint}</DialogDescription>
            <motion.div
              key={done ? "done" : step}
              initial={{ opacity: 0, x: reduce ? 0 : 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
            >
              {children}
            </motion.div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
