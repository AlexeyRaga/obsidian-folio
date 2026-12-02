/** Open-app schedule only: no OS daemon, overlapping work or tight failure loop. */
export interface ScheduleState {
  enabled: boolean;
  ready: boolean;
  busy: boolean;
  lastSyncAt?: string;
  lastAttemptAt?: string;
  retryPending?: boolean;
}
export class SyncSchedule {
  private timer?: ReturnType<typeof setInterval>;
  private stopped = false;
  private inFlight = false;
  private lastAttempt?: number;
  constructor(
    private state: () => ScheduleState,
    private refresh: () => Promise<boolean>,
    private now: () => number = Date.now,
  ) {}
  start(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => void this.check(), 60000);
    void this.check(true);
  }
  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
  async check(onOpen = false): Promise<void> {
    if (this.stopped || this.inFlight) return;
    const state = this.state(),
      now = this.now();
    if (!state.enabled || !state.ready || state.busy) return;
    const last = state.lastSyncAt ? Date.parse(state.lastSyncAt) : NaN;
    if (
      !onOpen &&
      !state.retryPending &&
      Number.isFinite(last) &&
      last <= now &&
      now - last < 6 * 3600000
    )
      return;
    const persistedAttempt = state.lastAttemptAt
      ? Date.parse(state.lastAttemptAt)
      : NaN;
    if (
      state.retryPending &&
      Number.isFinite(persistedAttempt) &&
      persistedAttempt <= now &&
      now - persistedAttempt < 15 * 60000
    )
      return;
    if (
      this.lastAttempt !== undefined &&
      now >= this.lastAttempt &&
      now - this.lastAttempt < 15 * 60000
    )
      return;
    this.inFlight = true;
    this.lastAttempt = now;
    try {
      await this.refresh();
    } catch {
      /* The coordinator reports fixed errors; scheduler never logs provider exceptions. */
    } finally {
      this.inFlight = false;
    }
  }
}
