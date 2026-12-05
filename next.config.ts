import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // AI paneli birkaç saniyede bir /api/llm-calls'ı yokluyor; geliştirme terminalini doldurmasın
  logging: {
    incomingRequests: { ignore: [/\/api\/llm-calls/] },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
