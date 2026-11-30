import type { Story, Kind } from "./leagueCommentaryStory.js";
import type { LeagueContext, NewsItem } from "./leagueCommentaryContext.js";

export function editorialStory(story: Story, kind: Kind, context: LeagueContext | null, news: NewsItem | null, aliases: [string, string]): Story {
  const statements = { ...story.statements, ...context?.statements };
  const result: Story = { ...story, statements, sources: context?.sources ?? [], symbols: aliases };
  if (news && kind === "interval" && !story.holding && news.title.length <= 160) {
    let headline = news.title;
    for (const [index, alias] of aliases.entries()) {
      if (!alias) continue;
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      headline = headline.replace(new RegExp(`\\b${escaped}\\b`, "g"), index === 0 ? story.teamA : story.teamB);
    }
    if (headline.length > 180) headline = headline.slice(0, 180).replace(/\s+\S*$/, "") + "...";
    result.event = "news";
    result.newsUrl = news.url;
    statements.news = `${news.source} reports: ${headline}`;
    statements.newsReaction = "Thanks, Ora. That is useful context. We cannot assume the report explains the price moves in this match.";
    statements.newsTake = "Dee, I would keep that report in mind without turning it into an explanation for every move.";
    result.sources = [{ label: news.source, url: news.url, publishedAt: news.publishedAt }];
  } else if (kind === "interval" && (story.holding || story.event === "pressure" || story.current.minute % 10 < 5)) {
    statements.hostReaction = story.holding ? `Thanks, Ora. Let us follow how ${story.teamA} and ${story.teamB} develop from here, without rushing the goal call.`
      : `Thanks, Ora. That gives us something useful to watch as ${story.teamA} and ${story.teamB} continue.`;
    if (story.current.minute >= 20 && story.current.minute % 20 < 5) statements.hostReaction += " Stay with us here on Tickr.";
  }
  if (kind === "post_match") statements.review += " Follow the next round here on Tickr.";
  return result;
}
