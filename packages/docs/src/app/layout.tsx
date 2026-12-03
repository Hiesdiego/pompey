import type { Metadata } from "next";
import "./globals.css";
import { docsDescription as description, docsImage, docsTitle, docsUrl, jsonLd } from "../lib/seo";

export const metadata: Metadata = {
  metadataBase: new URL(docsUrl),
  applicationName: "Tickr Docs",
  title: { default: docsTitle, template: "%s | Tickr Docs" },
  description,
  keywords: ["Tickr", "Tickr docs", "crypto prediction league", "stock prediction league", "TICK staking", "crypto price sources", "match scoring", "onchain settlement", "Base Sepolia"],
  category: "Documentation",
  creator: "Tickr",
  publisher: "Tickr",
  alternates: { canonical: "/" },
  robots: {
    index: true,
    follow: true,
    "max-image-preview": "large",
    "max-snippet": -1,
    "max-video-preview": -1,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  },
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION,
    other: process.env.BING_SITE_VERIFICATION ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION } : undefined,
  },
  icons: { icon: "/tickr-icon.svg", shortcut: "/tickr-icon.svg" },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: docsUrl,
    siteName: "Tickr Docs",
    title: docsTitle,
    description,
    images: [docsImage],
  },
  twitter: {
    card: "summary_large_image",
    site: "@tickrbase",
    title: docsTitle,
    description,
    images: [docsImage],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": "https://tickrbase.top/#organization",
        name: "Tickr",
        url: "https://tickrbase.top",
        logo: { "@type": "ImageObject", url: `${docsUrl}/tickr-icon.svg` },
      },
      {
        "@type": "WebSite",
        "@id": `${docsUrl}/#website`,
        name: "Tickr Docs",
        url: docsUrl,
        description,
        inLanguage: "en",
        image: docsImage.url,
        publisher: { "@id": "https://tickrbase.top/#organization" },
      },
    ],
  };
  return (
    <html lang="en">
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData) }} />
        {children}
      </body>
    </html>
  );
}
