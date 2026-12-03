import { WRAP } from "./yearWrap";
import type { RecapData, RecapMoment } from "./recapMetrics";
import { recapRankLabel } from "./recapIdentity";

export interface RecapCard { id: string; title: string; stat: string; body: string; note?: string; tone: "blue" | "green" | "pink" | "gold"; identity?: string; highlights?: string[] }
export function recapDate(value: string) { return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" }); }
export function recapCutoff(data: RecapData) { return recapDate(new Date(Date.parse(data.cutoff) - 1).toISOString()); }
export function recapCards(data: RecapData): RecapCard[] {
  const cards: RecapCard[] = [];
  const add = (id: string, title: string, stat: string, body: string, tone: RecapCard["tone"], note?: string) => cards.push({ id, title, stat, body, tone, note });
  const edition = data.edition === "final" ? "Your final 2026 edition" : "Your 2026 so far";
  if (!data.predictions) {
    add("intro", edition, data.edition === "syncing" ? "Your story is syncing" : "Your next chapter", data.edition === "syncing" ? "Some history is still catching up. We will show your record once the configured sources are ready." : "No picks were found for this wallet in the configured sources during the recap period.", "blue");
  } else {
    add("intro", edition, `${data.predictions} picks`, `${data.markets} contests. ${data.activeDays} active days. ${data.leagues} ${data.leagues === 1 ? "league" : "leagues"}. Your calls have a story.`, "blue");
    add("accuracy", "The calls that landed", data.accuracy === null ? "Still unfolding" : `${data.accuracy}% correct`, `${data.correctPicks} correct from ${data.settledPicks} settled single-outcome picks.`, "green", "Top-ups count once. Hedged, voided, unresolved and undated results are excluded.");
    const rank = data.ranking;
    add("rank", "Your place among predictors", recapRankLabel(rank), rank.status === "ranked" ? `${rank.correct} correct predictions. Rank #${rank.place} among ${rank.cohortSize} eligible wallets${rank.tied > 1 ? `, shared with ${rank.tied - 1} others` : ""}.` : rank.status === "syncing" ? "Your percentile will appear after every configured source has caught up." : "Make a settled single-outcome pick to enter the annual predictor ranking.", "gold", "Ranked by correct predictions, not profit or accuracy. The cohort includes wallets with eligible settled picks in this recap period; tied scores share a rank.");
    if (data.favouriteLeague) add("league", "Your home ground", data.favouriteLeague, "Your busiest league by distinct contests played.", "blue");
    if (data.favouriteTeam) add("team", "A familiar face", data.favouriteTeam, "The team or asset featured most often among your named picks.", "gold", `Team names were identified for ${data.teamCoverage} of ${data.predictions} picks. Ties use name order.`);
    const moment = (id: string, title: string, m: RecapMoment) => add(id, title, m.title, `Your pick: ${m.pick}. ${m.result}.`, "gold", recapDate(m.at));
    if (data.firstPick) moment("first", "Where your year began", data.firstPick);
    if (data.standout) moment("replay", "One to replay", data.standout);
    if (data.longestStreak > 1) add("streak", "Your strongest run", `${data.longestStreak} in a row`, "Your longest run of correct settled single-outcome picks, in settlement order.", "green", "Pending, hedged and voided contests are excluded from this sequence.");
  }
  add("dee", "Dee’s season review", "From the booth", data.dee, "blue", "A scripted review using your recorded facts.");
  add("rekt", "Rekt has the microphone", "The verdict", data.rekt, "pink", "A friendly roast. Your record supplies the facts.");
  if (data.predictions) add("summary", "Your 2026 season card", data.personality, `${data.predictions} picks · ${data.markets} contests · ${data.activeDays} active days${data.accuracy === null ? "" : ` · ${data.accuracy}% correct from ${data.settledPicks} settled picks`}.`, "gold", data.markets < 5 ? "Fewer than five contests: your opening chapter." : data.leagues >= 3 ? "Played across at least three leagues." : data.longestStreak >= 3 ? "A run of at least three correct settled picks." : "At least five contests played.");
  add("scope", "Your record, explained", "Facts, not guesses", "Your recap covers configured contracts on this network. Unavailable history stays unknown. Reopen during December to update your cards; January picks are excluded.", "blue", data.metadataComplete ? "Source status is on the next card." : "Some older picks have generic labels because their names could not be verified.");
  add("coverage", "The record behind your cards", `${data.sources.filter((s) => s.status === "ready").length} / ${data.sources.length} sources ready`, data.edition === "final" ? "Your final edition is saved." : Date.parse(data.cutoff) < Date.parse(WRAP.endsAt) ? "Your year is still unfolding." : "The final edition waits for every source to catch up.", "blue", "Source scans show how far your recorded history has caught up.");
  const identity = [data.identity.username ? `@${data.identity.username}` : "Your TICKR recap", data.identity.walletLabel].filter(Boolean).join(" · ");
  const crypto = data.identity.favouriteCryptoStatus === "set" ? data.identity.favouriteCrypto! : data.identity.favouriteCryptoStatus === "unavailable" ? "Name unavailable" : "Not selected";
  for (const card of cards) if (card.id === "intro" || card.id === "summary") {
    card.identity = identity;
    card.highlights = [`Favourite crypto: ${crypto}`, recapRankLabel(data.ranking)];
  }
  return cards;
}
