import type { Observation } from "./leagueCommentaryStory.js";
export interface GoalHold { scoreA: number; scoreB: number; since: number; lastSeen: number }

/** A long sampling gap or restart starts a fresh hold; intermittent prices never count as continuous stability. */
export function heldScore(current: Observation, previous: Observation | null, pending: GoalHold | null, now: number, durationMs = 60_000) {
  if (!previous || current.scoreA === previous.scoreA && current.scoreB === previous.scoreB) return { ready: false, pending: null };
  const same = pending?.scoreA === current.scoreA && pending?.scoreB === current.scoreB && now - pending.lastSeen <= 90_000;
  const next: GoalHold = same ? { ...pending!, lastSeen: now } : { scoreA: current.scoreA, scoreB: current.scoreB, since: now, lastSeen: now };
  return { ready: now - next.since >= Math.max(0, durationMs), pending: next };
}
