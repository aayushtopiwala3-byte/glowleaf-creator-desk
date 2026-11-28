import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "imapflow", "mailparser", "nodemailer"],
  outputFileTracingIncludes: {
    "/api/template": ["./fixtures/official_template.xlsx"],
    "/api/evals/run": ["./fixtures/official_template.xlsx", "./node_modules/@electric-sql/pglite/dist/**/*"],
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
