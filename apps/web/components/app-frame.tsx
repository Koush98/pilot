"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Archive, BarChart3, Boxes, CircleDollarSign, ContactRound, Package, ReceiptText, Settings2 } from "lucide-react";

const sections = [
  { label: "Billing", href: "/pos", icon: ReceiptText, active: (path: string) => path === "/pos" },
  { label: "Items", href: "/#products", icon: Package, active: (path: string, hash: string) => path === "/" && hash === "#products" },
  { label: "Stock & purchases", href: "/#inventory", icon: Boxes, active: (path: string, hash: string) => path === "/" && hash === "#inventory" },
  { label: "Customers & suppliers", href: "/#customers", icon: ContactRound, active: (path: string, hash: string) => path === "/" && hash === "#customers" },
  { label: "Supplier balances", href: "/#inventory", icon: Archive, active: () => false },
  { label: "Accounts", href: "/#payments", icon: CircleDollarSign, active: (path: string, hash: string) => path === "/" && hash === "#payments" },
  { label: "Reports", href: "/#dashboard", icon: BarChart3, active: (path: string, hash: string) => path === "/" && hash === "#dashboard" },
  { label: "Settings", href: "/administration", icon: Settings2, active: (path: string) => path === "/administration" }
];

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const [hash, setHash] = useState("");
  useEffect(() => {
    const updateHash = () => setHash(window.location.hash);
    updateHash();
    window.addEventListener("hashchange", updateHash);
    return () => window.removeEventListener("hashchange", updateHash);
  }, [pathname]);
  const publicPage = pathname === "/login" || pathname === "/register";

  if (publicPage) return <div className="app-frame public-frame"><div className="app-main">{children}</div></div>;

  return <div className="app-frame">
    <aside className="pilot-sidebar">
      <Link href="/pos" className="pilot-brand" aria-label="Pilot Shop Desk home">
        <span className="pilot-mark">P</span><span><strong>PILOT</strong><small>SHOP DESK</small></span>
      </Link>
      <nav aria-label="Pilot sections">
        {sections.map(({ label, href, icon: Icon, active }) => <Link key={label} href={href} className={active(pathname, hash) ? "active" : ""} aria-current={active(pathname, hash) ? "page" : undefined}>
          <Icon size={18}/><span>{label}</span>
        </Link>)}
      </nav>
      <div className="pilot-sidebar-note"><strong>CLOUD EDITION</strong><span>One workspace for daily sales and stock.</span></div>
    </aside>
    <div className="app-main">{children}</div>
  </div>;
}
