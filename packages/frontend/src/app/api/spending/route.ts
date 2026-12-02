import { isAddress } from "viem";
import { requireLinkedWallet } from "@/lib/privyServer";
import { getSupabase } from "@/lib/supabaseServer";
import { getPublicClient } from "@/hooks/usePublicClient";

export const dynamic = "force-dynamic";

async function handle(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.toLowerCase() ?? "";
  if (!isAddress(wallet)) return Response.json({ error: "A valid wallet is required." }, { status: 400 });
  const auth = await requireLinkedWallet(req, wallet);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  const db = getSupabase();
  if (!db) return Response.json({ error: "Spending controls are temporarily unavailable." }, { status: 503 });
  let body: Record<string, unknown> = { action: "read" };
  if (req.method === "POST") {
    try { body = await req.json(); } catch { return Response.json({ error: "Invalid request." }, { status: 400 }); }
  }
  if (!body || !["read", "configure", "reserve", "broadcast", "release"].includes(String(body.action))) return Response.json({ error: "Invalid action." }, { status: 400 });
  const amount = (value: unknown) => value === null || value === undefined ? null : typeof value === "string" && /^[1-9]\d{0,30}$/.test(value) ? value : undefined;
  const daily = amount(body.dailyLimit), weekly = amount(body.weeklyLimit), stake = amount(body.amount);
  if (daily === undefined || weekly === undefined || stake === undefined) return Response.json({ error: "Enter a valid positive TICK amount." }, { status: 400 });
  if (["reserve", "broadcast", "release"].includes(String(body.action)) && (typeof body.id !== "string" || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(body.id))) return Response.json({ error: "Invalid reservation." }, { status: 400 });
  if (body.action === "release") {
    const { data: reservation, error } = await db.from("spending_reservations").select("tx_hash").eq("owner_id", auth.userId).eq("id", body.id).maybeSingle();
    if (error || !reservation) return Response.json({ error: "Reservation unavailable." }, { status: 409 });
    // Never free a broadcast stake while its outcome is unknown.
    if (!reservation.tx_hash) return Response.json({ error: "An unconfirmed submission remains counted." }, { status: 409 });
    if (reservation.tx_hash) {
      try {
        const receipt = await getPublicClient().getTransactionReceipt({ hash: reservation.tx_hash as `0x${string}` });
        if (receipt.status !== "reverted") return Response.json({ error: "This stake remains counted." }, { status: 409 });
      } catch { return Response.json({ error: "This pending stake remains counted." }, { status: 409 }); }
    }
  }
  if (body.action === "broadcast" && (typeof body.tx !== "string" || !/^0x[\da-f]{64}$/i.test(body.tx))) return Response.json({ error: "Invalid transaction." }, { status: 400 });
  const hours = body.pauseHours ?? 0;
  if (typeof hours !== "number" || ![0,24,168,720].includes(hours)) return Response.json({ error: "Invalid cooling-off duration." }, { status: 400 });
  const { data, error } = await db.rpc("tickr_spending_control", {
    p_owner: auth.userId, p_action: body.action, p_wallet: wallet,
    p_daily: daily, p_weekly: weekly, p_pause_hours: hours, p_amount: stake,
    p_id: body.id ?? null, p_tx: body.tx ?? null,
  });
  if (error) {
    const expected = /limit would be exceeded|cooling-off period is active/.test(error.message);
    return Response.json({ error: expected ? error.message : "Spending controls could not be loaded. Please try again." }, { status: expected ? 409 : 503 });
  }
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
export const GET = handle;
export const POST = handle;
