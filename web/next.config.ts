import type { NextConfig } from "next";

// The browser only ever talks to Next.js (port 3000). Anything under /api is
// forwarded to FastAPI, so the "uid" cookie stays on one origin and we need no CORS.
// Set BACKEND_URL to wherever FastAPI runs. Next.js reads it when it builds, so after
// changing it on a host, redeploy. Local development falls back to port 8000;
// a production build refuses to guess, so a missing value fails loudly.
const BACKEND = (
  process.env.BACKEND_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://127.0.0.1:8000")
).replace(/\/$/, "");
if (!BACKEND) {
  throw new Error("BACKEND_URL is not set. Set it to the backend address, e.g. https://promptly-api.onrender.com");
}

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
