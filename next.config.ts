import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Loaded at runtime rather than bundled: both ship files the bundler can't inline.
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
};

export default nextConfig;
