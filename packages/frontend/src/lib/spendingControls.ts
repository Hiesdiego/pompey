export interface SpendingControls {
  dailyLimit: string | null; weeklyLimit: string | null;
  dailyUsed: string; weeklyUsed: string;
  coolingUntil: string | null; changeAt: string | null;
  nextDailyLimit: string | null; nextWeeklyLimit: string | null;
}

export async function spendingRequest(token: string, wallet: string, body?: Record<string, unknown>): Promise<SpendingControls> {
  const response = await fetch(`/api/spending?wallet=${encodeURIComponent(wallet)}`, {
    method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000), cache: "no-store",
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || "Spending controls are unavailable. Please try again.");
  return value as SpendingControls;
}
