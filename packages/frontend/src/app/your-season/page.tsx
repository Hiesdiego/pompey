import type { Metadata } from "next";
import { YearWrapExperience } from "./YearWrapExperience";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your 2026 season", robots: { index: false, follow: false } };

export default function YourSeasonPage() {
  const preview = process.env.NODE_ENV !== "production" && process.env.WRAP_PREVIEW === "true";
  return <YearWrapExperience preview={preview} />;
}
