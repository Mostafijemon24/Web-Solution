import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  output: "standalone",
  eslint: { ignoreDuringBuilds: true },
  serverExternalPackages: ["pdfkit", "exceljs", "sharp", "otplib"],
  env: {
    APP_URL: process.env.APP_URL || "http://localhost:3000",
  },
};

export default nextConfig;
