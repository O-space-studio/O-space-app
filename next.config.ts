import type { NextConfig } from "next";

// shortcut: a day's cache because these filenames have no content hash;
// rename a file (or hash the names) when it changes, then this can be immutable.
const staticAssetCache = {
  key: "Cache-Control",
  value: "public, max-age=86400, stale-while-revalidate=604800",
};

// Browsers use HTTPS only for this site for a year, even if a link says http.
// No includeSubDomains: other subdomains may not serve HTTPS.
const hsts = {
  key: "Strict-Transport-Security",
  value: "max-age=31536000",
};

const nextConfig: NextConfig = {
  // Builds a self-contained server in .next/standalone, which the Dockerfile runs
  output: "standalone",
  experimental: {
    agentUpgrade: "security",
  },
  async headers() {
    return [
      { source: "/:path*", headers: [hsts] },
      { source: "/landing/:path*", headers: [staticAssetCache] },
      { source: "/textures/:path*", headers: [staticAssetCache] },
    ];
  },
};

export default nextConfig;
