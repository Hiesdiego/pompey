export type BotTask = "stakes" | "creations" | "claims";
type Counts = Record<BotTask, number>;
export interface BotActivityState {
  completeSince: number;
  days: Record<string, Record<string, Counts>>;
  receipts: Record<string, number>;
}
const DAY = 86_400_000;
export const botActivityDay = (at: number) => new Date(at).toISOString().slice(0, 10);
export function botTask(method: string): BotTask | null {
  return method === "stake" ? "stakes" : method === "createMarket" || method === "createClash" ? "creations"
    : method === "claim" || method === "claimVoid" ? "claims" : null;
}
export function recordBotTask(state: BotActivityState, bot: string, method: string, hash: string, at: number): boolean {
  const task = botTask(method);
  const receipt = hash.toLowerCase();
  if (!task || state.receipts[receipt] !== undefined) return false;
  const workers = (state.days[botActivityDay(at)] ??= {});
  const counts = (workers[bot.toLowerCase()] ??= { stakes: 0, creations: 0, claims: 0 });
  counts[task]++;
  state.receipts[receipt] = at;
  return true;
}
export function pruneBotActivity(state: BotActivityState, now: number) {
  const cutoff = botActivityDay(now - 35 * DAY);
  for (const day of Object.keys(state.days)) if (day < cutoff) delete state.days[day];
  for (const [hash, at] of Object.entries(state.receipts)) if (at < now - 2 * DAY) delete state.receipts[hash];
}
export function botActivitySummary(state: BotActivityState | undefined, now = Date.now()) {
  const midnight = new Date(botActivityDay(now) + "T00:00:00Z").getTime();
  const monday = midnight - ((new Date(midnight).getUTCDay() + 6) % 7) * DAY;
  const month = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
  const summarize = (from: number) => {
    const workers = new Set<string>();
    const counts: Counts = { stakes: 0, creations: 0, claims: 0 };
    for (const [day, bots] of Object.entries(state?.days ?? {})) {
      if (day < botActivityDay(from) || day > botActivityDay(now)) continue;
      for (const [bot, tasks] of Object.entries(bots)) {
        workers.add(bot);
        for (const kind of ["stakes", "creations", "claims"] as const) counts[kind] += tasks[kind];
      }
    }
    return { from: new Date(from).toISOString(), workers: workers.size, ...counts,
      confirmedTasks: counts.stakes + counts.creations + counts.claims };
  };
  return { automated: true, timezone: "UTC", completeSince: state?.completeSince ?? null,
    definition: "Distinct house bots with a confirmed stake, creation or claim; approvals and failed attempts excluded",
    today: summarize(midnight), weekToDate: summarize(monday), monthToDate: summarize(month),
    last7Days: summarize(midnight - 6 * DAY), last30Days: summarize(midnight - 29 * DAY) };
}
