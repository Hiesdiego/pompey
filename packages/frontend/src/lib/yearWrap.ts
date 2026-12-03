/** Explicit offsets keep the schedule independent of host time. Launch is UTC;
 * the existing WAT closing time and annual activity boundaries are preserved. */
export const WRAP = {
  year: 2026,
  opensAt: "2026-12-04T00:00:00Z",
  closesAt: "2027-01-08T00:00:00+01:00",
  startsAt: "2026-01-01T00:00:00+01:00",
  endsAt: "2027-01-01T00:00:00+01:00",
} as const;

function campaignTime(timestamp: string) {
  const date = new Date(timestamp);
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
  return `${day} at ${time} UTC`;
}

export const WRAP_AVAILABILITY = `Available from ${campaignTime(WRAP.opensAt)} until ${campaignTime(WRAP.closesAt)}.`;

export function wrapIsVisible(now = Date.now()) {
  return now >= Date.parse(WRAP.opensAt) && now < Date.parse(WRAP.closesAt);
}

export function wrapCutoff(now = Date.now()) {
  return new Date(Math.min(now, Date.parse(WRAP.endsAt))).toISOString();
}

/** Reuse a login's expiry across navigation; an expired badge never restarts. */
export function recapBadgeWindow(existingDeadline: number | undefined, now = Date.now()) {
  const deadline = existingDeadline ?? now + 30_000;
  return { deadline, remaining: Math.max(0, Math.min(30_000, deadline - now)) };
}

export const WRAP_FORMATS: Record<number, string> = {
  0: "Top gainer", 1: "Season champion", 2: "Head-to-head", 3: "Price target", 4: "Fixture spread",
};

export interface WrapStake {
  season_id: number;
  market_id: string | number;
  template_id: number;
  outcome: number;
  block_timestamp: string;
  markets: { state: string; winner_bitmap: string | null; resolved_at: string | null };
}

export interface YearWrap {
  cutoff: string;
  predictions: number;
  markets: number;
  activeDays: number;
  seasons: number;
  formats: number;
  settledPicks: number;
  correctPicks: number;
  accuracy: number | null;
  favouriteFormat: string | null;
  personality: string;
  standout: { marketId: string; season: number; format: string; settledAt: string } | null;
  dee: string;
  rekt: string;
}

/** Count distinct outcome selections, not top-ups. Hedged markets do not enter accuracy. */
export function buildYearWrap(rows: WrapStake[], now = Date.now()): YearWrap {
  const cutoff = wrapCutoff(now);
  const start = Date.parse(WRAP.startsAt);
  const end = Date.parse(cutoff);
  const eligible = rows.filter((r) => {
    const t = Date.parse(r.block_timestamp);
    return t >= start && t < end;
  });
  const groups = new Map<string, WrapStake[]>();
  const days = new Set<string>();
  for (const row of eligible) {
    const key = `${row.season_id}:${row.market_id}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
    days.add(new Date(Date.parse(row.block_timestamp) + 3_600_000).toISOString().slice(0, 10));
  }
  const formats = new Map<number, number>();
  let predictions = 0;
  let settledPicks = 0;
  let correctPicks = 0;
  const wins: WrapStake[] = [];
  for (const group of groups.values()) {
    const outcomes = new Set(group.map((r) => r.outcome));
    predictions += outcomes.size;
    const row = group[0];
    formats.set(row.template_id, (formats.get(row.template_id) ?? 0) + 1);
    const market = row.markets;
    const resolvedAt = Date.parse(market.resolved_at ?? "");
    if (outcomes.size !== 1 || market.state !== "resolved" || !Number.isFinite(resolvedAt) || resolvedAt >= end || market.winner_bitmap === null) continue;
    if (!/^\d+$/.test(market.winner_bitmap) || !Number.isInteger(row.outcome) || row.outcome < 0 || row.outcome > 255) continue;
    settledPicks++;
    if ((BigInt(market.winner_bitmap) & (1n << BigInt(row.outcome))) !== 0n) {
      correctPicks++;
      wins.push(row);
    }
  }
  const favourite = [...formats].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const favouriteFormat = favourite ? WRAP_FORMATS[favourite[0]] ?? "Other market" : null;
  const personality = !predictions ? "Your debut awaits" : groups.size < 5 ? "The Debutant" : formats.size >= 3 ? "The Explorer" : "The Specialist";
  wins.sort((a, b) => Date.parse(b.markets.resolved_at!) - Date.parse(a.markets.resolved_at!) || `${a.season_id}:${a.market_id}`.localeCompare(`${b.season_id}:${b.market_id}`));
  const win = wins[0];
  return {
    cutoff, predictions, markets: groups.size, activeDays: days.size,
    seasons: new Set(eligible.map((r) => r.season_id)).size, formats: formats.size,
    settledPicks, correctPicks, accuracy: settledPicks ? Math.round(correctPicks / settledPicks * 100) : null,
    favouriteFormat, personality,
    standout: win ? { marketId: String(win.market_id), season: win.season_id, format: WRAP_FORMATS[win.template_id] ?? "Prediction market", settledAt: win.markets.resolved_at! } : null,
    dee: !predictions ? "Your first chapter is still ahead. Join us for the next fixture." : `You made ${predictions} distinct picks across ${groups.size} markets. ${settledPicks ? `${correctPicks} of your ${settledPicks} settled, single-outcome picks were correct.` : "Your settled record is still taking shape."}`,
    rekt: !predictions ? "A clean sheet. Literally. Let's put something on it next season." : formats.size >= 3 ? "You explored the menu. Nobody can accuse you of ordering the same thing every time." : "You found your corner of the league and made yourself comfortable. Reserved seating next year?",
  };
}
