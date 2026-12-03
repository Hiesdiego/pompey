"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Sparkles } from "lucide-react";
import { useTickr } from "../hooks/useTickr";
import { recapBadgeWindow } from "../lib/yearWrap";

const RecapViewer = dynamic(() => import("./RecapViewer"), { ssr: false });
interface Campaign { visible: boolean; preview: boolean; serverNow: number; opensAt: string; closesAt: string }
const Context = createContext<{ openRecap: () => void; campaign: Campaign | null }>({ openRecap: () => {}, campaign: null });
export const useRecap = () => useContext(Context);

export function RecapProvider({ children }: { children: ReactNode }) {
  const { ready, authenticated, privyUserId } = useTickr();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [open, setOpen] = useState(false);
  const [badge, setBadge] = useState(false);
  const previousUser = useRef<string | null>(null);
  const expiry = useRef(new Map<string, number>());
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch("/api/social/wrap/status", { cache: "no-store", signal: controller.signal });
        if (response.ok && active) setCampaign(await response.json() as Campaign);
      } catch { /* A failed status check must not reveal a campaign early. */ }
    };
    void refresh(); const timer = window.setInterval(refresh, 30_000);
    return () => { active = false; controller.abort(); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!ready) return;
    if (!authenticated || !privyUserId) {
      if (previousUser.current) {
        expiry.current.delete(previousUser.current);
        try { sessionStorage.removeItem(`tickr:recap-badge:2026:${previousUser.current}`); } catch { /* Session-only fallback below. */ }
      }
      previousUser.current = null; setOpen(false); setBadge(false); return;
    }
    if (previousUser.current && previousUser.current !== privyUserId) setOpen(false);
    previousUser.current = privyUserId;
    if (!campaign?.visible) { setBadge(false); return; }
    const key = `tickr:recap-badge:2026:${privyUserId}`;
    let deadline = expiry.current.get(privyUserId);
    try { const stored = sessionStorage.getItem(key); if (stored && Number.isFinite(Number(stored))) deadline = Number(stored); } catch { /* Storage can be disabled. */ }
    if (deadline === undefined) { deadline = Date.now() + 30_000; expiry.current.set(privyUserId, deadline); try { sessionStorage.setItem(key, String(deadline)); } catch { /* Keep the in-memory expiry. */ } }
    const { remaining } = recapBadgeWindow(deadline);
    setBadge(remaining > 0);
    const timer = window.setTimeout(() => setBadge(false), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [ready, authenticated, privyUserId, campaign?.visible]);
  useEffect(() => { if (campaign && !campaign.visible) setOpen(false); }, [campaign]);
  const openRecap = () => { setBadge(false); setOpen(true); };
  return <Context.Provider value={{ openRecap, campaign }}>
    {children}
    {badge && !open && <button type="button" onClick={openRecap} aria-label="View your 2026 recap" className="group fixed right-3 top-1/2 z-40 flex h-14 -translate-y-1/2 items-center overflow-hidden rounded-full border border-blue-200/40 bg-[#174bc3] text-white shadow-xl shadow-blue-950/30 outline-offset-4 focus-visible:outline-2 focus-visible:outline-blue-300">
      <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-bold opacity-0 transition-all duration-200 group-hover:max-w-64 group-hover:pl-5 group-hover:opacity-100 group-focus-visible:max-w-64 group-focus-visible:pl-5 group-focus-visible:opacity-100 motion-reduce:transition-none">View your 2026 recap</span>
      <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center"><Sparkles className="h-5 w-5" aria-hidden="true" /><span className="text-[11px] font-black">2026</span></span>
    </button>}
    {open && <RecapViewer onClose={() => setOpen(false)} campaign={campaign} />}
  </Context.Provider>;
}
