import type { NextConfig } from "next";

// shortcut: a day's cache because these filenames have no content hash;
// rename a file (or hash the names) when it changes, then this can be immutable.
const staticAssetCache = {
  key: "Cache-Control",
  value: "public, max-age=86400, stale-while-revalidate=604800",
};

const nextConfig: NextConfig = {
  // Builds a self-contained server in .next/standalone, which the Dockerfile runs
  output: "standalone",
  experimental: {
    agentUpgrade: "security",
  },
  async headers() {
    return [
      { source: "/landing/:path*", headers: [staticAssetCache] },
      { source: "/textures/:path*", headers: [staticAssetCache] },
    ];
  },
};

export default nextConfig;
