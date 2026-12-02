export type FollowLeague = "crypto" | "stocks";
export const fixtureWatchKey = (league: FollowLeague, season: string | number, id: string | number) => `fixture:${league}:${season}:${id}`;
export const teamWatchKey = (league: FollowLeague, id: number) => `team:${league}:${id}`;
export function isWatchKey(key: string) {
  return /^(?:(?:n|v|s)-)?(?:0|[1-9]\d*)$/.test(key) || /^fixture:(crypto|stocks):\d+:\d+$/.test(key) || /^team:(crypto|stocks):\d+$/.test(key);
}
export function watchHref(key: string) {
  const parts = key.split(":");
  if (parts[0] === "fixture") return `${parts[1] === "stocks" ? "/stocks" : ""}/match/${parts[3]}`;
  if (parts[0] === "team") return parts[1] === "stocks" ? "/stocks/fixtures" : "/fixtures";
  return `/markets/${key}`;
}
