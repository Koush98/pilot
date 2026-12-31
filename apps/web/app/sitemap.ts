export const dynamic = "force-static";

import type { MetadataRoute } from "next";
export default function sitemap(): MetadataRoute.Sitemap {
 return ["/","/pricing","/privacy","/terms","/refunds","/hardware-shop-billing-software","/electrical-shop-billing-software","/sanitary-shop-billing-software","/paint-shop-billing-software"].map(path=>({url:"https://mypilot.in"+path}));
}
