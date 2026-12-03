"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { track } from "@vercel/analytics";
import { ChevronLeft, ChevronRight, Download, Share2, X, RotateCw } from "lucide-react";
import { useTickr } from "../hooks/useTickr";
import { recapCards, recapCutoff, type RecapCard } from "../lib/recapCards";
import { RECAP_VERSION, type RecapData } from "../lib/recapMetrics";
import { renderRecapImage } from "../lib/recapImage";
import { WRAP_AVAILABILITY } from "../lib/yearWrap";
import styles from "./RecapViewer.module.css";

interface Campaign { visible: boolean; preview: boolean }
function event(name: string, data?: RecapData, card?: RecapCard) {
  // Deliberately exclude wallet, username, snapshot ID, amounts and personal stats.
  try { track(`recap_${name}`, { version: data?.version ?? RECAP_VERSION, edition: data?.edition ?? "unknown", card: card?.id ?? "none" }); } catch { /* Analytics must never interrupt the viewer. */ }
}

export default function RecapViewer({ onClose, campaign }: { onClose: () => void; campaign: Campaign | null }) {
  const { ready, authenticated, playerAddress, login } = useTickr();
  const { getAccessToken } = usePrivy();
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [record, setRecord] = useState<{ wallet: string; data: RecapData } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState(0);
  const [message, setMessage] = useState("");
  const [image, setImage] = useState<{ key: string; file: File } | null>(null);
  const opened = useRef("");
  const completed = useRef("");
  const data = authenticated && record?.wallet === playerAddress ? record.data : null;
  const cards = data ? recapCards(data) : [];
  const index = Math.min(step, Math.max(0, cards.length - 1));
  const card = cards[index];
  const imageKey = data && card ? `${playerAddress}:${data.snapshotId}:${card.id}` : "";
  const file = image?.key === imageKey ? image.file : null;
  const verified = data?.sources.map((s) => s.asOf).filter((t): t is string => !!t && Number.isFinite(Date.parse(t))).sort()[0];
  const move = useCallback((delta: number) => { setStep((n) => Math.max(0, Math.min(cards.length - 1, n + delta))); setMessage(""); }, [cards.length]);

  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element?.showModal();
    return () => {
      element?.close(); document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected && previousFocus !== document.body) previousFocus.focus();
      else document.querySelector<HTMLButtonElement>('button[aria-label="Open account menu"]')?.focus();
    };
  }, []);
  useEffect(() => {
    setRecord(null); setError(""); setMessage(""); setImage(null);
    if (!campaign?.visible || !authenticated || !playerAddress) return;
    const controller = new AbortController(); let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 30_000);
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) throw new Error("Please sign in again to view your recap.");
        const response = await fetch(`/api/social/wrap?walletAddress=${encodeURIComponent(playerAddress)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(response.status === 404 ? WRAP_AVAILABILITY : body.error || "Your recap is unavailable. Please try again.");
        }
        const payload = await response.json() as RecapData;
        if (active) {
          let progress = 0;
          try {
            const saved = sessionStorage.getItem(`tickr:recap-progress:${playerAddress}:v${payload.version}`);
            progress = recapCards(payload).findIndex((c) => c.id === saved);
            if (progress < 0) progress = Number(saved) || 0;
          } catch { /* Resume is optional. */ }
          setStep(Math.max(0, Math.min(recapCards(payload).length - 1, progress)));
          setRecord({ wallet: playerAddress, data: payload });
        }
      } catch (e) { if (active) setError(e instanceof Error && e.name !== "AbortError" ? e.message : "Your recap took too long to load. Please try again."); }
      finally { window.clearTimeout(timeout); }
    })();
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [campaign?.visible, authenticated, playerAddress, getAccessToken, attempt]);
  useEffect(() => {
    if (!data || !card || !playerAddress) return;
    if (opened.current !== data.snapshotId) { opened.current = data.snapshotId; event("opened", data); }
    event("card_viewed", data, card);
    if (index === cards.length - 1 && completed.current !== data.snapshotId) { completed.current = data.snapshotId; event("completed", data); }
    try { sessionStorage.setItem(`tickr:recap-progress:${playerAddress}:v${data.version}`, card.id); } catch { /* Storage may be disabled. */ }
  }, [data, card?.id, index, cards.length, playerAddress]);
  useEffect(() => {
    setImage(null); setMessage("");
    if (!data || !card) return;
    let active = true;
    renderRecapImage(card, data).then((file) => { if (active) setImage({ key: imageKey, file }); }).catch(() => { if (active) setMessage("Image export is unavailable in this browser. You can still share the text."); });
    return () => { active = false; };
  }, [imageKey]);

  function save() {
    if (!file || !data || !card) return;
    event("download_clicked", data, card);
    const url = URL.createObjectURL(file), a = document.createElement("a");
    a.href = url; a.download = file.name; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setMessage("Card download requested.");
  }
  async function share() {
    if (!data || !card) return;
    event("share_attempted", data, card); setMessage("");
    const text = `My 2026 on TICKR${card.identity ? ` · ${card.identity}` : ""}: ${card.stat}. ${card.body} ${card.highlights?.join(". ") || ""} Through ${recapCutoff(data)} · ${data.network}${data.edition === "syncing" ? " · Partial history" : ""}.`;
    try {
      if (file && navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ files: [file], title: "My 2026 on TICKR", text });
        event("share_sheet_resolved", data, card);
      } else if (navigator.share) {
        await navigator.share({ title: "My 2026 on TICKR", text, url: `${window.location.origin}/your-season` });
        event("share_sheet_resolved", data, card);
      } else {
        await navigator.clipboard.writeText(`${text} ${window.location.origin}/your-season`);
        event("summary_copied", data, card); setMessage("Copied. Your private recap stays private.");
      }
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") event("share_cancelled", data, card);
      else { event("share_failed", data, card); setMessage("Sharing is unavailable. Try Save card instead."); }
    }
  }

  return <dialog ref={dialog} className={styles.dialog} aria-label="Your 2026 recap" aria-modal="true"
    onCancel={(e) => { e.preventDefault(); onClose(); }}
    onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); move(e.key === "ArrowRight" ? 1 : -1); } }}>
    <div className={styles.frame} data-tone={card?.tone ?? "blue"}>
      <header className={styles.header}><span>TICKR <span className={styles.muted}>/ YOUR SEASON</span></span><button type="button" aria-label="Close recap" onClick={onClose} className={styles.icon}><X size={20} /></button></header>
      {data && <nav aria-label="Recap cards" className={styles.progress}>{cards.map((c, i) => <button type="button" key={c.id} onClick={() => setStep(i)} aria-label={`Card ${i + 1}: ${c.title}`} aria-current={index === i ? "step" : undefined}><span className={i <= index ? styles.filled : ""} /></button>)}</nav>}
      <div className={styles.content} onTouchStart={(e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; }} onTouchEnd={(e) => {
        const start = touch.current, t = e.changedTouches[0]; touch.current = null;
        if (!start || !t) return;
        const dx = t.clientX - start.x, dy = t.clientY - start.y;
        if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
      }}>
        {!campaign ? <p role="status">Checking the recap schedule…</p> : !campaign.visible ? <><h2 id="recap-heading">Your 2026 recap</h2><p>{WRAP_AVAILABILITY}</p></> : !ready ? <p role="status">Preparing your recap…</p> : !authenticated ? <><h2 id="recap-heading">Your 2026, replayed.</h2><p>Sign in to open your private season cards.</p><button type="button" onClick={login} className={styles.action}>Sign in</button></> : error ? <><h2 id="recap-heading">Your recap</h2><p role="alert">{error}</p><button type="button" className={styles.action} onClick={() => setAttempt((n) => n + 1)}>Try again</button></> : !data || !card ? <p role="status">Finding your calls and moments…</p> : <article key={card.id} className={styles.card} aria-live="polite" aria-atomic="true">
          <p className={styles.eyebrow}>{campaign.preview ? "PREVIEW · " : ""}{data.edition === "final" ? "2026 / FINAL EDITION" : "2026 / THE STORY SO FAR"}</p>
          {card.identity && <p className={styles.identity}>{card.identity}</p>}
          <h2 id="recap-heading" className={styles.title}>{card.title}</h2>
          <p className={styles.stat}>{card.stat}</p>
          <p className={styles.body}>{card.body}</p>
          {card.highlights && <ul className={styles.highlights}>{card.highlights.map((line) => <li key={line}>{line}</li>)}</ul>}
          {card.id === "coverage" && <ul className={styles.sources}>{data.sources.length ? data.sources.map((source) => <li key={source.address}><span>{source.label}</span><span>{source.status === "ready" ? "Ready" : source.status === "syncing" ? "Syncing" : "Unavailable"}</span></li>) : <li>No activity sources are configured.</li>}</ul>}
          {card.note && <p className={styles.note}>{card.note}{card.id === "coverage" && verified ? ` Oldest scan: ${new Date(verified).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} UTC.` : ""}</p>}
        </article>}
      </div>
      {data && card && <footer className={styles.footer}>
        <div className={styles.navigation}><button type="button" aria-label="Previous card" className={styles.icon} disabled={index === 0} onClick={() => move(-1)}><ChevronLeft size={22} /></button><span>{index + 1} / {cards.length}<span className={styles.hint}> · Swipe to explore</span></span><button type="button" aria-label="Next card" className={styles.icon} disabled={index === cards.length - 1} onClick={() => move(1)}><ChevronRight size={22} /></button></div>
        <div className={styles.actions}><button type="button" className={styles.action} disabled={!file} onClick={save}><Download size={16} /> Save card</button><button type="button" className={styles.action} onClick={share}><Share2 size={16} /> Share</button></div>
        <p className={styles.status} role="status">{message || `${data.network} · Through ${recapCutoff(data)}${data.edition === "syncing" ? " · Partial history" : ""}`}</p>
        <div className={styles.bottom}><button type="button" onClick={() => setStep(cards.length - 1)}>Data status</button>{data.edition !== "final" && <button type="button" onClick={() => setAttempt((n) => n + 1)}><RotateCw size={12} /> Refresh</button>}</div>
      </footer>}
    </div>
  </dialog>;
}
