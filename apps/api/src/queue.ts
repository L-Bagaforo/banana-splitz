/** A simple in-process queue that runs one job at a time, in arrival order. */
export class JobQueue {
  private readonly pending: string[] = [];
  private running = false;
  private idleWaiters: Array<() => void> = [];

  constructor(
    private readonly runJob: (id: string) => Promise<void>,
    private readonly log: Pick<Console, "error"> = console,
  ) {}

  enqueue(id: string): void {
    this.pending.push(id);
    void this.drain();
  }

  get isBusy(): boolean {
    return this.running || this.pending.length > 0;
  }

  /** Resolves once nothing is running or waiting. */
  onIdle(): Promise<void> {
    if (!this.isBusy) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let id = this.pending.shift(); id !== undefined; id = this.pending.shift()) {
        try {
          await this.runJob(id);
        } catch (err) {
          this.log.error(`Job ${id} crashed the queue runner:`, err);
        }
      }
    } finally {
      this.running = false;
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const resolve of waiters) resolve();
    }
  }
}
