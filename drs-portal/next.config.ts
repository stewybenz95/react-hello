import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: { root: __dirname },
  // pdf-lib is used by the bot + upload validation on the server only.
  serverExternalPackages: ["pdf-lib"],
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
};

export default nextConfig;
