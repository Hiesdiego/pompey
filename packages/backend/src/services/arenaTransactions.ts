/** Shared signer lane for cup creation, settlement, voiding and debut creation. */
class ArenaTransactionQueue {
  private tail: Promise<unknown> = Promise.resolve();
  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
export const arenaTransactions = new ArenaTransactionQueue();
