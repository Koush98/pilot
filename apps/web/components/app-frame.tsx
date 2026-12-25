"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BarChart3, Boxes, Ellipsis, FileBarChart, LogOut, Package, ReceiptText, Settings2, ContactRound } from "lucide-react";
import { logout } from "../lib/api";

const sections = [
  { label: "Dashboard", href: "/", icon: BarChart3, active: (path: string) => path === "/" },
  { label: "Items", href: "/items", icon: Package, active: (path: string) => path === "/items" },
  { label: "Billing", href: "/pos", icon: ReceiptText, active: (path: string) => path === "/pos" },
  { label: "Reports", href: "/reports", icon: FileBarChart, active: (path: string) => path === "/reports" },
  { label: "Sales history", href: "/sales", icon: ReceiptText, active: (path: string) => path === "/sales" },
  { label: "Stock & purchases", href: "/stock", icon: Boxes, active: (path: string) => path === "/stock" },
  { label: "Customers & sellers", href: "/parties", icon: ContactRound, active: (path: string) => path === "/parties" },
  { label: "Settings", href: "/administration", icon: Settings2, active: (path: string) => path === "/administration" }
];

const mobilePrimary = sections.filter(section => ["Dashboard", "Items", "Billing", "Reports"].includes(section.label));
const mobileMore = [
  ...sections.filter(section => ["Sales history", "Stock & purchases", "Customers & sellers", "Settings"].includes(section.label))
];

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { setMoreOpen(false); }, [pathname]);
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
      <nav className="pilot-sidebar-nav" aria-label="Pilot sections">
        <div className="pilot-nav-group" role="group" aria-label="Workspace">
          <span className="pilot-nav-heading">Workspace</span>
          {sections.slice(0, 4).map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname) ? "active" : ""} aria-current={active(pathname) ? "page" : undefined}>
            <Icon size={18}/><span>{label}</span>
          </Link>)}
        </div>
        <div className="pilot-nav-group" role="group" aria-label="Operations">
          <span className="pilot-nav-heading">Operations</span>
          {sections.slice(4, 7).map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname) ? "active" : ""} aria-current={active(pathname) ? "page" : undefined}>
            <Icon size={18}/><span>{label}</span>
          </Link>)}
        </div>
        <div className="pilot-nav-group" role="group" aria-label="Preferences">
          <span className="pilot-nav-heading">Preferences</span>
          {sections.slice(7).map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname) ? "active" : ""} aria-current={active(pathname) ? "page" : undefined}>
            <Icon size={18}/><span>{label}</span>
          </Link>)}
        </div>
      </nav>
      <div className="pilot-sidebar-footer">
        <div className="pilot-sidebar-note"><span className="pilot-workspace-dot"/><span className="pilot-sidebar-note-copy"><strong>Cloud workspace</strong><small>Daily sales and inventory</small></span></div>
        <button type="button" className="pilot-signout" onClick={logout}><LogOut size={17}/><span>Sign out</span></button>
      </div>
    </aside>
    <div className="app-main" id="main-content" tabIndex={-1}>{children}</div>
    <nav className="pilot-mobile-nav" aria-label="Main navigation">
      {mobilePrimary.map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname) ? "active" : ""} aria-current={active(pathname) ? "page" : undefined}>
        <Icon size={19} strokeWidth={active(pathname) ? 2.4 : 1.9}/><span>{label === "Stock & purchases" ? "Stock" : label}</span>
      </Link>)}
      <button type="button" ref={moreButton} className={moreOpen || mobileMore.some(item => item.active(pathname)) ? "active" : ""} aria-expanded={moreOpen} aria-haspopup="true" aria-controls="pilot-mobile-more" onClick={() => setMoreOpen(value => !value)}>
        <Ellipsis size={20}/><span>More</span>
      </button>
      {moreOpen && <>
        <button type="button" className="mobile-more-backdrop" aria-label="Close more menu" tabIndex={-1} onClick={() => setMoreOpen(false)}/>
        <div id="pilot-mobile-more" className="mobile-more-menu">{mobileMore.map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname) ? "active" : ""} aria-current={active(pathname) ? "page" : undefined}>
          <Icon size={18}/><span>{label}</span>
        </Link>)}<button type="button" className="mobile-more-signout" onClick={logout}><LogOut size={18}/><span>Sign out</span></button></div>
      </>}
    </nav>
  </div>;
}
