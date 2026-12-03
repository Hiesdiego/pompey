import { WRAP, wrapIsVisible } from "@/lib/yearWrap";
export const dynamic = "force-dynamic";
export function GET() {
  const now = Date.now();
  const preview = process.env.NODE_ENV !== "production" && process.env.WRAP_PREVIEW === "true";
  return Response.json({ visible: preview || wrapIsVisible(now), preview, serverNow: now, opensAt: WRAP.opensAt, closesAt: WRAP.closesAt }, { headers: { "Cache-Control": "no-store" } });
}
