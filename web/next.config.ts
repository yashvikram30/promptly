import type { NextConfig } from "next";

// The browser only ever talks to Next.js (port 3000). Anything under /api is
// forwarded to FastAPI, so the "uid" cookie stays on one origin and we need no CORS.
const BACKEND = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  compress: false, // gzip can hold back streamed events until the end
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND}/:path*` }];
  },
};

export default nextConfig;
