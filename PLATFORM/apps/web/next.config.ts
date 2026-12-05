import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@tedarikhub/shared"],
  // Sol alttaki hızlı menüyle çakışmasın
  devIndicators: { position: "bottom-right" },
};

export default nextConfig;
