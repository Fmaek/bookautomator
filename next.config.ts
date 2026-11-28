import type { NextConfig } from "next";

// Pages fusionnées : les anciennes adresses mènent au bon onglet de la page qui les regroupe.
const MERGED: [string, string][] = [
  ["/calendar", "/marketing?tab=calendar"],
  ["/landing", "/marketing?tab=landing"],
  ["/hooks", "/marketing?tab=hooks"],
  ["/funnel", "/marketing?tab=funnel"],
  ["/bundle", "/marketing?tab=bundle"],
  ["/trends", "/research?tab=trends"],
  ["/forecast", "/sales?tab=forecast"],
  ["/stats", "/sales"],
];

const nextConfig: NextConfig = {
  // Rendu des livres animés : Remotion lance son propre empaqueteur et un navigateur, à charger tels quels par Node.
  serverExternalPackages: ["@remotion/bundler", "@remotion/renderer"],
  async redirects() {
    return MERGED.map(([source, destination]) => ({ source, destination, permanent: false }));
  },
};

export default nextConfig;
