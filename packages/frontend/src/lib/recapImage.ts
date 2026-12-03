import type { RecapCard } from "./recapCards";
import { recapCutoff } from "./recapCards";
import type { RecapData } from "./recapMetrics";

/** One export renderer for Save and Share. No full wallet addresses or amounts. */
export async function renderRecapImage(card: RecapCard, data: RecapData): Promise<File> {
  const canvas = document.createElement("canvas"); canvas.width = 1080; canvas.height = 1350;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image export is unavailable in this browser.");
  const ctx: CanvasRenderingContext2D = context;
  const colors = { blue: "#62a6ff", green: "#65e4b4", pink: "#ff94ce", gold: "#ffe09a" };
  const accent = colors[card.tone], gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
  gradient.addColorStop(0, "#142651"); gradient.addColorStop(1, "#050916");
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1080, 1350);
  ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.strokeRect(38, 38, 1004, 1274);
  ctx.fillStyle = accent; ctx.font = "bold 28px sans-serif"; ctx.fillText("TICKR / YOUR SEASON", 80, 116);
  ctx.fillStyle = "#ffffff"; ctx.font = "bold 120px sans-serif"; ctx.fillText("2026", 75, 270);
  function lines(value: string, size: number, y: number, maxLines: number, color: string, bold = false) {
    ctx.font = `${bold ? "bold " : ""}${size}px sans-serif`; ctx.fillStyle = color;
    const words = value.split(/\s+/), wrapped: string[] = []; let line = "";
    for (const word of words) {
      if (ctx.measureText(`${line} ${word}`).width > 900 && line) { wrapped.push(line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    if (line) wrapped.push(line);
    wrapped.slice(0, maxLines).forEach((part, i) => {
      let output = part;
      if (i === maxLines - 1 && wrapped.length > maxLines) { while (ctx.measureText(`${output}…`).width > 900) output = output.slice(0, -1); output += "…"; }
      ctx.fillText(output, 80, y + i * size * 1.3);
    });
  }
  lines(card.title, 33, 355, 2, accent, true);
  if (card.identity) lines(card.identity, 26, 167, 1, "#e4edff");
  lines(card.stat, 62, 485, 3, "#ffffff", true);
  lines(card.body, 35, 760, card.highlights ? 4 : 6, "#e4edff");
  if (card.highlights) card.highlights.forEach((line, i) => lines(line, 28, 970 + i * 45, 1, accent, true));
  if (card.note) lines(card.note, 25, 1060, 2, "#bbcae5");
  lines(`Through ${recapCutoff(data)} · ${data.network}${data.edition === "syncing" ? " · Partial history" : ""}`, 24, 1180, 2, accent);
  ctx.font = "23px sans-serif"; ctx.fillStyle = "#bbcae5"; ctx.fillText("Configured TICKR sources · Single-outcome accuracy", 80, 1260);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("Could not create your card.")), "image/png"));
  return new File([blob], `tickr-2026-${card.id}.png`, { type: "image/png" });
}
