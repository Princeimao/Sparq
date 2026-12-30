"use client";
import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { CalendarOff, ArrowUpRight, Trash2, Plus } from "lucide-react";
import { toast } from "sonner";
import { getOnboarding } from "@/lib/onboarding";
import {
  addTimeOff,
  listTimeOff,
  listStaff,
  listResources,
  removeTimeOff,
  type TimeOff,
} from "@/lib/resources";
import { useConfirm } from "@/components/ui/confirm";

export default function Holidays() {
  const [blocks, setBlocks] = useState<TimeOff[]>([]);
  const [options, setOptions] = useState<{ name: string; value: string }[]>([]);
  const [zone, setZone] = useState("");
  const [scope, setScope] = useState("");
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [version, refresh] = useState(0);
  const confirm = useConfirm();
  useEffect(() => {
    let live = true;
    Promise.all([listTimeOff(), listStaff(), listResources(), getOnboarding()])
      .then(([list, staff, resources, profile]) => {
        if (!live) return;
        setBlocks(list);
        const choices = [
          ...staff.map((p) => ({ name: p.name, value: "staff:" + p.id })),
          ...resources.map((r) => ({ name: r.name, value: "resource:" + r.id })),
        ];
        setOptions(choices);
        const selected = new URLSearchParams(window.location.search).get("scope");
        if (!version && selected && choices.some((o) => o.value === selected)) setScope(selected);
        setZone(profile.timezone || "Asia/Kolkata");
        setError("");
      })
      .catch(() => {
        if (live) setError("Could not load holidays.");
      });
    return () => {
      live = false;
    };
  }, [version]);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !zone) return;
    const [kind, id] = scope.split(":");
    setBusy(true);
    try {
      await addTimeOff({
        startDate: start,
        endDate: end || start,
        reason: name.trim(),
        ...(kind === "staff"
          ? { staffId: id }
          : kind === "resource"
            ? { resourceId: id }
            : { everyone: true }),
      });
      toast.success("Closure saved");
      setName("");
      setStart("");
      setEnd("");
      refresh((n) => n + 1);
    } catch (err) {
      toast.error(
        (err as { response?: { data?: { error?: string } } }).response?.data?.error ??
          "Could not save closure",
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove(t: TimeOff) {
    if (
      !(await confirm({
        title: "Remove this closure?",
        body: "Available time in this period will be open for booking again.",
        confirmLabel: "Reopen",
        tone: "danger",
      }))
    )
      return;
    try {
      await removeTimeOff(t.id);
      setBlocks((items) => items.filter((b) => b.id !== t.id));
      toast.success("Closure removed");
    } catch {
      toast.error("Could not remove closure");
    }
  }
  const day = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: zone || "UTC" });
  const range = (t: TimeOff) => {
    const opts = { timeZone: zone, month: "short", day: "numeric", year: "numeric" } as const;
    const first = new Date(t.startDate),
      last = new Date(+new Date(t.endDate) - 1);
    const a = first.toLocaleDateString("en-US", opts),
      b = last.toLocaleDateString("en-US", opts);
    const clock = (d: Date) =>
      d.toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
    if (clock(first) === "00:00" && clock(last) === "23:59") return a === b ? a : a + " – " + b;
    return a + " · " + clock(first) + " – " + (a === b ? "" : b + " · ") + clock(new Date(t.endDate));
  };
  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <div className="flex flex-wrap items-center gap-4 justify-between">
        <div>
          <p className="sp-label mb-2">Availability</p>
          <h1>Holidays & leave</h1>
        </div>
        <Link href="/calendar" className="sp-btn">
          Calendar <ArrowUpRight size={16} />
        </Link>
      </div>
      {error && (
        <button className="sp-btn" onClick={() => refresh((n) => n + 1)}>
          {error} Retry
        </button>
      )}
      <div className="grid items-start lg:grid-cols-[.85fr_1.15fr] gap-6">
        <form className="sp-fields studio-panel" onSubmit={save}>
          <h2>Plan a closure</h2>
          <p>
            Block full days in {zone || "your business time zone"}. Existing bookings must be moved or
            cancelled first.
          </p>
          <label>
            Holiday or reason
            <input
              required
              maxLength={300}
              placeholder="e.g. New Year’s Day"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Applies to
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">Entire business</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.name} · {o.value.split(":")[0]}
                </option>
              ))}
            </select>
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label>
              First day
              <input
                type="date"
                required
                min={day(new Date())}
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  if (e.target.value > end) setEnd(e.target.value);
                }}
              />
            </label>
            <label>
              Last day
              <input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          <button className="sp-btn mt-5 w-full" disabled={busy || !zone || !name.trim()}>
            <Plus size={16} />
            {busy ? "Saving…" : "Add closure"}
          </button>
        </form>
        <section className="studio-panel">
          <h2>Upcoming time off</h2>
          <p>All dates and times are shown in {zone || "your business time zone"}.</p>
          {!zone && !error ? "Loading…" : null}
          {zone && !blocks.length && (
            <div className="py-14 flex flex-col items-center gap-3 text-stone-500">
              <CalendarOff />
              No upcoming closures
            </div>
          )}
          <AnimatePresence initial={false}>
            {blocks.map((t) => (
              <motion.div
                layout
                key={t.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="flex items-center gap-3 border-t border-stone-200 py-5"
              >
                <div className="flex-1 min-w-0">
                  <div className="sp-label mb-1">
                    {t.staff?.name ?? t.resource?.name ?? "Entire business"}
                  </div>
                  <strong className="block truncate text-base">{t.reason || "Time off"}</strong>
                  {range(t)}
                </div>
                <button
                  className="sp-icon"
                  aria-label={`Remove ${t.reason ?? "closure"}`}
                  onClick={() => remove(t)}
                >
                  <Trash2 size={16} />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </section>
      </div>
    </div>
  );
}
