import type { MetadataRoute } from "next";
import { DEFAULT_SEO_DESCRIPTION, SITE_NAME } from "@/lib/seo-config";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — Live World Agendas & Civic Debate`,
    short_name: SITE_NAME,
    description: DEFAULT_SEO_DESCRIPTION,
    start_url: "/",
    display: "standalone",
    background_color: "#f3f4f6",
    theme_color: "#1D3557",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
