"use client";

import Link from "next/link";
import { Bell, BellOff } from "lucide-react";
import { useWatchlist } from "../lib/watchlist";

export function WatchButton({ marketId, label, compact = false }: { marketId: string; label?: string; compact?: boolean }) {
  const { wallet, entries, toggle } = useWatchlist();
  const buttonClass = `btn-secondary ${compact ? "h-11 w-11 shrink-0 !p-0" : ""}`;
  if (!wallet) return <Link href="/watchlist" aria-label={label ? `Watch ${label}` : "Watch"} className={buttonClass}><Bell className="h-4 w-4" />{!compact && "Watch"}</Link>;
  const watched = entries.some((e) => e.marketId === marketId);
  const caption = marketId.startsWith("team:") ? `${watched ? "Following" : "Follow"} ${label ?? "team"}` : marketId.startsWith("fixture:") ? watched ? "Watching match" : "Watch match" : watched ? "Watching" : "Watch";
  return <button type="button" onClick={() => toggle(marketId, label)} aria-pressed={watched} aria-label={`${watched ? "Unfollow" : "Follow"} ${label ?? "market"}`} className={`${buttonClass} ${watched ? "ring-2 ring-[#2E7CF6]" : ""}`}>{watched ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}{!compact && <span className="max-w-44 truncate">{caption}</span>}</button>;
}
