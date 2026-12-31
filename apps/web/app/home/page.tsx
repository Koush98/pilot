import type { Metadata } from "next";
import Link from "next/link";
import { MarketingFooter } from "../../components/marketing-info";
export const metadata: Metadata = {
 title: { absolute: "Hardware & Electrical Shop Billing Software | MyPilot" },
 description: "Manage GST billing, stock, customer accounts and sales with MyPilot for Indian hardware, electrical, sanitary and paint shops.",
 alternates: { canonical: "https://mypilot.in/" },
 robots: { index: true, follow: true },
 openGraph: { title: "Hardware & Electrical Shop Billing Software | MyPilot", description: "Billing and inventory for Indian retailers.", url: "https://mypilot.in/", siteName: "MyPilot", locale: "en_IN", type: "website" }
};
const schema = {"@context":"https://schema.org","@graph":[{"@type":"Organization","@id":"https://mypilot.in/#organization","name":"Koushiva Solutions"},{"@type":"WebSite","@id":"https://mypilot.in/#website","name":"MyPilot","url":"https://mypilot.in/","publisher":{"@id":"https://mypilot.in/#organization"}},{"@type":"SoftwareApplication","@id":"https://mypilot.in/#software","name":"MyPilot POS","url":"https://mypilot.in/","applicationCategory":"BusinessApplication","operatingSystem":"Web browser","description":"Billing and inventory management for Indian retailers.","publisher":{"@id":"https://mypilot.in/#organization"}}]};
export default function Home() {
 return <main style={{maxWidth:1120,margin:"auto",padding:"clamp(20px,5vw,64px)",lineHeight:1.6}}>
 <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema)}}/>
 <header style={{display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:16}}><strong>MyPilot</strong><nav aria-label="Main navigation"><Link href="/demo">Try demo</Link>{" · "}<Link href="/pricing">Pricing</Link>{" · "}<Link href="/login">Log in</Link>{" · "}<Link href="/register">Register</Link></nav></header>
 <section style={{padding:"64px 0"}}><p>Built for Indian retailers</p><h1 style={{fontSize:"clamp(32px,5vw,56px)",lineHeight:1.15}}>Smart billing software for hardware &amp; electrical shops</h1><p>Manage billing, inventory, customer accounts and daily sales in one cloud-based platform.</p><Link className="primary-link" href="/register">Get started</Link>{" "}<Link href="/demo">Try interactive demo</Link></section>
 <section><h2>Built around your industry</h2><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:20}}>{[["Hardware","Tools, fasteners, pipes and fittings."],["Electrical","Wires, switches, fans and lighting."],["Sanitary","Plumbing accessories and bathroom fittings."],["Paint","Paint products, packaging and accessories."]].map(([name,description])=><article key={name} style={{border:"1px solid #cbd5e1",borderRadius:12,padding:20}}><h3><Link href={"/"+name.toLowerCase()+"-shop-billing-software"}>{name} shops</Link></h3><p>{description}</p></article>)}</div></section>
 <section style={{padding:"40px 0"}}><h2>More than a billing counter</h2><p>Organize GST invoices, stock movements, customer records, sales reports and employee access.</p><h2>Your business data matters</h2><p>Ask our team about available exports, subscription terms and data retention before choosing a plan. </p><Link href="/support">Contact support</Link></section>
 <MarketingFooter/></main>;
}
