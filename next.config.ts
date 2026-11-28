import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "imapflow", "mailparser", "nodemailer"],
  outputFileTracingIncludes: { "/api/template": ["./fixtures/official_template.xlsx"] },
};

export default nextConfig;
