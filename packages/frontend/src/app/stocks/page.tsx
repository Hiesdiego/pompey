import type { Metadata } from "next";
import { StocksHub } from "../../components/StocksHub";

export const metadata: Metadata = {
  title: "Stock League | TICKR",
  description: "Follow live stock matches, explore standings, and back your team in TICKR's Stock League.",
  alternates: { canonical: "/stocks" },
};

export default function StocksPage() {
  return <StocksHub />;
}
