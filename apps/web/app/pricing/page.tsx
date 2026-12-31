import type {Metadata} from "next";
import Link from "next/link";
export const metadata:Metadata={title:{absolute:"MyPilot Pricing | Billing Software"},alternates:{canonical:"https://mypilot.in/pricing"},robots:{index:true,follow:true}};
export default function Pricing(){return <main style={{maxWidth:900,margin:"auto",padding:32}}><Link href="/home">MyPilot home</Link><h1>MyPilot pricing</h1><p>Explore the sample billing experience at no cost. Contact our team for current subscription prices, applicable taxes, user limits and renewal terms before purchasing.</p><p>No payment is collected on this page.</p><Link href="/demo">Try demo</Link>{" · "}<Link href="/support">Request pricing</Link>{" · "}<Link href="/login">Existing customer sign in</Link></main>;}
