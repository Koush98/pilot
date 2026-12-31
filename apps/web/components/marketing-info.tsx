import type { Metadata } from "next";
import Link from "next/link";
import content from "../lib/marketing-content.json";

type PageKey = keyof typeof content;
export function marketingMetadata(key: PageKey): Metadata {
  const page = content[key];
  return {
    title: { absolute: `${page.title} | MyPilot` },
    description: page.description,
    alternates: { canonical: `https://mypilot.in/${key}` },
    robots: { index: true, follow: true },
    openGraph: { title: page.title, description: page.description, url: `https://mypilot.in/${key}`, siteName: "MyPilot", type: "website" }
  };
}
export function MarketingFooter() {
  return <footer style={{borderTop:"1px solid #cbd5e1", paddingTop:20, marginTop:30}}>
    <nav aria-label="MyPilot information" style={{display:"flex", flexWrap:"wrap", gap:16}}><Link href="/home">Home</Link><Link href="/pricing">Pricing</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Service terms</Link><Link href="/refunds">Refunds &amp; cancellations</Link><Link href="/support">Support</Link></nav>
    <p>MyPilot · A product by Koushiva Solutions</p>
  </footer>;
}
export function MarketingInfo({pageKey}: {pageKey: PageKey}) {
  const page = content[pageKey];
  return <main style={{maxWidth:900, margin:"auto", padding:"48px 24px", lineHeight:1.7}}>
    <Link href="/home">MyPilot home</Link>
    <h1>{page.title}</h1><p>{page.description}</p>
    {page.sections.map(section => <section key={section.heading}><h2>{section.heading}</h2><p>{section.body}</p></section>)}
    <p><Link className="primary-link" href="/support">Contact support</Link>{" · "}<Link href="/demo">Try sample billing</Link>{" · "}<Link href="/login">Sign in</Link></p>
    <MarketingFooter/>
  </main>;
}
