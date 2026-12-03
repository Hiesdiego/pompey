import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { STOCK_TEAMS } from "@/lib/stockTeams";
import { leagueStockForSymbol, stockDisplaySymbol } from "@/lib/stockMarketContracts";
import { Brand, Card } from "./_design";
import { formatTickShort, OG_FINAL_CACHE, OG_HEIGHT, OG_LIVE_CACHE, OG_WIDTH, siteUrl } from "./_shared";

export interface StockFixtureDto {
  fixtureId: string;
  home: { name: string; symbol: string } | null;
  away: { name: string; symbol: string } | null;
  matchdayIndex?: number;
  kickoff?: string | null;
  settled: boolean;
  voided?: boolean;
  homeGoals?: number | null;
  awayGoals?: number | null;
}

export interface StockPoolDto {
  totalHome: string;
  totalDraw: string;
  totalAway: string;
  seed: string;
}

// Explicit font files give Satori real regular and bold faces on every host.
const fonts = Promise.all([
  readFile(join(process.cwd(), "public/fonts/TickrSans-Regular.ttf")),
  readFile(join(process.cwd(), "public/fonts/TickrSans-Bold.ttf")),
]);

async function stockLogo(symbol: string): Promise<string | null> {
  const team = leagueStockForSymbol(symbol);
  if (!team) return null;
  const ticker = stockDisplaySymbol(team.symbol);
  const extension = ticker === "MSTR" || ticker === "CRCL" ? "svg" : "png";
  try {
    const bytes = await readFile(join(process.cwd(), `public/stock-logos/${ticker}.${extension}`));
    return `data:image/${extension === "svg" ? "svg+xml" : "png"};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

function StockTeam({ team, logo, winner }: {
  team: { name: string; symbol: string };
  logo: string | null;
  winner: boolean;
}) {
  const roster = leagueStockForSymbol(team.symbol);
  const name = roster?.shortName ?? team.name;
  const ticker = stockDisplaySymbol(team.symbol);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 330, gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 132, height: 132, borderRadius: 30, background: "#152b49", border: `2px solid ${winner ? "#7fe0bd" : "#45648b"}`, marginBottom: 4 }}>
        {logo ? <img src={logo} alt={name} width={88} height={88} style={{ objectFit: "contain" }} /> : <span style={{ fontSize: 42, fontWeight: 700 }}>{ticker.slice(0, 4)}</span>}
      </div>
      <div style={{ fontSize: name.length > 18 ? 32 : 40, fontWeight: 700, letterSpacing: -1, lineHeight: 1.15, textAlign: "center", maxWidth: 330, maxHeight: 80, overflow: "hidden" }}>{name}</div>
      <div style={{ fontSize: 22, color: "#a8bdd8", letterSpacing: 2 }}>{ticker}</div>
    </div>
  );
}

export async function stockMatchCard(fixture: StockFixtureDto, pool: StockPoolDto | null) {
  const home = fixture.home!;
  const away = fixture.away!;
  const [[regular, bold], homeLogo, awayLogo] = await Promise.all([fonts, stockLogo(home.symbol), stockLogo(away.symbol)]);
  const score = fixture.settled && !fixture.voided && fixture.homeGoals != null && fixture.awayGoals != null
    ? [fixture.homeGoals, fixture.awayGoals] as const
    : null;
  const winner = score ? (score[0] > score[1] ? 0 : score[1] > score[0] ? 2 : 1) : null;
  const total = pool ? BigInt(pool.totalHome) + BigInt(pool.totalDraw) + BigInt(pool.totalAway) + BigInt(pool.seed) : null;
  const kickoff = fixture.kickoff ? new Date(fixture.kickoff) : null;
  const kickoffLabel = kickoff && !Number.isNaN(kickoff.getTime())
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(kickoff) + " UTC"
    : "Kickoff to be announced";
  const status = fixture.voided ? "VOIDED" : fixture.settled ? "FULL TIME" : fixture.matchdayIndex != null ? `MATCHDAY ${fixture.matchdayIndex + 1}` : "FIXTURE";
  const result = fixture.voided ? "Stakes refunded" : winner === 0 ? `${stockDisplaySymbol(home.symbol)} wins` : winner === 2 ? `${stockDisplaySymbol(away.symbol)} wins` : winner === 1 ? "Draw" : "Result pending";

  return new ImageResponse(
    <Card fontFamily="Tickr Sans">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Brand league="stocks" />
        <div style={{ display: "flex", fontSize: 18, fontWeight: 700, letterSpacing: 2, color: "#b7d6ff", border: "1px solid #45648b", padding: "12px 20px", borderRadius: 12 }}>{status}</div>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
        <StockTeam team={home} logo={homeLogo} winner={winner === 0} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 400, gap: 18 }}>
          <div style={{ fontSize: score ? 88 : 56, fontWeight: 700, letterSpacing: -2, lineHeight: 1, color: score ? "#fff" : "#9ac2ff" }}>{fixture.voided ? "VOID" : score ? `${score[0]} – ${score[1]}` : fixture.settled ? "FT" : "VS"}</div>
          <div style={{ fontSize: 20, color: fixture.settled ? "#7fe0bd" : "#a8bdd8", textAlign: "center" }}>{fixture.settled || fixture.voided ? result : kickoffLabel}</div>
        </div>
        <StockTeam team={away} logo={awayLogo} winner={winner === 2} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid #304967", paddingTop: 22, fontSize: 20, color: "#a8bdd8" }}>
        <span>{fixture.settled || fixture.voided ? "Stock Price Prediction League" : total != null ? `Match pool · ${formatTickShort(total)} TICK` : "Back your team. Climb the table."}</span>
        <span>{new URL(siteUrl()).host}/stocks/match/{fixture.fixtureId}</span>
      </div>
    </Card>,
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      fonts: [
        { name: "Tickr Sans", data: regular, weight: 400, style: "normal" },
        { name: "Tickr Sans", data: bold, weight: 700, style: "normal" },
      ],
      // Never freeze a fallback or a result whose score is still pending.
      headers: { "Cache-Control": fixture.settled && (score !== null || fixture.voided) ? OG_FINAL_CACHE : OG_LIVE_CACHE },
    },
  );
}

export function fallbackStockMatchCard(id: string, title: string) {
  const voided = title.endsWith(" — Voided");
  title = title.replace(/ — Voided$/, "");
  const final = title.match(/^(.+?)\s+(\d+)[–-](\d+)\s+(.+)$/);
  const pending = title.match(/^(.+?)\s+FT\s+(.+)$/);
  const [home, away] = final ? [final[1], final[4]] : pending ? [pending[1], pending[2]] : title.split(/\s+vs\.?\s+/i, 2);
  const team = (name: string) => {
    const roster = STOCK_TEAMS.find(stock => [stock.name, stock.shortName, stock.symbol, stockDisplaySymbol(stock.symbol)].some(value => value.toLowerCase() === name.toLowerCase()));
    return { name: name.slice(0, 60), symbol: roster?.symbol ?? name.slice(0, 4).toUpperCase() };
  };
  return stockMatchCard({
    fixtureId: id,
    home: team(home || "Stock match"),
    away: team(away || "Opponent"),
    // A cached title is a hint, not an authoritative settled result.
    settled: Boolean(final || pending || voided),
    voided,
    homeGoals: final ? Number(final[2]) : null,
    awayGoals: final ? Number(final[3]) : null,
  }, null).then(response => {
    response.headers.set("Cache-Control", OG_LIVE_CACHE);
    return response;
  });
}
