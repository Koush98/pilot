"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BarChart3, Boxes, CircleDollarSign, Ellipsis, FileBarChart, LogOut, Package, ReceiptText, Settings2, Users, Wine, Banknote, ContactRound } from "lucide-react";
import { logout } from "../lib/api";

const sections = [
  { label: "Dashboard", href: "/", icon: BarChart3, active: (path: string) => path === "/" },
  { label: "Items", href: "/items", icon: Package, active: (path: string) => path === "/items" },
  { label: "Billing", href: "/pos", icon: ReceiptText, active: (path: string) => path === "/pos" },
  { label: "Reports", href: "/reports", icon: FileBarChart, active: (path: string) => path === "/reports" },
  { label: "Sales history", href: "/sales", icon: ReceiptText, active: (path: string) => path === "/sales" },
  { label: "Stock & purchases", href: "/stock", icon: Boxes, active: (path: string) => path === "/stock" },
  { label: "Customers & sellers", href: "/parties", icon: ContactRound, active: (path: string) => path === "/parties" },
  { label: "Cash drawer", href: "/cash-drawer", icon: Banknote, active: (path: string) => path === "/cash-drawer" },
  { label: "People", href: "/people", icon: Users, active: (path: string) => path === "/people" },
  { label: "Liquor", href: "/liquor", icon: Wine, active: (path: string) => path === "/liquor" },
  { label: "Accounts & GST", href: "/accounts", icon: CircleDollarSign, active: (path: string) => path === "/accounts" },
  { label: "Payments", href: "/#payments", icon: CircleDollarSign, active: (path: string, hash: string) => path === "/" && hash === "#payments" },
  { label: "Settings", href: "/administration", icon: Settings2, active: (path: string) => path === "/administration" }
];

const mobilePrimary = sections.filter(section => ["Dashboard", "Items", "Billing", "Reports"].includes(section.label));
const mobileMore = [
  ...sections.filter(section => ["Sales history", "Stock & purchases", "Customers & sellers", "Accounts & GST", "Payments", "Cash drawer", "People", "Liquor", "Settings"].includes(section.label))
];

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const [hash, setHash] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const updateHash = () => setHash(window.location.hash);
    updateHash();
    window.addEventListener("hashchange", updateHash);
    return () => window.removeEventListener("hashchange", updateHash);
  }, [pathname]);
  useEffect(() => { setMoreOpen(false); }, [pathname, hash]);
  useEffect(() => {
    if (!moreOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { setMoreOpen(false); moreButton.current?.focus(); } };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [moreOpen]);
  const publicPage = pathname === "/login" || pathname === "/register";

  if (publicPage) return <div className="app-frame public-frame"><div className="app-main" id="main-content" tabIndex={-1}>{children}</div></div>;

  return <div className="app-frame">
    <aside className="pilot-sidebar">
      <Link href="/" className="pilot-brand" aria-label="Pilot Dashboard home">
        <span className="pilot-mark">P</span><span><strong>Pilot</strong><small>Shop desk</small></span>
      </Link>
      <nav aria-label="Pilot sections">
        {sections.map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname, hash) ? "active" : ""} aria-current={active(pathname, hash) ? "page" : undefined}>
          <Icon size={18}/><span>{label}</span>
        </Link>)}
      </nav>
      <div className="pilot-sidebar-note"><strong>Cloud edition</strong><span>One workspace for daily sales and stock.</span></div>
      <button type="button" className="pilot-signout" onClick={logout}><LogOut size={17}/><span>Sign out</span></button>
    </aside>
    <div className="app-main" id="main-content" tabIndex={-1}>{children}</div>
    <nav className="pilot-mobile-nav" aria-label="Main navigation">
      {mobilePrimary.map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname, hash) ? "active" : ""} aria-current={active(pathname, hash) ? "page" : undefined}>
        <Icon size={19} strokeWidth={active(pathname, hash) ? 2.4 : 1.9}/><span>{label === "Stock & purchases" ? "Stock" : label === "Accounts & GST" ? "Accounts" : label}</span>
      </Link>)}
      <button type="button" ref={moreButton} className={moreOpen || mobileMore.some(item => item.active(pathname, hash)) ? "active" : ""} aria-expanded={moreOpen} aria-haspopup="true" aria-controls="pilot-mobile-more" onClick={() => setMoreOpen(value => !value)}>
        <Ellipsis size={20}/><span>More</span>
      </button>
      {moreOpen && <>
        <button type="button" className="mobile-more-backdrop" aria-label="Close more menu" tabIndex={-1} onClick={() => setMoreOpen(false)}/>
        <div id="pilot-mobile-more" className="mobile-more-menu">{mobileMore.map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname, hash) ? "active" : ""} aria-current={active(pathname, hash) ? "page" : undefined}>
          <Icon size={18}/><span>{label}</span>
        </Link>)}<button type="button" className="mobile-more-signout" onClick={logout}><LogOut size={18}/><span>Sign out</span></button></div>
      </>}
    </nav>
  </div>;
}
