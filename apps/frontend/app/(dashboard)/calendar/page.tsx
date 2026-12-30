"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SlidePills } from "@/components/bits/SlidePills";
import { listBookings, type Booking } from "@/lib/bookings";
import { listResources, listStaff, listTimeOff, type TimeOff } from "@/lib/resources";
import { BookingDrawer } from "@/components/calendar/BookingDrawer";
import { NewBookingDialog } from "@/components/calendar/NewBookingDialog";
import { DayTimeline } from "@/components/calendar/DayTimeline";
import {
  BookingCalendar,
  toCalBlocks,
  toCalBookings,
  type CalBlock,
  type CalBooking,
} from "@/components/calendar/BookingCalendar";
import { FuseButton } from "@/components/bits/FuseButton";
import { cn } from "@/lib/utils";

// ─── Helpers ────────────────────────────────────────────────────────────────

const HOUR_PX = 56;

function startOfWeek(d: Date): Date {
  const c = new Date(d);
  const dow = (c.getDay() + 6) % 7; // Monday first
  c.setDate(c.getDate() - dow);
  c.setHours(0, 0, 0, 0);
  return c;
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ─── Page ───────────────────────────────────────────────────────────────────

export default function CalendarPage() {
  const reduceMotion = useReducedMotion();
  const [staffFilter, setStaffFilter] = useState("");
  const [revision, refresh] = useState(0);
  const [blockVersion, reloadBlocks] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);

  const [view, setView] = useState<"day" | "week" | "month">("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [blocks, setBlocks] = useState<TimeOff[]>([]);
  const [staffOptions, setStaffOptions] = useState<{ id: string; name: string }[]>([]);
  const [resourceOptions, setResourceOptions] = useState<{ id: string; name: string }[]>([]);
  const [resolved, setResolved] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [slotSeed, setSlotSeed] = useState<Date | null>(null);
  const [now, setNow] = useState(() => new Date());

  const weekStart = useMemo(() => startOfWeek(anchor), [anchor]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const range = useMemo(() => {
    if (view === "day") {
      const s = new Date(anchor);
      s.setHours(0, 0, 0, 0);
      const e = new Date(anchor);
      e.setHours(23, 59, 59, 999);
      return { from: s.toISOString(), to: e.toISOString() };
    }
    if (view === "week") {
      return { from: weekStart.toISOString(), to: addDays(weekStart, 7).toISOString() };
    }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const start = addDays(first, -((first.getDay() + 6) % 7));
    return { from: start.toISOString(), to: addDays(start, 42).toISOString() };
  }, [view, anchor, weekStart]);

  const requestKey = JSON.stringify([range, staffFilter, revision]);
  const loading = requestKey !== resolved;
  const load = () => refresh((v) => v + 1);
  useEffect(() => {
    let current = true;
    async function fetchBookings() {
      const rows: Booking[] = [];
      for (let page = 1; current; page++) {
        const res = await listBookings({
          ...range,
          page,
          limit: 100,
          staffId: staffFilter || undefined,
        });
        rows.push(...res.bookings);
        if (page >= (res.pagination?.totalPages ?? 1)) break;
      }
      return rows.filter((b) => b.status !== "CANCELLED");
    }
    fetchBookings()
      .then((rows) => {
        if (current) setBookings(rows);
      })
      .catch(() => {
        if (current) {
          setBookings([]);
          toast.error("Failed to load bookings");
        }
      })
      .finally(() => {
        if (current) setResolved(requestKey);
      });
    return () => {
      current = false;
    };
  }, [requestKey, range, staffFilter]);

  useEffect(() => {
    let current = true;
    listTimeOff({ upcoming: false })
      .then((all) => {
        if (!current) return;
        const from = new Date(range.from).getTime();
        const to = new Date(range.to).getTime();
        setBlocks(
          all
            .map((t) =>
              t.allDay
                ? {
                    ...t,
                    startDate: new Date(t.allDay.start + "T00:00:00").toISOString(),
                    endDate: new Date(t.allDay.end + "T00:00:00").toISOString(),
                  }
                : t,
            )
            .filter((t) => {
              const s = new Date(t.startDate).getTime();
              const e = new Date(t.endDate).getTime();
              return (
                s < to &&
                e > from &&
                (!staffFilter || t.staffId === staffFilter || (!t.staffId && !t.resourceId))
              );
            }),
        );
      })
      .catch(() => {
        if (!current) return;
        setBlocks([]);
        toast.error("Could not load holidays and leave.");
      });
    return () => {
      current = false;
    };
  }, [range, staffFilter, blockVersion]);

  // Staff + spaces for the block dialog scope picker (loaded once).
  useEffect(() => {
    Promise.all([listStaff(true).catch(() => []), listResources().catch(() => [])]).then(
      ([staff, resources]) => {
        setStaffOptions(staff.map((s) => ({ id: s.id, name: s.name })));
        setResourceOptions(resources.map((r) => ({ id: r.id, name: r.name })));
      },
    );
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Anime.js: stagger event blocks whenever the visible set changes.
  useEffect(() => {
    if (loading || reduceMotion) return;
    const root = gridRef.current;
    if (!root) return;
    const blocks = root.querySelectorAll("[data-cal-block]");
    if (blocks.length === 0) return;
    const anim = animate(blocks, {
      opacity: [0, 1],
      translateY: [10, 0],
      scale: [0.96, 1],
      duration: 380,
      delay: stagger(35),
      ease: "outCubic",
    });
    return () => {
      anim.revert();
    };
  }, [loading, view, anchor, bookings.length, reduceMotion]);

  const hours = useMemo(() => {
    let lo = 8;
    let hi = 20;
    for (const b of bookings) {
      const s = new Date(b.startTime);
      const e = new Date(b.endTime);
      lo = Math.min(lo, s.getHours());
      hi = Math.max(hi, e.getHours() + (e.getMinutes() > 0 ? 1 : 0));
    }
    return { lo: Math.max(0, lo - 1), hi: Math.min(24, hi + 1) };
  }, [bookings]);

  const byDay = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      const d = new Date(b.startTime);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const list = map.get(key) ?? [];
      list.push(b);
      map.set(key, list);
    }
    for (const list of map.values())
      list.sort((a, c) => +new Date(a.startTime) - +new Date(c.startTime));
    return map;
  }, [bookings]);

  const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  const calBookings = useMemo<CalBooking[]>(() => toCalBookings(bookings), [bookings]);
  const calBlocks = useMemo<CalBlock[]>(() => toCalBlocks(blocks), [blocks]);

  const anchorDayStart = useMemo(() => {
    const d = new Date(anchor);
    d.setHours(0, 0, 0, 0);
    return d;
  }, [anchor]);
  const anchorDayEnd = useMemo(() => {
    const d = new Date(anchor);
    d.setHours(23, 59, 59, 999);
    return d;
  }, [anchor]);
  const dayCalBookings = useMemo(
    () =>
      calBookings.filter((b) => {
        const s = new Date(b.start).getTime();
        const e = new Date(b.end).getTime();
        return s <= anchorDayEnd.getTime() && e > anchorDayStart.getTime();
      }),
    [calBookings, anchorDayStart, anchorDayEnd],
  );
  const dayCalBlocks = useMemo(
    () =>
      calBlocks.filter((t) => {
        const s = new Date(t.start).getTime();
        const e = new Date(t.end).getTime();
        return s <= anchorDayEnd.getTime() && e > anchorDayStart.getTime();
      }),
    [calBlocks, anchorDayStart, anchorDayEnd],
  );
  const monthDate = useMemo(() => new Date(anchor.getFullYear(), anchor.getMonth(), 1), [anchor]);

  const agenda = byDay.get(dayKey(anchor)) ?? [];
  const selectedLabel = anchor.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const closed = dayCalBlocks.some(
    (t) =>
      !t.staffId &&
      !t.resourceId &&
      Date.parse(t.start) <= +anchorDayStart &&
      Date.parse(t.end) >= +anchorDayEnd,
  );
  const weekLabel = `${weekDays[0]!.toLocaleDateString(undefined, { month: "short", day: "numeric" })}–${weekDays[6]!.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;

  return (
    <div className="sp-calendar p-4 sm:p-6 max-w-[1500px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="sp-label mb-1">Appointments</p>
          <h1>Calendar</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
          <Link className="text-sm font-medium text-brand" href="/holidays">
            Holidays & leave
          </Link>
          <select
            aria-label="Filter by provider"
            className="max-w-44 rounded-xl px-3 py-2.5 border border-stone-200 bg-white text-sm"
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
          >
            <option value="">All providers</option>
            {staffOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <SlidePills
            id="calendar-view"
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: "day", label: "Day" },
              { value: "week", label: "Week" },
              { value: "month", label: "Month" },
            ]}
          />
          <FuseButton onClick={() => setBookingOpen(true)} ariaLabel="New booking">
            <Plus className="size-4" /> New booking
          </FuseButton>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_280px] gap-5 items-start">
        <div ref={gridRef} className="min-w-0">
          {/* Nav (hidden for month — the calendar owns its own nav) */}
          {view !== "month" && (
            <div className="flex items-center gap-1 mb-3">
              <strong className="mr-auto">{view === "week" ? weekLabel : selectedLabel}</strong>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-full"
                aria-label="Previous"
                onClick={() => setAnchor((a) => addDays(a, view === "week" ? -7 : -1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="rounded-full"
                onClick={() => setAnchor(new Date())}
              >
                Today
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-full"
                aria-label="Next"
                onClick={() => setAnchor((a) => addDays(a, view === "week" ? 7 : 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}

          {loading ? (
            <div className="rounded-[1.6rem] bg-ink/[0.035] p-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 rounded-2xl bg-ink/[0.05] animate-pulse" />
              ))}
            </div>
          ) : view === "week" ? (
            <WeekGrid
              days={weekDays}
              byDay={byDay}
              dayKey={dayKey}
              hours={hours}
              now={now}
              blocks={blocks}
              onOpen={setOpenId}
              reduceMotion={!!reduceMotion}
            />
          ) : view === "day" ? (
            <DayTimeline
              date={anchor}
              bookings={dayCalBookings}
              blocks={dayCalBlocks}
              hours={hours}
              now={now}
              onBookingClick={setOpenId}
              onSlotTap={(at) => {
                setSlotSeed(at);
                setBookingOpen(true);
              }}
              reduceMotion={!!reduceMotion}
            />
          ) : (
            <BookingCalendar
              month={monthDate}
              onMonthChange={setAnchor}
              selected={anchor}
              onSelectDate={setAnchor}
              bookings={calBookings}
              blocks={calBlocks}
              onBookingClick={setOpenId}
              onChanged={() => reloadBlocks((v) => v + 1)}
              staffOptions={staffOptions}
              resourceOptions={resourceOptions}
              reduceMotion={!!reduceMotion}
            />
          )}
        </div>

        {/* Right rail */}
        <aside className="studio-panel xl:sticky xl:top-5">
          <p className="sp-label mb-3">Day agenda</p>
          <h2>{selectedLabel}</h2>
          <div className="flex justify-between items-center mb-4">
            <button className="text-brand text-xs font-semibold" onClick={() => setView("day")}>
              Open timeline
            </button>
            <div>
              <button
                className="sp-icon"
                aria-label="Previous day"
                onClick={() => setAnchor(addDays(anchor, -1))}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="sp-icon"
                aria-label="Next day"
                onClick={() => setAnchor(addDays(anchor, 1))}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div className="space-y-2" key={anchor.toDateString()}>
            {dayCalBlocks.map((t) => (
              <Link
                className="block bg-orange-50 text-orange-950 rounded-xl p-3 text-xs"
                href="/holidays"
                key={t.id}
              >
                {t.reason ?? "Time off"} · {t.staffName ?? t.resourceName ?? "Everyone"}
              </Link>
            ))}
            {loading ? (
              <p className="text-stone-500">Loading…</p>
            ) : agenda.length === 0 && !closed ? (
              <p className="py-5 text-sm text-stone-500">No appointments on this day.</p>
            ) : (
              agenda.map((b, i) => (
                <motion.button
                  key={b.id}
                  initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={reduceMotion ? {} : { scale: 1.024 }}
                  transition={{
                    type: "spring",
                    stiffness: 440,
                    damping: 26,
                    delay: Math.min(i, 4) * 0.025,
                  }}
                  className="sp-appointment"
                  onClick={() => setOpenId(b.id)}
                >
                  <span>
                    {fmtTime(b.startTime)} – {fmtTime(b.endTime)}
                  </span>
                  <strong>{b.customerName}</strong>
                  <small>
                    {b.service?.name ?? "Booking"} · {b.status.toLowerCase().replaceAll("_", " ")}
                  </small>
                </motion.button>
              ))
            )}
          </div>
          <button className="sp-btn w-full mt-5" disabled={closed} onClick={() => setBookingOpen(true)}>
            {closed ? (
              "Closed"
            ) : (
              <>
                <Plus size={16} />
                Book this day
              </>
            )}
          </button>
        </aside>
      </div>

      <BookingDrawer bookingId={openId} onClose={() => setOpenId(null)} onChanged={load} />
      <NewBookingDialog
        open={bookingOpen}
        onOpenChange={(o) => {
          setBookingOpen(o);
          if (!o) setSlotSeed(null);
        }}
        defaultDate={slotSeed ?? anchor}
        defaultSlotStart={slotSeed ?? undefined}
        onCreated={load}
      />
    </div>
  );
}

// ─── Week grid ───────────────────────────────────────────────────────────────

function WeekGrid({
  days,
  byDay,
  dayKey,
  hours,
  now,
  blocks,
  onOpen,
  reduceMotion,
}: {
  days: Date[];
  byDay: Map<string, Booking[]>;
  dayKey: (d: Date) => string;
  hours: { lo: number; hi: number };
  now: Date;
  blocks: TimeOff[];
  onOpen: (id: string) => void;
  reduceMotion: boolean;
}) {
  const rows = hours.hi - hours.lo;
  const height = rows * HOUR_PX;
  const todayKey = dayKey(new Date());

  return (
    <div className="rounded-[1.6rem] bg-ink/[0.035] p-2 sm:p-3 overflow-x-auto">
      <div className="min-w-[720px]">
        {/* day headers */}
        <div className="grid grid-cols-[52px_repeat(7,1fr)]">
          <div />
          {days.map((d, i) => {
            const isToday = dayKey(d) === todayKey;
            return (
              <div key={i} className="py-2 text-center">
                <p
                  className={cn(
                    "text-[11px] font-medium",
                    isToday ? "text-ink font-bold" : "text-ink/45",
                  )}
                >
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}
                </p>
                <p
                  className={cn(
                    "inline-flex items-center justify-center size-7 text-sm rounded-full mt-0.5 tabular-nums",
                    isToday ? "bg-ink text-white font-bold" : "font-medium text-ink",
                  )}
                >
                  {d.getDate()}
                </p>
              </div>
            );
          })}
        </div>
        {/* time grid */}
        <div className="grid grid-cols-[52px_repeat(7,1fr)]">
          <div className="relative" style={{ height }}>
            {Array.from({ length: rows + 1 }).map((_, i) => (
              <span
                key={i}
                className="absolute right-2 text-[10px] font-medium text-ink/40 tabular-nums -translate-y-1/2"
                style={{ top: i * HOUR_PX }}
              >
                {String(hours.lo + i).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          {days.map((d, i) => {
            const list = byDay.get(dayKey(d)) ?? [];
            const isToday = dayKey(d) === todayKey;
            const dayStart = new Date(d);
            dayStart.setHours(0, 0, 0, 0);
            const dayEnd = new Date(d);
            dayEnd.setHours(23, 59, 59, 999);
            const dayBlocks = blocks.filter((t) => {
              const s = new Date(t.startDate).getTime();
              const e = new Date(t.endDate).getTime();
              return s <= dayEnd.getTime() && e > dayStart.getTime();
            });
            return (
              <div
                key={i}
                className={cn("relative rounded-lg", isToday && "bg-ink/[0.045]")}
                style={{ height }}
              >
                {Array.from({ length: rows + 1 }).map((_, r) => (
                  <span
                    key={r}
                    className="absolute inset-x-1 border-t border-ink/10"
                    style={{ top: r * HOUR_PX }}
                  />
                ))}
                {/* now line */}
                {isToday &&
                  (() => {
                    const mins = (now.getHours() - hours.lo) * 60 + now.getMinutes();
                    const top = (mins / 60) * HOUR_PX;
                    if (top < 0 || top > height) return null;
                    return (
                      <span
                        className="absolute inset-x-0 z-20 border-t-2 border-red-500 pointer-events-none"
                        style={{ top }}
                      >
                        <span className="absolute -left-1 -top-[5px] size-2 rounded-full bg-red-500" />
                      </span>
                    );
                  })()}
                {/* block bands */}
                {dayBlocks.map((t) => {
                  const s = new Date(Math.max(new Date(t.startDate).getTime(), dayStart.getTime()));
                  const e = new Date(Math.min(new Date(t.endDate).getTime(), dayEnd.getTime()));
                  const top = Math.max(
                    0,
                    ((s.getHours() * 60 + s.getMinutes()) / 60 - hours.lo) * HOUR_PX,
                  );
                  const h = Math.max(22, ((+e - +s) / 3_600_000) * HOUR_PX - 3);
                  const who = t.staff?.name ?? t.resource?.name ?? "Blocked";
                  return (
                    <motion.div
                      key={t.id}
                      title={`${who}${t.reason ? ` — ${t.reason}` : ""} (${fmtTime(t.startDate)}–${fmtTime(t.endDate)})`}
                      initial={reduceMotion ? false : { opacity: 0, scaleX: 0.7 }}
                      animate={{ opacity: 1, scaleX: 1 }}
                      style={{
                        top,
                        height: Math.min(h, Math.max(0, height - top)),
                        transformOrigin: "left center",
                      }}
                      className="absolute inset-x-1 z-10 rounded-lg bg-red-500/20 px-1.5 py-1 overflow-hidden pointer-events-none"
                    >
                      <p className="text-[9px] font-semibold text-red-700 truncate leading-tight">
                        {who}
                        {t.reason ? ` · ${t.reason}` : ""}
                      </p>
                    </motion.div>
                  );
                })}
                {list.map((b, bi) => {
                  const s = new Date(b.startTime);
                  const e = new Date(b.endTime);
                  const top = ((s.getHours() * 60 + s.getMinutes()) / 60 - hours.lo) * HOUR_PX;
                  const h = Math.max(30, ((+e - +s) / 3_600_000) * HOUR_PX - 3);
                  const who = b.allocations
                    .map((a) => a.staff?.name ?? a.resource?.name)
                    .filter(Boolean)[0];
                  return (
                    <motion.button
                      key={b.id}
                      data-cal-block
                      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(bi * 0.03, 0.3), duration: 0.3 }}
                      onClick={() => onOpen(b.id)}
                      className="absolute inset-x-1 z-10 rounded-xl bg-ink text-white p-1.5 text-left overflow-hidden hover:bg-brand-deep transition-colors focus-visible:outline-2 focus-visible:outline-brand"
                      style={{ top: Math.max(0, top), height: h }}
                      aria-label={`${b.service?.name ?? "Booking"} for ${b.customerName} at ${fmtTime(b.startTime)}`}
                    >
                      <span className="block text-[10px] font-semibold leading-tight truncate">
                        {b.customerName}
                      </span>
                      <span className="block text-[9px] text-white/60 truncate tabular-nums">
                        {(b.service?.name ?? "Booking").slice(0, 16)} · {fmtTime(b.startTime)}–
                        {fmtTime(b.endTime)}
                      </span>
                      {who && h > 60 && (
                        <span className="flex items-center gap-1 text-[9px] mt-0.5 truncate text-white/75">
                          <span className="size-3.5 rounded-full bg-white/20 text-[7px] font-bold flex items-center justify-center shrink-0">
                            {who.charAt(0).toUpperCase()}
                          </span>
                          <span className="truncate">{who}</span>
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
