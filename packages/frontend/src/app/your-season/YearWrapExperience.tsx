"use client";

import { useEffect, useRef } from "react";
import { useRecap } from "../../components/RecapProvider";
import { WRAP_AVAILABILITY } from "../../lib/yearWrap";

/** Direct links open the same overlay used by the login badge and account menu. */
export function YearWrapExperience({ preview }: { preview: boolean }) {
  const { openRecap, campaign } = useRecap();
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current && campaign) { opened.current = true; openRecap(); }
  }, [campaign, openRecap]);
  return <section className="mx-auto max-w-lg rounded-3xl border border-blue-400/20 bg-blue-500/5 p-8 text-center">
    <p className="text-sm font-bold text-blue-500">TICKR / YOUR SEASON</p>
    <h1 className="mt-4 font-display text-3xl font-black">Your 2026, one card at a time.</h1>
    <p className="mt-4 text-base text-zinc-500">Swipe through your calls and moments. Save or share any card.</p>
    <button type="button" onClick={openRecap} className="mt-6 min-h-12 rounded-full bg-blue-600 px-6 py-3 font-bold text-white">Open your recap</button>
    {(!campaign?.visible || preview) && <p className="mt-5 text-sm text-zinc-500">{preview ? "Development preview. " : ""}{WRAP_AVAILABILITY}</p>}
  </section>;
}
