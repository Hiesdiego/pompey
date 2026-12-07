/** Bounded TTL cache with shared in-flight reads. Failed reads are never cached. */
export class AsyncCache<K, V> {
  private readonly entries = new Map<K, { expires: number; value: Promise<V> }>();
  constructor(private readonly ttlMs: number, private readonly maxEntries = 2000, private readonly now = Date.now) {}

  get(key: K, load: () => Promise<V>): Promise<V> {
    const cached = this.entries.get(key);
    if (cached && cached.expires > this.now()) return cached.value;
    const entry = { expires: Infinity, value: Promise.resolve().then(load) };
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
    entry.value.then(() => { entry.expires = this.now() + this.ttlMs; }, () => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    return entry.value;
  }

  delete(key: K): void { this.entries.delete(key); }
  clear(): void { this.entries.clear(); }
}
