const staticExport = process.env.PILOT_STATIC_EXPORT === "true";
if (staticExport) {
  const rawOrigin = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
  let origin;
  try { origin = new URL(rawOrigin); } catch { /* Report a single configuration error below. */ }
  if (!origin || origin.protocol !== "https:" || origin.origin !== rawOrigin || origin.username || origin.password) {
    throw new Error("Static export requires NEXT_PUBLIC_API_BASE_URL to be an HTTPS API origin without a trailing slash.");
  }
}

const nextConfig = staticExport
  ? { output: "export" }
  : {
      output: "standalone",
      experimental: { cpus: 1 },
      async rewrites() {
        return [
          { source: "/api/v1/:path*", destination: "http://localhost:5088/api/v1/:path*" },
          { source: "/health/:path*", destination: "http://localhost:5088/health/:path*" }
        ];
      }
    };

export default nextConfig;
