import type { MetadataRoute } from "next";
import { docs } from "../lib/content";
import { docsImage, docsUrl } from "../lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: docsUrl, changeFrequency: "weekly", priority: 1, images: [docsImage.url] },
    ...docs.map(doc => ({ url: `${docsUrl}/${doc.slug}`, ...(doc.updatedAt ? { lastModified: doc.updatedAt } : {}), changeFrequency: "monthly" as const, priority: doc.slug === "stocks-maxxing" ? 0.9 : 0.7, images: [docsImage.url] })),
  ];
}
