import { randomInt } from "node:crypto";

export interface CommentaryFixture {
  fixtureId: bigint;
  matchdayIndex: number;
  kickoffMs: number;
  matchEndMs: number;
  settled: boolean;
  voided?: boolean;
}

export interface CommentarySlot { original: string; current: string | null }

/** Draw once, then persist these slots. The source array is never mutated. */
export function drawCommentary(fixtures: CommentaryFixture[], random = randomInt): CommentarySlot[] {
  const ids = fixtures.filter((f) => !f.voided && !f.settled).map((f) => String(f.fixtureId));
  if (!ids.length) return [];
  const count = Math.min(ids.length, random(3) + 1);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, count).map((id) => ({ original: id, current: id }));
}

/** Only voids surrender rights. Completed replacements keep their rights. */
export function transferCommentary(slots: CommentarySlot[], fixtures: CommentaryFixture[], now: number): CommentarySlot[] {
  const ordered = [...fixtures].sort((a, b) => a.kickoffMs - b.kickoffMs || (a.fixtureId < b.fixtureId ? -1 : 1));
  const occupied = new Set(slots.flatMap((s) => s.current ? [s.current] : []));
  return slots.map((slot) => {
    const current = ordered.find((f) => String(f.fixtureId) === slot.current);
    if (!current?.voided) return { ...slot };
    occupied.delete(String(current.fixtureId));
    const next = ordered.slice(ordered.indexOf(current) + 1).find((f) =>
      !f.voided && !f.settled && f.kickoffMs > now && !occupied.has(String(f.fixtureId)));
    const id = next ? String(next.fixtureId) : null;
    if (id) occupied.add(id);
    return { ...slot, current: id };
  });
}
