"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Gift, X } from "lucide-react";

const dismissalKey = "tickr:jackpot-500-usdc:dismissed";

export function CampaignBanner() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try { setVisible(localStorage.getItem(dismissalKey) !== "1"); } catch { setVisible(true); }
  }, []);
  if (!visible) return null;
  return <div className="bg-[#153b79] text-white">
    <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
      <Gift className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
      <Link href="/campaign" className="min-w-0 flex-1 text-sm leading-5 hover:underline">The jackpot campaign is ongoing. <strong>Join for 500 USDC in rewards.</strong></Link>
      <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-white/15" aria-label="Dismiss jackpot announcement permanently on this device" onClick={() => { try { localStorage.setItem(dismissalKey, "1"); } catch { /* Still dismiss for this visit. */ } setVisible(false); }}><X className="h-4 w-4" /></button>
    </div>
  </div>;
}
