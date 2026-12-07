import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        // Tailwind's loader is only for the global stylesheet. Applying it to
        // .module.css files bypasses Next's CSS Module class-name mapping.
        condition: { content: /@import\s+["']tailwindcss["']/ },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
