import type { NextConfig } from "next";
import { loadEnv } from "@svm/db/env";

// Load the repo-root .env.local / .env so SITE_ACCESS_KEY, DATABASE_URL and the
// provider keys reach the dev server. Hosted deployments set them in the dashboard.
loadEnv();

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Node-only server libraries stay external to the server bundle.
  serverExternalPackages: ["pg-boss", "postgres", "@supabase/supabase-js", "dotenv"],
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
