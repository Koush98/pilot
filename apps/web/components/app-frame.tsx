"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Activity, BarChart3, Boxes, BriefcaseBusiness, ChevronDown, FileBarChart, Home, LogOut, Menu, MoreHorizontal, Package, PackagePlus, ReceiptText, Settings2, ShoppingBag, Users, UserRound, WalletCards, X } from "lucide-react";
import { TerminalContextResponse, createClient, login, logout } from "../lib/api";
import { lockBodyScroll } from "../lib/body-scroll-lock";

type NavigationLink = { label: string; href: string; matches: (path: string) => boolean };
type NavigationGroup = { label: string; icon: typeof Boxes; links: NavigationLink[] };

const groups: NavigationGroup[] = [
  { label: "Operations", icon: Activity, links: [
    { label: "Sell", href: "/sales", matches: path => path === "/sales" || path === "/pos" },
    { label: "Items", href: "/items", matches: path => path === "/items" },
    { label: "Purchases", href: "/purchases", matches: path => path === "/purchases" || path.startsWith("/purchases/") },
    { label: "Opening stock", href: "/opening-stock", matches: path => path === "/opening-stock" },
    { label: "Breakage", href: "/breakage", matches: path => path === "/breakage" },
    { label: "Attendance", href: "/attendance", matches: path => path === "/attendance" }
  ] },
  { label: "Management", icon: BriefcaseBusiness, links: [
    { label: "Customers", href: "/customers", matches: path => path === "/customers" || path === "/parties" },
    { label: "Suppliers", href: "/suppliers", matches: path => path === "/suppliers" },
    { label: "Workers", href: "/workers", matches: path => path === "/workers" },
    { label: "Stores", href: "/stores", matches: path => path === "/stores" }
  ] },
  { label: "Reports", icon: FileBarChart, links: [
    { label: "Sales", href: "/reports/sales", matches: path => path === "/reports/sales" },
    { label: "Purchases", href: "/reports/purchases", matches: path => path === "/reports/purchases" },
    { label: "Stock", href: "/reports/stock", matches: path => path === "/reports/stock" },
    { label: "Profit & loss", href: "/reports/profit-loss", matches: path => path === "/reports/profit-loss" },
    { label: "Workers", href: "/reports/workers", matches: path => path === "/reports/workers" }
  ] },
  { label: "Settings", icon: Settings2, links: [
    { label: "Stores", href: "/stores", matches: path => path === "/stores" },
    { label: "Worker settings", href: "/settings/workers", matches: path => path === "/settings/workers" },
    { label: "Bill", href: "/settings/bill", matches: path => path === "/settings/bill" },
    { label: "Printer", href: "/settings/printer", matches: path => path === "/settings/printer" },
    { label: "Business", href: "/settings/business", matches: path => path === "/settings/business" },
    { label: "Category", href: "/settings/categories", matches: path => path === "/settings/categories" },
    { label: "Audits", href: "/settings/audits", matches: path => path === "/settings/audits" }
  ] }
];

const primaryLinks: NavigationLink[] = [
  { label: "Dashboard", href: "/", matches: path => path === "/" },
  { label: "Subscription", href: "/subscription", matches: path => path === "/subscription" }
];

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const [routeSearch, setRouteSearch] = useState("");
  const currentRoute = `${pathname}${routeSearch}`;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<string[] | null>(null);
  const [shopContext, setShopContext] = useState<TerminalContextResponse | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebarNav = useRef<HTMLElement>(null);
  const publicPage = ["/home","/demo","/pricing","/privacy","/terms","/refunds","/hardware-shop-billing-software","/electrical-shop-billing-software","/sanitary-shop-billing-software","/paint-shop-billing-software"].includes(pathname) || pathname === "/login" || pathname === "/register" || pathname === "/forgot-password" || pathname === "/support" || pathname === "/platform-admin";
  useEffect(() => { setDrawerOpen(false); }, [pathname]);
  useEffect(() => {
    if (publicPage) return;
    let active = true;
    login().then(async auth => { if (!active) return; if (auth.billingOnly && window.location.pathname !== "/subscription") { window.location.replace("/subscription"); return; } setPermissions(auth.permissions); if (auth.billingOnly) return; const api = createClient(auth.accessToken); const [boot, terminals] = await Promise.all([api.bootstrap(), api.terminals()]); const id = localStorage.getItem(`pilot-terminal:${auth.tenantId}`) || boot.terminalId; if (active) setShopContext(terminals.find(item => item.terminalId === id) ?? terminals[0] ?? null); }).catch(() => { if (active) setPermissions([]); });
    return () => { active = false; };
  }, [publicPage]);
  useEffect(() => { setRouteSearch(window.location.search); }, [pathname]);
  useEffect(() => { const updateSearch = () => setRouteSearch(window.location.search); window.addEventListener("popstate", updateSearch); return () => window.removeEventListener("popstate", updateSearch); }, []);
  useEffect(() => {
    const active = groups.find(group => group.links.some(link => link.matches(currentRoute)));
    setExpanded(current => active?.label ?? current);
  }, [pathname, currentRoute]);
  useEffect(() => {
    if (!drawerOpen) return;
    const mobile = window.matchMedia("(max-width: 1023px)");
    let unlock: (() => void) | null = null;
    const syncScrollLock = () => {
      if (mobile.matches && !unlock) unlock = lockBodyScroll();
      else if (!mobile.matches && unlock) { unlock(); unlock = null; }
    };
    syncScrollLock();
    mobile.addEventListener("change", syncScrollLock);
    if (sidebarNav.current) sidebarNav.current.scrollTop = 0;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { setDrawerOpen(false); menuButton.current?.focus(); } };
    window.addEventListener("keydown", closeOnEscape);
    return () => { unlock?.(); mobile.removeEventListener("change", syncScrollLock); window.removeEventListener("keydown", closeOnEscape); };
  }, [drawerOpen]);

  if (publicPage) return <div className="app-frame public-frame"><div className="app-main" id="main-content" tabIndex={-1}>{children}</div></div>;

  const permissionFor = (link: NavigationLink) => {
    if (link.href === "/" || link.href === "/attendance") return null;
    if (link.href === "/subscription") return "ManageSettings";
    if (link.href === "/sales") return "CompleteSale";
    if (link.href === "/items") return "ManageCatalog";
    if (["/purchases", "/opening-stock", "/breakage"].includes(link.href)) return "ManageInventory";
    if (link.href === "/workers") return "ManageEmployees";
    if (link.href === "/stores") return "ManageSettings";
    if (["/customers", "/suppliers"].includes(link.href)) return "CompleteSale";
    if (link.href.startsWith("/reports/")) return "ViewReports";
    if (link.href === "/settings/workers") return "ManageUsers";
    if (link.href === "/settings/audits") return "ViewAudit";
    if (link.href.startsWith("/settings/")) return "ManageSettings";
    return null;
  };
  const visibleGroups = permissions === null ? groups : groups.map(group => ({ ...group, links: group.links.filter(link => { const required = permissionFor(link); return required === null || permissions.includes(required); }) })).filter(group => group.links.length > 0);

  const renderLink = (link: NavigationLink) => {
    const Icon = link.label === "Dashboard" ? BarChart3 : link.label === "Subscription" ? WalletCards : link.label === "Sell" ? ReceiptText : link.label === "Items" ? Package : link.label === "Purchases" ? ShoppingBag : link.label === "Opening stock" ? PackagePlus : link.label === "Workers" || link.label === "Worker settings" ? UserRound : link.label === "Customers" || link.label === "Suppliers" ? Users : link.label === "Stores" ? ShoppingBag : link.label === "Stock" ? Boxes : link.label === "Audits" ? FileBarChart : Settings2;
    return <Link key={link.label} href={link.href} onClick={() => { setDrawerOpen(false); setRouteSearch(link.href.includes("?") ? link.href.slice(link.href.indexOf("?")) : ""); }} className={`pilot-nav-link${link.matches(currentRoute) ? " active" : ""}`} aria-current={link.matches(currentRoute) ? "page" : undefined}><Icon size={17}/><span>{link.label}</span></Link>;
  };

  return <div className="app-frame">
    <header className="pilot-mobile-header">
      <Link href="/" className="pilot-mobile-brand" aria-label="Pilot POS home"><span className="pilot-mark">P</span><strong>Pilot POS</strong></Link>
      {shopContext && <span className="pilot-mobile-context" title={`${shopContext.locationName} · ${shopContext.terminalName}`}>{shopContext.locationName} · {shopContext.terminalName}</span>}
      <button type="button" ref={menuButton} className="pilot-mobile-menu-button" aria-label={drawerOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={drawerOpen} aria-controls="pilot-sidebar-navigation" onClick={() => setDrawerOpen(value => !value)}>{drawerOpen ? <X size={21}/> : <Menu size={21}/>}</button>
    </header>
    {drawerOpen && <button type="button" className="pilot-drawer-backdrop" aria-label="Close navigation menu" tabIndex={-1} onClick={() => { setDrawerOpen(false); menuButton.current?.focus(); }}/>}
    <aside className={`pilot-sidebar${drawerOpen ? " drawer-open" : ""}`}>
      <div className="pilot-drawer-heading"><Link href="/" className="pilot-drawer-brand" aria-label="Pilot POS home"><span className="pilot-mark">P</span><strong>Pilot POS</strong></Link><button type="button" className="pilot-drawer-close" aria-label="Close navigation menu" onClick={() => { setDrawerOpen(false); menuButton.current?.focus(); }}><X size={19}/></button></div>
      <Link href="/" className="pilot-brand" aria-label="Pilot POS home"><span className="pilot-mark">P</span><span><strong>Pilot POS</strong></span></Link>
      <nav ref={sidebarNav} id="pilot-sidebar-navigation" className="pilot-sidebar-nav" aria-label="Pilot sections">
        <div className="pilot-nav-group">{primaryLinks.filter(link => link.href === "/").map(renderLink)}</div>
        {visibleGroups.map(group => {
          const Icon = group.icon; const isOpen = expanded === group.label; const containsActive = group.links.some(link => link.matches(currentRoute));
          return <section className={`pilot-nav-group group-${group.label.toLowerCase()}${containsActive ? " has-active" : ""}`} key={group.label}>
            <button className={`pilot-nav-group-toggle${containsActive ? " active" : ""}`} type="button" aria-expanded={isOpen} onClick={() => setExpanded(value => value === group.label ? null : group.label)}><Icon size={17}/><span>{group.label}</span><ChevronDown className={isOpen ? "expanded" : ""} size={15}/></button>
            {isOpen && <div className="pilot-nav-children">{group.links.map(renderLink)}</div>}
          </section>;
        })}
        {(permissions === null || permissions.includes("ManageSettings")) && <div className="pilot-nav-group">{primaryLinks.filter(link => link.href === "/subscription").map(renderLink)}</div>}
      </nav>
      <div className="pilot-sidebar-footer"><div className="pilot-sidebar-note"><span className="pilot-workspace-dot"/><span className="pilot-sidebar-note-copy"><strong>Cloud workspace</strong><small>Daily sales and inventory</small></span></div><button type="button" className="pilot-signout" onClick={logout}><LogOut size={17}/><span>Sign out</span></button></div>
    </aside>
    <nav className="pilot-mobile-nav" aria-label="Quick navigation">
      <Link href="/" className={pathname === "/" ? "active" : ""} aria-current={pathname === "/" ? "page" : undefined}><Home size={19}/><span>Home</span></Link>
      <Link href="/pos" className={pathname === "/pos" ? "active" : ""} aria-current={pathname === "/pos" ? "page" : undefined}><ReceiptText size={19}/><span>Sell</span></Link>
      <Link href="/items" className={pathname === "/items" ? "active" : ""} aria-current={pathname === "/items" ? "page" : undefined}><Package size={19}/><span>Items</span></Link>
      <Link href="/stock" className={pathname === "/stock" || pathname === "/opening-stock" ? "active" : ""} aria-current={pathname === "/stock" || pathname === "/opening-stock" ? "page" : undefined}><Boxes size={19}/><span>Stock</span></Link>
      <button type="button" className={drawerOpen ? "active" : ""} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(value => !value)}><MoreHorizontal size={19}/><span>More</span></button>
    </nav>
    <div className="app-main" id="main-content" tabIndex={-1}>{children}</div>
  </div>;
}
