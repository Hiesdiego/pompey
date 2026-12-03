import type { Metadata } from "next";
import { StocksHub } from "../../components/StocksHub";
import { siteUrl } from "../../lib/siteUrl";

const title = "Stock Price Prediction League | TICKR";
const description = "Follow stock fixtures, compare company price performance, explore the standings, and back your team with TICK in the TICKR Stock League.";
const image = { url: "/stocks/image.png", width: 1672, height: 941, alt: "TICKR Stock Price Prediction League", type: "image/png" };

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/stocks" },
  openGraph: { type: "website", siteName: "TICKR", locale: "en_US", url: `${siteUrl()}/stocks`, title, description, images: [image] },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default function StocksPage() {
  return <StocksHub />;
}
