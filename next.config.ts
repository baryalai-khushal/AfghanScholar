import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  ...(process.env.NEXT_PILOT_DIST_DIR === ".next-pilot" ? { distDir: ".next-pilot" } : {}),
  outputFileTracingIncludes: { "/api/v1/**/*": ["./scripts/verify-pdf.cjs", "./node_modules/pdf-lib/**/*", "./node_modules/@pdf-lib/**/*", "./node_modules/pako/**/*", "./node_modules/tslib/**/*"] },
  poweredByHeader: false,
  agentRules: false,
  devIndicators: false,
  async headers() {
    const headers = [{ key: "Cache-Control", value: "private, no-store" }];
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
    ];
    return [
      { source: "/:path*", headers: security },
      { source: "/:locale/account/:path*", headers },
      { source: "/:locale/admin/:path*", headers },
      { source: "/:locale/auth/:path*", headers: [...headers, { key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
  async redirects() {
    return [{ source: "/", destination: "/en", permanent: false }];
  },
};
export default config;
