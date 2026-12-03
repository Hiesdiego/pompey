import { WRAP, wrapCutoff } from "./yearWrap";
import type { RecapData, RecapSource } from "./recapMetrics";

/** A ready cohort and the owner's stats must use the same fully scanned cutoff. */
export function recapCalculationTime(sources: RecapSource[], now: number) {
  if (!sources.length || sources.some((s) => s.status !== "ready" || !s.asOf || !Number.isFinite(Date.parse(s.asOf)))) return now;
  return Math.min(now, ...sources.map((s) => Date.parse(s.asOf!)));
}

export interface RecapCheckpoint { history_complete: boolean; scanned_through: string | null; updated_at: string }
export function sourceReadiness(mark: RecapCheckpoint | undefined, now: number): RecapSource["status"] {
  if (!mark) return "unavailable";
  const finalPeriod = now >= Date.parse(WRAP.endsAt);
  const recent = now - Date.parse(mark.updated_at) < 10 * 60_000;
  const through = !!mark.scanned_through && Date.parse(mark.scanned_through) >= Date.parse(wrapCutoff(now)) - (finalPeriod ? 0 : 120_000);
  if (mark.history_complete && through && (finalPeriod || recent)) return "ready";
  return recent || finalPeriod ? "syncing" : "unavailable";
}

export function reusableSnapshot(payload: Pick<RecapData, "edition" | "cutoff">, createdAt: string, now: number) {
  if (payload.edition === "final") return true;
  // A December cache must never delay generation of the completed-year edition.
  if (now >= Date.parse(WRAP.endsAt) && Date.parse(payload.cutoff) < Date.parse(WRAP.endsAt)) return false;
  return now - Date.parse(createdAt) < 5 * 60_000;
}
