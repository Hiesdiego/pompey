import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface StatePatch { path: string[]; value?: unknown; remove?: boolean }
/** Send only changed counters, appended stakes and journal fields, not the
 * entire growing history on every transaction. */
export function statePatch(before: unknown, after: unknown, path: string[] = []): StatePatch[] {
  if (before === after) return [];
  if (before && after && typeof before === "object" && typeof after === "object" &&
      Array.isArray(before) === Array.isArray(after) && (!Array.isArray(before) || (after as unknown[]).length >= before.length)) {
    const previous = before as Record<string, unknown>, next = after as Record<string, unknown>;
    const operations: StatePatch[] = [];
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
      if (!(key in next)) operations.push({ path: [...path, key], remove: true });
      else if (!(key in previous)) operations.push({ path: [...path, key], value: next[key] });
      else operations.push(...statePatch(previous[key], next[key], [...path, key]));
    }
    return operations;
  }
  return [{ path, value: after }];
}

/** All journal writes are fenced by an expiring database lease. A second
 * Render instance cannot transact until the current holder stops or expires. */
export class HouseBotStore {
  readonly owner = randomUUID();
  private timer: ReturnType<typeof setInterval> | null = null;
  leased = false;
  private snapshot: unknown = null;
  private writes: Promise<void> = Promise.resolve();
  constructor(private db: SupabaseClient, private fleet: string) {}

  async acquire(): Promise<unknown> {
    const { data, error } = await this.db.rpc("house_bot_runtime_acquire", { p_fleet: this.fleet, p_owner: this.owner });
    if (error) throw new Error("House bot journal unavailable; apply the runtime SQL migration and import the existing journal");
    if (!data) throw new Error("Another worker holds the house bot fleet lease");
    this.snapshot = structuredClone(data);
    this.leased = true;
    if (!this.timer) {
      this.timer = setInterval(() => { void this.renew(); }, 30000);
      this.timer.unref?.();
    }
    return data;
  }

  private async renew(): Promise<void> {
    try {
      const { data, error } = await this.db.rpc("house_bot_runtime_renew", { p_fleet: this.fleet, p_owner: this.owner });
      if (error || data !== true) this.leased = false;
    } catch { this.leased = false; }
  }

  async save(state: unknown): Promise<void> {
    // Match the JSON actually stored by PostgREST. In particular, a new
    // unsigned request has hash: undefined; that must remove the previous
    // approval hash rather than emit a patch with a missing value.
    const next: unknown = JSON.parse(JSON.stringify(state));
    const write = this.writes.then(() => this.saveSnapshot(next));
    this.writes = write.catch(() => {});
    return write;
  }

  private async saveSnapshot(next: unknown): Promise<void> {
    try {
      if (!this.leased || !this.snapshot) throw new Error("Lease not acquired");
      const patch = statePatch(this.snapshot, next);
      if (!patch.length) return;
      const { data, error } = await this.db.rpc("house_bot_runtime_save_patch", { p_fleet: this.fleet, p_owner: this.owner, p_patch: patch });
      if (error || data !== true) throw new Error("Journal write failed");
      this.snapshot = next;
    } catch {
      this.leased = false;
      throw new Error("House bot journal write failed or fleet lease was lost; no transaction authorized");
    }
  }

  async release(): Promise<void> {
    await this.writes.catch(() => {});
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.leased = false;
    await this.db.rpc("house_bot_runtime_release", { p_fleet: this.fleet, p_owner: this.owner });
  }
}
