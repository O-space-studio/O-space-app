import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Builds a self-contained server in .next/standalone, which the Dockerfile runs
  output: "standalone",
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
