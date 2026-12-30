"use client";
import { useEffect, useState, type ReactNode } from "react";
import { MotionConfig, motion } from "framer-motion";
import { usePathname } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  CalendarDays,
  CalendarOff,
  PanelsTopLeft,
  UsersRound,
  Boxes,
  Workflow,
  Settings2,
  Plug,
  Search,
  PanelLeft,
  ChevronRight,
  ChevronsUpDown,
  WalletCards,
  ShoppingBag,
  BriefcaseBusiness,
  Command,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useAppSelector } from "@/lib/store";
import UserDropdown from "./UserDropdown";
import { useReadableUrl } from "@/components/uploads/ReadableImage";
import "./workspace.css";

const groups = [
  [
    "Workspace",
    [
      ["Overview", "/dashboard", PanelsTopLeft],
      ["Calendar", "/calendar", CalendarDays],
      ["Customers", "/customers", UsersRound],
    ],
  ],
  [
    "Business",
    [
      ["Services", "/services", BriefcaseBusiness],
      ["Products", "/products", ShoppingBag],
      ["People & spaces", "/resources", Boxes],
      ["Holidays", "/holidays", CalendarOff],
    ],
  ],
  [
    "Tools",
    [
      ["WhatsApp Flows", "/flows", Workflow],
      ["Integrations", "/integrations", Plug],
      ["Plan & billing", "/subscription", WalletCards],
      ["Settings", "/settings", Settings2],
    ],
  ],
] as const;
const pages = groups.flatMap(([, items]) => [...items]);
function Mark() {
  return (
    <Link href="/dashboard" className="sp-mark">
      <svg viewBox="0 0 40 40" width="32" height="32" fill="currentColor" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} transform={`rotate(${i * 30} 20 20)`} d="M17.5 1H22.5L21 16H19Z" />
        ))}
      </svg>
      Sparq
    </Link>
  );
}
export default function AppSidebar({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [hidden, setHidden] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState("");
  const user = useAppSelector((s) => s.auth.user);
  const avatar = useReadableUrl(user?.avatarUrl);
  const active = pages.find(([, href]) => path.startsWith(href));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQ("");
        setSearch((s) => !s);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const results = pages.filter(([title]) => title.toLowerCase().includes(q.trim().toLowerCase()));
  const nav = (
    <>
      <Mark />
      <nav aria-label="Workspace">
        {groups.map(([group, items]) => (
          <div key={group}>
            <small>{group}</small>
            {items.map(([title, href, Icon]) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMobile(false)}
                aria-current={active?.[1] === href ? "page" : undefined}
              >
                {active?.[1] === href && (
                  <motion.i
                    layoutId={mobile ? "sp-mobile" : "sp-nav"}
                    transition={{ type: "spring", stiffness: 460, damping: 33 }}
                  />
                )}
                <Icon size={17} />
                {title}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <footer>
        <UserDropdown
          align="start"
          trigger={
            <span className="sp-account">
              <span className="sp-avatar">
                {avatar ? (
                  <Image unoptimized width={32} height={32} src={avatar} alt="" />
                ) : (
                  (user?.name?.[0] ?? "S")
                )}
              </span>
              <span>
                {user?.name ?? "My account"}
                <small>{user?.email}</small>
              </span>
              <ChevronsUpDown size={14} />
            </span>
          }
        />
      </footer>
    </>
  );
  return (
    <MotionConfig reducedMotion="user">
      <div className={"sp-workspace" + (hidden ? " sp-folded" : "")}>
        <aside className="sp-nav">{nav}</aside>
        <Sheet open={mobile} onOpenChange={setMobile}>
          <SheetContent side="left" className="sp-nav sp-mobile">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            {mobile && nav}
          </SheetContent>
        </Sheet>
        <div className="sp-content">
          <header className="sp-bar">
            <button
              className="sp-icon"
              aria-label="Toggle navigation"
              onClick={() =>
                matchMedia("(max-width: 900px)").matches ? setMobile(true) : setHidden(!hidden)
              }
            >
              <PanelLeft size={18} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{active?.[0]}</strong>
            <button
              className="sp-search"
              onClick={() => {
                setQ("");
                setSearch(true);
              }}
              aria-label="Find a page"
            >
              <Search size={16} />
              <span>Find a page</span>
              <kbd>
                <Command size={11} /> K
              </kbd>
            </button>
          </header>
          <main className="sp-main">{children}</main>
        </div>
        <Dialog open={search} onOpenChange={setSearch}>
          <DialogContent className="sp-finder sm:max-w-lg">
            <DialogTitle>Find a page</DialogTitle>
            <DialogDescription className="sr-only">Search workspace pages</DialogDescription>
            <input
              autoFocus
              placeholder="Search by page name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.parentElement?.querySelector("a")?.click();
              }}
            />
            <div>
              {results.map(([title, url, Icon]) => (
                <Link key={url} href={url} onClick={() => setSearch(false)}>
                  <Icon size={17} />
                  {title}
                </Link>
              ))}
              {!results.length && "No matching pages"}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </MotionConfig>
  );
}
