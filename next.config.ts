import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Builds a self-contained server in .next/standalone, which the Dockerfile runs
  output: "standalone",
};

export default nextConfig;
