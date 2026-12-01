import type { Metadata } from "next";
import { JackpotCampaign } from "./JackpotCampaign";

export const metadata: Metadata = {
  title: "Season Jackpot",
  description: "Seven fixtures. Seven correct picks. Enter the free TICKR stock and crypto jackpot every two days through December 16, 2026.",
};

export default function CampaignPage() {
  return <JackpotCampaign />;
}
