"use client";
import { useState, useEffect, useCallback } from "react";
import { useWorkspaceClock } from "@/components/WorkspaceClock";
import Link from "next/link";
import { motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { AreaChart, Area, Tooltip, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Package,
  UsersRound,
  Wallet,
  RefreshCw,
  CalendarPlus,
  ArrowRight,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAppSelector } from "@/lib/store";
import { listBookings, type Booking } from "@/lib/bookings";
import { NewBookingDialog } from "@/components/calendar/NewBookingDialog";
import { BookingDrawer } from "@/components/calendar/BookingDrawer";
import { toast } from "sonner";
import "./overview.css";
interface DashboardData {
  metrics: {
    totalSales: number;
    totalRevenue: number;
    messagesCount: number;
    productsCount: number;
    appointmentsCount: number;
    integrationsCount: number;
    customersCount: number;
  };
  weeklySales: { day: string; revenue: number; orders: number; date: string }[];
  monthlySales: { month: string; earning: number; orders: number }[];
  orderStatus: { status: string; count: number; amount: number }[];
  topProducts: { name: string; orders: number; revenue: number }[];
  recentOrders: {
    id: string;
    productName: string;
    amount: number;
    status: string;
    createdAt: string;
    customer?: { name: string; phone: string } | null;
  }[];
  recentCustomers: { id: string; name: string; phone: string; createdAt: string }[];
  upcomingAppointments: {
    id: string;
    customerName?: string;
    startTime: string;
    status: string;
    service?: { name: string } | null;
  }[];
  today?: { revenue: number; orders: number; bookings: number; revenueDeltaPct: number };
  period?: { weekRevenue: number; monthRevenue: number };
  newCustomersWeek?: number;
  unpaidAmount?: number;
  pendingOrders?: {
    id: string;
    productName: string;
    amount: number;
    createdAt: string;
    customerName: string | null;
  }[];
  lowStock?: { id: string; name: string; stock: number }[];
  todaysBookings?: {
    id: string;
    customerName: string;
    startTime: string;
    endTime: string;
    status: string;
    serviceName: string | null;
  }[];
  bookingsByStatus?: { status: string; count: number }[];
}

// ─── INR ─────────────────────────────────────────────────────────────────────

const inr0 = (n: number = 0) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);

const inrShort = (n: number = 0) => {
  if (Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return inr0(n);
};

function greeting(h: number): string {
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function timeHM(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const spring = { type: "spring", stiffness: 430, damping: 28 } as const;
function shift(date: Date, n: number) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}
function Agenda({
  selected,
  onSelect,
  onNew,
  version,
  onOpen,
}: {
  selected: Date;
  onSelect: (d: Date) => void;
  onNew: () => void;
  version: number;
  onOpen: (id: string) => void;
}) {
  const monday = shift(selected, -((selected.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  const from = monday.toISOString(),
    to = shift(monday, 7).toISOString();
  const [week, setWeek] = useState<Booking[]>([]);
  const [state, setState] = useState("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    async function fetchWeek() {
      setState("loading");
      try {
        const rows: Booking[] = [];
        for (let page = 1; live; page++) {
          const data = await listBookings({ from, to, limit: 100, page });
          rows.push(...data.bookings);
          if (page >= (data.pagination?.totalPages ?? 1)) break;
        }
        if (live) {
          setWeek(
            rows
              .filter((b) => b.status !== "CANCELLED")
              .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime)),
          );
          setState("ready");
        }
      } catch {
        if (live) setState("error");
      }
    }
    fetchWeek();
    return () => {
      live = false;
    };
  }, [from, to, version, retry]);
  const forDay = (d: Date) =>
    week.filter((b) => new Date(b.startTime).toDateString() === d.toDateString());
  const rows = forDay(selected);
  const x = useMotionValue(0);
  const scaleX = useTransform(x, [-45, 0, 45], [1.07, 1, 1.07]);
  const reduce = useReducedMotion();
  const today = selected.toDateString() === new Date().toDateString();
  return (
    <section className="sp-card agenda">
      <div className="section-title">
        <h2>Schedule</h2>
        <Link href="/calendar">
          Calendar <ArrowUpRight size={15} />
        </Link>
      </div>
      <div className="month-nav">
        <button onClick={() => onSelect(new Date())} title="Jump to today">
          {selected.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </button>
        <button
          className="sp-icon"
          aria-label="Previous week"
          onClick={() => onSelect(shift(selected, -7))}
        >
          <ChevronLeft size={17} />
        </button>
        <button className="sp-icon" aria-label="Next week" onClick={() => onSelect(shift(selected, 7))}>
          <ChevronRight size={17} />
        </button>
      </div>
      <motion.div
        className="agenda-days"
        drag={reduce ? false : "x"}
        style={{ x, scaleX, touchAction: "pan-y" }}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.19}
        dragSnapToOrigin
        dragTransition={{ bounceStiffness: 560, bounceDamping: 25 }}
        onDragEnd={(_, info) => {
          if (Math.abs(info.offset.x) > 58) onSelect(shift(selected, info.offset.x < 0 ? 7 : -7));
        }}
      >
        {Array.from({ length: 7 }, (_, i) => {
          const day = shift(monday, i),
            active = day.toDateString() === selected.toDateString();
          return (
            <button
              key={i}
              aria-label={day.toDateString()}
              aria-pressed={active}
              onClick={() => onSelect(day)}
            >
              {active && <motion.i layoutId="activeDay" transition={spring} />}
              {day.toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2)}
              <b>{day.getDate()}</b>
              {state === "ready" && forDay(day).length > 0 && <em />}
            </button>
          );
        })}
      </motion.div>
      <div className="agenda-heading" aria-live="polite">
        {today
          ? "Today"
          : selected.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}
        {state === "ready" && (
          <span>
            {rows.length} booking{rows.length === 1 ? "" : "s"}
          </span>
        )}
      </div>
      <div className="agenda-items" key={selected.toDateString()}>
        {state === "loading" ? (
          <p>Loading schedule…</p>
        ) : state === "error" ? (
          <button onClick={() => setRetry((v) => v + 1)}>Couldn’t load schedule. Retry</button>
        ) : rows.length === 0 ? (
          <div className="agenda-empty">
            <CalendarDays size={26} />
            No bookings for this day
          </div>
        ) : (
          rows.map((b, i) => (
            <motion.button
              key={b.id}
              className="agenda-row"
              onClick={() => onOpen(b.id)}
              initial={{ opacity: 0, y: reduce ? 0 : 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...spring, delay: Math.min(i, 5) * 0.038 }}
              whileHover={reduce ? {} : { x: 3 }}
              whileTap={reduce ? {} : { scale: 0.985 }}
            >
              <time>{timeHM(b.startTime)}</time>
              <span className="sp-avatar">
                {b.customerName
                  ?.split(" ")
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")
                  .toUpperCase() || "G"}
              </span>
              <span className="person-name">
                {b.customerName || "Guest"}
                <small>{b.service?.name ?? "Booking"}</small>
              </span>
              <span
                className="status-mark"
                data-state={b.status}
                title={b.status}
                aria-label={b.status}
              />
              <ChevronRight size={15} />
            </motion.button>
          ))
        )}
      </div>
      <button className="agenda-new" onClick={onNew}>
        <CalendarPlus size={16} />
        Book for{" "}
        {today ? "today" : selected.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
      </button>
    </section>
  );
}

export default function DashboardPage() {
  const { hour, night, now: localNow, timeZone } = useWorkspaceClock();
  const name = useAppSelector((s) => s.auth.user?.name)?.split(" ")[0];
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState(() => new Date());
  const [create, setCreate] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [annual, setAnnual] = useState(false);
  const [orders, setOrders] = useState(true);
  const reduce = useReducedMotion();
  const refresh = useCallback(() => {
    setLoading(true);
    setVersion((v) => v + 1);
  }, []);
  useEffect(() => {
    let live = true;
    api
      .get("/dashboard/stats")
      .then((res) => {
        if (live) setData(res.data.data ?? res.data);
      })
      .catch(() => {
        if (live) toast.error("Could not load overview");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [version]);
  const chart = annual
    ? (data?.monthlySales ?? []).map((m) => ({ label: m.month, revenue: m.earning, orders: m.orders }))
    : (data?.weeklySales ?? []).map((d) => ({ ...d, label: d.day }));
  const total = chart.reduce((n, d) => n + d.revenue, 0);
  const delta = data?.today?.revenueDeltaPct;
  const stats = [
    { title: "Today’s revenue", value: inr0(data?.today?.revenue), icon: Wallet, href: "#revenue" },
    {
      title: "Bookings today",
      value: data?.today?.bookings ?? 0,
      icon: CalendarDays,
      href: "/calendar",
    },
    { title: "Orders today", value: data?.today?.orders ?? 0, icon: Package, href: "#orders" },
    {
      title: "Total customers",
      value: data?.metrics.customersCount ?? 0,
      icon: UsersRound,
      href: "/customers",
    },
  ];
  return (
    <div className="sp-home">
      <header className="welcome" data-night={night}>
        <div className="sp-label">
          {localNow.toLocaleDateString("en-US", {
            timeZone,
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
        </div>
        <h1>
          {greeting(hour)}
          {name && (
            <>
              , <em>{name}</em>
            </>
          )}
        </h1>
        <div className="welcome-actions">
          <button
            className="sp-btn"
            onClick={() => {
              setSelected(new Date());
              setCreate(true);
            }}
          >
            <Plus size={17} />
            New booking
          </button>
          <button
            className="sp-icon"
            aria-label="Refresh overview"
            title="Refresh overview"
            onClick={refresh}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} size={16} />
          </button>
        </div>
      </header>
      {!data && !loading ? (
        <button onClick={refresh}>Overview unavailable. Retry</button>
      ) : (
        <>
          <div className="sp-card numbers">
            {stats.map(({ title, value, icon: Icon, href }, i) => (
              <Link
                href={href}
                key={title}
                onClick={() => {
                  if (href === "#orders") setOrders(true);
                }}
              >
                <span>
                  <Icon size={17} />
                  {title}
                </span>
                <div>
                  <motion.b
                    key={String(value)}
                    initial={{ opacity: 0, y: reduce ? 0 : 7 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={spring}
                  >
                    {data ? value : "—"}
                  </motion.b>
                  {i === 0 && delta != null && delta !== 0 && (
                    <small title="Compared with yesterday" className={delta < 0 ? "loss" : ""}>
                      {delta < 0 ? <TrendingDown size={13} /> : <TrendingUp size={13} />}
                      {Math.abs(delta).toFixed(0)}%
                    </small>
                  )}
                </div>
              </Link>
            ))}
          </div>
          <div className="sp-grid">
            <section id="revenue" className="sp-card sp-revenue">
              <div className="section-title">
                <h2>Revenue</h2>
                <div className="sp-segment">
                  {["7 days", "12 months"].map((v, i) => (
                    <button key={v} aria-pressed={annual === !!i} onClick={() => setAnnual(!!i)}>
                      {annual === !!i && <motion.i layoutId="chart-period" transition={spring} />}
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <div className="revenue-total">
                {data ? inr0(total) : "—"} <span>{chart.reduce((n, d) => n + d.orders, 0)} orders</span>
              </div>
              <div className="plot">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chart} margin={{ top: 14, left: 0, right: 14, bottom: 0 }}>
                    <defs>
                      <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
                        <stop stopColor="#dc7848" stopOpacity=".34" />
                        <stop offset="100%" stopColor="#e6a271" stopOpacity=".025" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 5" stroke="#e4e0d8" />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tickMargin={10}
                      tick={{ fontSize: 11, fill: "#746e64" }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={inrShort}
                      tick={{ fontSize: 11, fill: "#746e64" }}
                      width={54}
                      tickCount={5}
                    />
                    <Tooltip
                      formatter={(v) => [inr0(Number(v)), "Revenue"]}
                      contentStyle={{ border: "0", borderRadius: 12, boxShadow: "0 4px 18px #33221118" }}
                    />
                    <Area
                      dataKey="revenue"
                      type="monotone"
                      stroke="#c8552b"
                      strokeWidth={2.7}
                      fill="url(#wash)"
                      isAnimationActive={!reduce}
                      animationDuration={550}
                      dot={{ r: 3.5, strokeWidth: 2, fill: "white" }}
                      activeDot={{ r: 6 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
            <Agenda
              selected={selected}
              onSelect={setSelected}
              version={version}
              onOpen={setDetail}
              onNew={() => setCreate(true)}
            />
            <section id="orders" className="sp-card sp-ledger">
              <div className="section-title">
                <h2>{orders ? "Recent orders" : "Top sellers"}</h2>
                <button onClick={() => setOrders(!orders)}>
                  {orders ? "Top sellers" : "Recent orders"}
                  <ArrowRight size={15} />
                </button>
              </div>
              {orders
                ? data?.recentOrders?.slice(0, 5).map((o) => (
                    <div className="ledger-line" key={o.id}>
                      <span>
                        {o.productName}
                        <small>{o.customer?.name || o.customer?.phone || "Guest"}</small>
                      </span>
                      <small>{o.status.toLowerCase()}</small>
                      {inr0(o.amount)}
                    </div>
                  ))
                : data?.topProducts?.map((p) => (
                    <div className="ledger-line" key={p.name}>
                      <span>{p.name}</span>
                      <small>{p.orders} orders</small>
                      {inr0(p.revenue)}
                    </div>
                  ))}
              {!(orders ? data?.recentOrders : data?.topProducts)?.length && (
                <p>No sales recorded yet.</p>
              )}
              {!!data?.orderStatus?.length && (
                <div className="order-mix">
                  {data.orderStatus.map((s) => (
                    <span key={s.status}>
                      {s.status.toLowerCase()} · {s.count}
                    </span>
                  ))}
                </div>
              )}
            </section>
            <section className="sp-card sp-ledger">
              <div className="section-title">
                <h2>Needs attention</h2>
                <Link href="/products">
                  Inventory <ArrowUpRight size={15} />
                </Link>
              </div>
              {data?.lowStock?.map((p) => (
                <Link className="ledger-line" href="/products" key={p.id}>
                  <span>{p.name}</span>
                  {p.stock} left
                </Link>
              ))}
              {data?.pendingOrders?.map((o) => (
                <div className="ledger-line" key={o.id}>
                  <span>
                    {o.customerName || o.productName}
                    <small>Pending payment</small>
                  </span>
                  {inr0(o.amount)}
                </div>
              ))}
              {!data?.lowStock?.length && !data?.pendingOrders?.length && (
                <p>No low stock or pending orders.</p>
              )}
            </section>
          </div>
        </>
      )}
      <NewBookingDialog
        open={create}
        onOpenChange={setCreate}
        defaultDate={selected}
        onCreated={refresh}
      />
      <BookingDrawer bookingId={detail} onClose={() => setDetail(null)} onChanged={refresh} />
    </div>
  );
}
