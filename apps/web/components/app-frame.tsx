"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Activity, BarChart3, Boxes, BriefcaseBusiness, ChevronDown, FileBarChart, LogOut, Menu, Package, PackagePlus, ReceiptText, Settings2, ShoppingBag, Users, UserRound, X } from "lucide-react";
import { logout } from "../lib/api";

type NavigationLink = { label: string; href: string; matches: (path: string) => boolean; unavailable?: boolean };
type NavigationGroup = { label: string; icon: typeof Boxes; links: NavigationLink[] };

const groups: NavigationGroup[] = [
  { label: "Operations", icon: Activity, links: [
    { label: "Sell", href: "/sales", matches: path => path === "/sales" || path === "/pos" },
    { label: "Items", href: "/items", matches: path => path === "/items" },
    { label: "Purchases", href: "/purchases", matches: path => path === "/purchases" },
    { label: "Opening stock", href: "/opening-stock", matches: path => path === "/opening-stock" },
    { label: "Stock", href: "/stock", matches: path => path === "/stock" },
    { label: "Breakage", href: "/breakage", matches: path => path === "/breakage" },
    { label: "Attendance", href: "/attendance", matches: path => path === "/attendance" }
  ] },
  { label: "Management", icon: BriefcaseBusiness, links: [
    { label: "Customers", href: "/parties?tab=customers", matches: path => path.startsWith("/parties") && !path.includes("tab=suppliers") },
    { label: "Suppliers", href: "/parties?tab=suppliers", matches: path => path.startsWith("/parties") && path.includes("tab=suppliers") },
    { label: "Workers", href: "/workers", matches: path => path === "/workers" }
  ] },
  { label: "Reports", icon: FileBarChart, links: [
    { label: "Sales", href: "/reports?report=Sales", matches: path => path.startsWith("/reports") && path.includes("report=Sales") },
    { label: "Purchases", href: "/reports?report=Purchases", matches: path => path.startsWith("/reports") && path.includes("report=Purchases") },
    { label: "Profit & loss", href: "/reports?report=Profit%20%26%20loss", matches: () => false, unavailable: true }
  ] },
  { label: "Settings", icon: Settings2, links: [
    { label: "Worker roles", href: "/administration?tab=Roles", matches: path => path.startsWith("/administration") && path.includes("tab=Roles") },
    { label: "Bill", href: "/settings/bill", matches: path => path === "/settings/bill", unavailable: true },
    { label: "Business", href: "/settings/business", matches: path => path === "/settings/business", unavailable: true },
    { label: "Category", href: "/administration?tab=Categories", matches: path => path.startsWith("/administration") && path.includes("tab=Categories") },
    { label: "Audits", href: "/administration?tab=Audit", matches: path => path.startsWith("/administration") && path.includes("tab=Audit") }
  ] }
];

const primaryLinks: NavigationLink[] = [
  { label: "Dashboard", href: "/", matches: path => path === "/" }
];

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const [routeSearch, setRouteSearch] = useState("");
  const currentRoute = `${pathname}${routeSearch}`;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { setDrawerOpen(false); }, [pathname]);
  useEffect(() => { setRouteSearch(window.location.search); }, [pathname]);
  useEffect(() => { const updateSearch = () => setRouteSearch(window.location.search); window.addEventListener("popstate", updateSearch); return () => window.removeEventListener("popstate", updateSearch); }, []);
  useEffect(() => {
    const active = groups.find(group => group.links.some(link => link.matches(currentRoute)));
    setExpanded(current => active?.label ?? current);
  }, [pathname, currentRoute]);
  useEffect(() => {
    if (!drawerOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { setDrawerOpen(false); menuButton.current?.focus(); } };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [drawerOpen]);

  const publicPage = pathname === "/login" || pathname === "/register";
  const activeLink = [...primaryLinks, ...groups.flatMap(group => group.links)].find(link => link.matches(currentRoute));
  const currentPage = pathname === "/pos" ? "Sell" : activeLink?.label ?? "Pilot";
  if (publicPage) return <div className="app-frame public-frame"><div className="app-main" id="main-content" tabIndex={-1}>{children}</div></div>;

  const renderLink = (link: NavigationLink) => {
    const Icon = link.label === "Dashboard" ? BarChart3 : link.label === "Sell" ? ReceiptText : link.label === "Items" ? Package : link.label === "Purchases" ? ShoppingBag : link.label === "Opening stock" ? PackagePlus : link.label === "Workers" ? UserRound : link.label === "Customers" || link.label === "Suppliers" ? Users : link.label === "Stock" ? Boxes : link.label === "Audits" ? FileBarChart : Settings2;
    if (link.unavailable) return <span key={link.label} className="pilot-nav-link disabled" aria-disabled="true"><Icon size={17}/><span>{link.label}</span><small>Not available</small></span>;
    return <Link key={link.label} href={link.href} onClick={() => setRouteSearch(link.href.includes("?") ? link.href.slice(link.href.indexOf("?")) : "")} className={`pilot-nav-link${link.matches(currentRoute) ? " active" : ""}`} aria-current={link.matches(currentRoute) ? "page" : undefined}><Icon size={17}/><span>{link.label}</span></Link>;
  };

  return <div className="app-frame">
    <header className="pilot-mobile-header">
      <button type="button" ref={menuButton} className="pilot-mobile-menu-button" aria-label={drawerOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={drawerOpen} aria-controls="pilot-sidebar-navigation" onClick={() => setDrawerOpen(value => !value)}>{drawerOpen ? <X size={21}/> : <Menu size={21}/>}</button>
      <span className="pilot-mobile-page-title">{currentPage}</span>
    </header>
    {drawerOpen && <button type="button" className="pilot-drawer-backdrop" aria-label="Close navigation menu" tabIndex={-1} onClick={() => { setDrawerOpen(false); menuButton.current?.focus(); }}/>}
    <aside className={`pilot-sidebar${drawerOpen ? " drawer-open" : ""}`}>
      <Link href="/" className="pilot-brand" aria-label="Pilot POS home"><span className="pilot-mark">P</span><span><strong>Pilot POS</strong></span></Link>
      <nav id="pilot-sidebar-navigation" className="pilot-sidebar-nav" aria-label="Pilot sections">
        <div className="pilot-nav-group">{primaryLinks.map(renderLink)}</div>
        {groups.map(group => {
          const Icon = group.icon; const isOpen = expanded === group.label; const containsActive = group.links.some(link => link.matches(currentRoute) && !link.unavailable);
          return <section className={`pilot-nav-group${containsActive ? " has-active" : ""}`} key={group.label}>
            <button className={`pilot-nav-group-toggle${containsActive ? " active" : ""}`} type="button" aria-expanded={isOpen} onClick={() => setExpanded(value => value === group.label ? null : group.label)}><Icon size={17}/><span>{group.label}</span><ChevronDown className={isOpen ? "expanded" : ""} size={15}/></button>
            {isOpen && <div className="pilot-nav-children">{group.links.map(renderLink)}</div>}
          </section>;
        })}
      </nav>
      <div className="pilot-sidebar-footer"><div className="pilot-sidebar-note"><span className="pilot-workspace-dot"/><span className="pilot-sidebar-note-copy"><strong>Cloud workspace</strong><small>Daily sales and inventory</small></span></div><button type="button" className="pilot-signout" onClick={logout}><LogOut size={17}/><span>Sign out</span></button></div>
    </aside>
    <div className="app-main" id="main-content" tabIndex={-1}>{children}</div>
  </div>;
}
