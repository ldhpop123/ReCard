import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // VPS에서 Docker로 돌리기 위해 node_modules 없이 실행되는 standalone 빌드를 만든다.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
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
