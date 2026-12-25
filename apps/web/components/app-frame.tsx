"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BarChart3, Boxes, FileBarChart, LogOut, Menu, Package, ReceiptText, Settings2, ContactRound, X } from "lucide-react";
import { logout } from "../lib/api";

const sections = [
  { label: "Dashboard", href: "/", icon: BarChart3, active: (path: string) => path === "/" },
  { label: "Billing", href: "/pos", icon: ReceiptText, active: (path: string) => path === "/pos" },
  { label: "Items", href: "/items", icon: Package, active: (path: string) => path === "/items" },
  { label: "Stock & purchases", href: "/stock", icon: Boxes, active: (path: string) => path === "/stock" },
  { label: "Customers", href: "/parties", icon: ContactRound, active: (path: string) => path === "/parties" },
  { label: "Reports", href: "/reports", icon: FileBarChart, active: (path: string) => path === "/reports" },
  { label: "Sales history", href: "/sales", icon: ReceiptText, active: (path: string) => path === "/sales" },
  { label: "Settings", href: "/administration", icon: Settings2, active: (path: string) => path === "/administration" }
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
  const currentPage = sections.find(section => section.active(pathname))?.label ?? "Pilot";

  if (publicPage) return <div className="app-frame public-frame"><div className="app-main" id="main-content" tabIndex={-1}>{children}</div></div>;

  return <div className="app-frame">
    <header className="pilot-mobile-header">
      <button type="button" ref={moreButton} className="pilot-mobile-menu-button" aria-label={moreOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={moreOpen} aria-controls="pilot-sidebar-navigation" onClick={() => setMoreOpen(value => !value)}>
        {moreOpen ? <X size={21}/> : <Menu size={21}/>}
      </button>
      <span className="pilot-mobile-page-title">{currentPage}</span>
    </header>
    {moreOpen && <button type="button" className="pilot-drawer-backdrop" aria-label="Close navigation menu" tabIndex={-1} onClick={() => { setMoreOpen(false); moreButton.current?.focus(); }}/>}
    <aside className={`pilot-sidebar${moreOpen ? " drawer-open" : ""}`}>
      <Link href="/" className="pilot-brand" aria-label="Pilot POS home">
        <span className="pilot-mark">P</span><span><strong>Pilot POS</strong></span>
      </Link>
      <nav id="pilot-sidebar-navigation" className="pilot-sidebar-nav" aria-label="Pilot sections">
        {sections.map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname) ? "active" : ""} aria-current={active(pathname) ? "page" : undefined}>
          <Icon size={18}/><span>{label}</span>
        </Link>)}
      </nav>
      <div className="pilot-sidebar-footer">
        <div className="pilot-sidebar-note"><span className="pilot-workspace-dot"/><span className="pilot-sidebar-note-copy"><strong>Cloud workspace</strong><small>Daily sales and inventory</small></span></div>
        <button type="button" className="pilot-signout" onClick={logout}><LogOut size={17}/><span>Sign out</span></button>
      </div>
    </aside>
    <div className="app-main" id="main-content" tabIndex={-1}>{children}</div>
  </div>;
}
