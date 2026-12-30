"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { StudioEditor } from "@/components/StudioEditor";
import { Button } from "@/components/ui/button";
import { FuseButton } from "@/components/bits/FuseButton";
import { SuccessCheck } from "./Celebration";

export interface WizardStepDef<T> {
  id: string;
  title: string;
  hint?: string;
  /** Render step body. Must call onChange for every field it edits. */
  render: (data: T, onChange: (patch: Partial<T>) => void) => React.ReactNode;
  /** Return an error string to block advancing, or null when valid. */
  validate?: (data: T) => string | null;
}

export interface WizardSuccess {
  title: string;
  message: string;
}

interface WizardDialogProps<T> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  steps: WizardStepDef<T>[];
  initialData: T;
  submitLabel?: string;
  /** Persist. Throw / return error string on failure. */
  onSubmit: (data: T) => Promise<WizardSuccess | void>;
  /** Called with the success payload so lists can refresh. */
  onDone?: () => void;
  /** Reset to a fresh draft after "Create another". */
  freshData?: () => T;
}

/**
 * Reusable multi-step creation dialog: animated progress, slide
 * transitions, per-step validation and a celebratory success state.
 */
export function WizardDialog<T>({
  open,
  onOpenChange,
  title,
  subtitle,
  steps,
  initialData,
  submitLabel = "Create",
  onSubmit,
  onDone,
  freshData,
}: WizardDialogProps<T>) {
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(0);

  const [data, setData] = useState<T>(initialData);
  const [prevOpen, setPrevOpen] = useState(open);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<WizardSuccess | null>(null);

  // Reset the draft when the dialog transitions from closed → open.
  // (Render-time adjustment — the React-endorsed pattern for derived state.)
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setData(freshData ? freshData() : initialData);
      setStep(0);

      setError(null);
      setSubmitting(false);
      setSuccess(null);
    }
  }

  const patch = (p: Partial<T>) => {
    setData((d) => ({ ...d, ...p }));
    setError(null);
  };

  const go = (next: number) => {
    setStep(next);
    setError(null);
  };

  const next = () => {
    const problem = steps[step]?.validate?.(data) ?? null;
    if (problem) {
      setError(problem);
      return;
    }
    go(Math.min(step + 1, steps.length - 1));
  };

  const submit = async () => {
    for (const [index, entry] of steps.entries()) {
      const problem = entry.validate?.(data);
      if (problem) {
        go(index);
        setError(problem);
        return;
      }
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await onSubmit(data);
      setSuccess(result ?? { title: "Created", message: "All done — looking good." });

      onDone?.();
    } catch (e: unknown) {
      const msg =
        (e as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        (e instanceof Error ? e.message : null) ??
        "Something went wrong. Try again.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const close = (v: boolean) => {
    if (submitting) return;
    onOpenChange(v);
  };

  const last = step === steps.length - 1;
  const current = steps[step];

  return (
    <StudioEditor
      open={open}
      close={() => close(false)}
      title={success?.title ?? title}
      steps={steps.map((s) => s.title)}
      step={step}
      hint={current?.hint ?? subtitle}
      busy={submitting}
      back={go}
      done={!!success}
    >
      <div>
        {success ? (
          <div className="relative flex flex-col items-center py-6 text-center">
            <SuccessCheck />

            <p className="mt-4 text-sm text-muted-foreground max-w-xs">{success.message}</p>
            <div className="mt-6 flex gap-2">
              <Button variant="outline" className="rounded-full" onClick={() => close(false)}>
                Done
              </Button>
              {freshData && (
                <Button
                  className="rounded-full bg-ink text-white hover:bg-ink/90"
                  onClick={() => {
                    setData(freshData());
                    setStep(0);
                    setSuccess(null);
                  }}
                >
                  Create another
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="min-h-52">{current?.render(data, patch)}</div>
            {error && (
              <motion.p
                key={error}
                initial={reduceMotion ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                role="alert"
                className="mt-3 text-xs font-medium text-destructive"
              >
                {error}
              </motion.p>
            )}

            <div className="mt-5 flex items-center justify-between">
              <Button
                variant="ghost"
                className={step === 0 ? "invisible" : "rounded-full"}
                disabled={step === 0 || submitting}
                onClick={() => go(step - 1)}
              >
                <ArrowLeft className="size-4 mr-1.5" /> Back
              </Button>
              {last ? (
                <FuseButton onClick={submit} disabled={submitting} ariaLabel={submitLabel}>
                  {submitting && <Loader2 className="size-4 animate-spin" />}
                  {submitting ? "Creating…" : submitLabel}
                </FuseButton>
              ) : (
                <Button onClick={next} className="rounded-full bg-ink text-white hover:bg-ink/90">
                  Continue <ArrowRight className="size-4 ml-1.5" />
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </StudioEditor>
  );
}
