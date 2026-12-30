"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

function localClock(zone?: string) {
  const now = new Date();
  let timeZone = zone;
  let hour = now.getHours();
  try {
    hour = Number(
      new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now),
    );
  } catch {
    // Older profiles may have an invalid time zone. Use the device clock.
    timeZone = undefined;
  }
  return { hour, now, timeZone, night: hour >= 18 || hour < 6 };
}

const Clock = createContext<ReturnType<typeof localClock> | null>(null);
export function useWorkspaceClock() {
  return useContext(Clock) ?? localClock();
}

export function WorkspaceClock({ zone, children }: { zone?: string; children: ReactNode }) {
  const [clock, setClock] = useState(() => localClock(zone));
  useEffect(() => {
    const update = () => setClock(localClock(zone));
    const interval = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
    };
  }, [zone]);
  return <Clock.Provider value={clock}>{children}</Clock.Provider>;
}
