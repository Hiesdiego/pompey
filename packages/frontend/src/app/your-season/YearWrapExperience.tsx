"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import { useTickr } from "../../hooks/useTickr";
import { useMyProfile } from "../../hooks/useMyProfile";
import { ACTIVE_CHAIN_NAME } from "../../lib/contracts";
import { wrapIsVisible, WRAP, type YearWrap } from "../../lib/yearWrap";

const button = "rounded-full border border-white/30 px-5 py-3 text-sm font-bold transition hover:bg-white/10 disabled:opacity-30";
const coverage = "Covers indexed prediction markets on the current network across recorded seasons. League fixture pools, Cup and Meme Arena activity are not included.";

function cutoffLabel(cutoff: string) {
  const end = new Date(Math.min(Date.parse(cutoff) - 1, Date.parse(WRAP.endsAt) - 1));
  return end.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
}

async function downloadCard(data: YearWrap) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image downloads are unavailable in this browser.");
  const gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
  gradient.addColorStop(0, "#101e50"); gradient.addColorStop(1, "#030712");
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = "#93c5fd"; ctx.font = "bold 32px sans-serif";
  ctx.fillText("TICKR / YOUR SEASON", 80, 110);
  ctx.fillStyle = "#ffffff"; ctx.font = "bold 150px sans-serif";
  ctx.fillText("2026", 75, 290);
  ctx.font = "bold 58px sans-serif"; ctx.fillText(data.personality, 80, 420);
  const facts = [`${data.predictions} distinct picks`, `${data.markets} prediction markets`, `${data.activeDays} active days`, data.accuracy === null ? "Settled record still taking shape" : `${data.accuracy}% correct / ${data.settledPicks} settled picks`];
  ctx.font = "38px sans-serif";
  facts.forEach((line, index) => ctx.fillText(line, 80, 570 + index * 100));
  ctx.fillStyle = "#93c5fd"; ctx.font = "26px sans-serif";
  ctx.fillText(`Through ${cutoffLabel(data.cutoff)} / ${ACTIVE_CHAIN_NAME}`, 80, 1100);
  ctx.fillText("Indexed prediction markets only. Single-outcome accuracy.", 80, 1150);
  ctx.fillStyle = "#ffffff"; ctx.fillText("tickrbase.top / Your next season awaits.", 80, 1250);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("Could not create your image.")), "image/png"));
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = "tickr-your-season-2026.png"; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function YearWrapExperience({ preview }: { preview: boolean }) {
  const { ready, authenticated, playerAddress, login } = useTickr();
  const { getAccessToken } = usePrivy();
  const { profile } = useMyProfile();
  const [visible, setVisible] = useState<boolean | null>(null);
  const [result, setResult] = useState<{ wallet: string; data: YearWrap } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState(0);
  const [shareMessage, setShareMessage] = useState("");
  const [downloading, setDownloading] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const refresh = () => setVisible(preview || wrapIsVisible());
    refresh(); const timer = window.setInterval(refresh, 30_000);
    return () => window.clearInterval(timer);
  }, [preview]);
  useEffect(() => {
    setResult(null); setError(""); setStep(0); setShareMessage("");
    if (!visible || !authenticated || !playerAddress) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30_000);
    let active = true;
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) throw new Error("Please sign in again to open your season.");
        const response = await fetch(`/api/social/wrap?walletAddress=${encodeURIComponent(playerAddress)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 404 ? "Your season is available December 15 through January 7." : "We couldn't load your season. Please try again.");
        const data = await response.json() as YearWrap;
        if (active) setResult({ wallet: playerAddress, data });
      } catch (e) {
        if (active) setError(e instanceof Error && e.name !== "AbortError" ? e.message : "Your season took too long to load. Please try again.");
      } finally { window.clearTimeout(timeout); }
    })();
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [visible, authenticated, playerAddress, getAccessToken, attempt]);

  const data = authenticated && result?.wallet === playerAddress ? result.data : null;
  const shell = "mx-auto max-w-3xl rounded-[2rem] bg-gradient-to-br from-[#162c70] via-[#101b3e] to-[#040914] p-6 text-white sm:p-12";
  if (visible === null || !ready) return <div className={shell} role="status">Preparing your season…</div>;
  if (!visible) return <section className={shell}><p className="text-sm font-bold tracking-widest text-blue-200">TICKR / YOUR SEASON</p><h1 className="mt-6 text-4xl font-black">Your 2026, replayed.</h1><p className="mt-6 text-lg">Available December 15, 2026 through January 7, 2027 (West Africa Time).</p><Link className={`${button} mt-8 inline-block`} href="/fixtures">Explore fixtures</Link></section>;
  if (!authenticated) return <section className={shell}><h1 className="text-4xl font-black">Your 2026 on TICKR.</h1><p className="my-6 text-lg">Your calls, your moments, your season. Sign in to open your private recap.</p><button className={button} onClick={login}>Sign in</button></section>;
  if (error) return <section className={shell}><h1 className="text-3xl font-black">Your season</h1><p role="alert" className="my-6">{error}</p><button className={button} onClick={() => setAttempt((n) => n + 1)}>Try again</button></section>;
  if (!data) return <div className={shell} role="status">Finding your calls and moments…</div>;

  const cards = data.predictions === 0 ? [
    { title: "Your TICKR debut awaits.", stat: "A new chapter", body: "No indexed prediction-market picks were found for this wallet in the recap period. Activity in other parts of TICKR isn't covered here." },
    { title: "A word from the booth", stat: "Dee & Rekt", body: data.dee, extra: data.rekt },
    { title: "See you next season.", stat: "2027", body: "More fixtures. More stories. Your first call is still ahead." },
  ] : [
    { title: `${profile?.username ? `@${profile.username}, your` : "Your"} 2026 on TICKR.`, stat: `${data.predictions} picks`, body: `Across ${data.markets} prediction markets, ${data.activeDays} active days and ${data.seasons} recorded seasons.` },
    { title: "The calls that landed", stat: data.accuracy === null ? "Still unfolding" : `${data.accuracy}% correct`, body: `${data.correctPicks} correct out of ${data.settledPicks} settled, single-outcome picks. Top-ups count once; hedged, voided and unresolved markets stay out of accuracy.` },
    { title: "Your corner of the league", stat: data.favouriteFormat ?? "The possibilities", body: `Your most-played market format, by distinct markets. You explored ${data.formats} ${data.formats === 1 ? "format" : "formats"}.` },
    { title: "One to replay", stat: data.standout ? "A call that landed" : "The story continues", body: data.standout ? `${data.standout.format} · Market #${data.standout.marketId} · Season ${data.standout.season}. Your most recently settled correct single-outcome pick.` : "No settled correct single-outcome pick in this recap yet. Every season starts somewhere." },
    { title: "The booth's verdict", stat: "Dee & Rekt", body: data.dee, extra: data.rekt },
    { title: "Your season card", stat: data.personality, body: data.markets < 5 ? "Your opening chapter: fewer than five markets played." : data.formats >= 3 ? "Three or more market formats explored. You like to see what the league has to offer." : "Five or more markets, focused on fewer than three formats. You have your favourites." },
  ];
  const card = cards[step] ?? cards[0];
  const shareText = `My 2026 on TICKR: ${data.predictions} picks across ${data.markets} indexed prediction markets. ${data.personality}. Through ${cutoffLabel(data.cutoff)}. ${ACTIVE_CHAIN_NAME}.`;

  async function share() {
    setShareMessage("");
    try {
      if (navigator.share) await navigator.share({ title: "My 2026 on TICKR", text: shareText, url: `${window.location.origin}/your-season` });
      else { await navigator.clipboard.writeText(`${shareText} ${window.location.origin}/your-season`); setShareMessage("Summary copied. Your private recap stays private."); }
    } catch (e) { if (!(e instanceof Error && e.name === "AbortError")) setShareMessage("Sharing is unavailable. You can download your card instead."); }
  }

  return <section className={shell} aria-label="Your 2026 season"
    onTouchStart={(e) => { const touch = e.touches[0]; touchStart.current = { x: touch.clientX, y: touch.clientY }; }}
    onTouchEnd={(e) => {
      const start = touchStart.current;
      touchStart.current = null;
      const touch = e.changedTouches[0];
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) setStep((n) => Math.max(0, Math.min(cards.length - 1, n + (dx < 0 ? 1 : -1))));
    }}>
    {preview && <p className="mb-5 rounded-lg bg-amber-300/15 p-3 text-sm text-amber-100">Development preview · Real wallet data · Campaign is scheduled for December 15.</p>}
    <div className="flex items-center justify-between gap-4 text-sm font-bold tracking-widest text-blue-200"><span>TICKR / YOUR SEASON</span><span>2026</span></div>
    <nav aria-label="Recap cards" className="my-8 flex gap-2">{cards.map((item, i) => <button key={item.title} aria-label={`Card ${i + 1}: ${item.title}`} aria-current={step === i ? "step" : undefined} onClick={() => setStep(i)} className="flex-1 py-3"><span className={`block h-1 rounded-full ${i === step ? "bg-blue-300" : "bg-white/20"}`} /></button>)}</nav>
    <div aria-live="polite" className="min-h-[23rem]">
      <h1 className="text-xl font-semibold text-blue-100">{card.title}</h1>
      <p className="mt-6 break-words font-display text-5xl font-black leading-tight sm:text-7xl">{card.stat}</p>
      <p className="mt-7 max-w-xl text-lg leading-relaxed text-blue-50">{card.extra ? "Dee: " : ""}{card.body}</p>
      {card.extra && <p className="mt-5 border-l-2 border-pink-400 pl-4 text-lg leading-relaxed text-pink-100">Rekt: {card.extra}</p>}
    </div>
    <div className="mt-8 flex items-center justify-between gap-4"><button className={button} disabled={step === 0} onClick={() => setStep((n) => n - 1)}>Previous</button><span className="text-sm text-blue-200">{step + 1} / {cards.length}</span><button className={button} disabled={step === cards.length - 1} onClick={() => setStep((n) => n + 1)}>Next</button></div>
    {step === cards.length - 1 && data.predictions > 0 && <div className="mt-8 flex flex-wrap gap-3"><button className={button} onClick={share}>Share summary</button><button disabled={downloading} className={button} onClick={async () => { setDownloading(true); setShareMessage(""); try { await downloadCard(data); } catch (e) { setShareMessage(e instanceof Error ? e.message : "Download failed. Please try again."); } finally { setDownloading(false); } }}>{downloading ? "Creating card…" : "Download PNG"}</button></div>}
    <p role="status" className="mt-3 text-sm text-blue-200">{shareMessage}</p>
    <div className="mt-8 space-y-2 border-t border-white/15 pt-5 text-sm leading-relaxed text-blue-200"><p>Through {cutoffLabel(data.cutoff)} · {ACTIVE_CHAIN_NAME}. {Date.parse(data.cutoff) < Date.parse(WRAP.endsAt) ? "Your recap updates through December 31." : "2026 activity only; January picks are excluded."}</p><p>{coverage}</p><p>The booth uses scripted reactions to your recorded stats.</p></div>
  </section>;
}
