import * as assert from "node:assert/strict";
import { SyncSchedule, ScheduleState } from "../src/remarkable/schedule";
let count = 0;
async function test(name: string, fn: () => unknown) {
  await fn();
  count++;
  console.log("PASS " + name);
}
async function main() {
  await test("Persisted partial failures respect cooldown across scheduler restarts", async () => {
    let now = 1000000,
      calls = 0;
    const state: ScheduleState = {
      enabled: true,
      ready: true,
      busy: false,
      lastSyncAt: new Date(now - 1000).toISOString(),
      lastAttemptAt: new Date(now).toISOString(),
      retryPending: true,
    };
    const refresh = async () => {
      calls++;
      return false;
    };
    const first = new SyncSchedule(
      () => state,
      refresh,
      () => now,
    );
    await first.check(true);
    assert.equal(calls, 0);
    first.stop();
    const restarted = new SyncSchedule(
      () => state,
      refresh,
      () => now,
    );
    now += 15 * 60000 - 1;
    await restarted.check(true);
    assert.equal(calls, 0);
    now++;
    await restarted.check();
    assert.equal(calls, 1);
    await restarted.check(true);
    assert.equal(calls, 1);
    restarted.stop();
  });
  await test("Automatic refresh requires enabled sync, selected folder/token and no current work", async () => {
    for (const state of [
      { enabled: false, ready: true, busy: false },
      { enabled: true, ready: false, busy: false },
      { enabled: true, ready: true, busy: true },
    ]) {
      let calls = 0;
      const s = new SyncSchedule(
        () => state,
        async () => {
          calls++;
          return true;
        },
      );
      await s.check(true);
      assert.equal(calls, 0);
      s.stop();
    }
  });
  await test("Vault open refreshes even after a recent successful run", async () => {
    let calls = 0;
    const s = new SyncSchedule(
      () => ({
        enabled: true,
        ready: true,
        busy: false,
        lastSyncAt: new Date(1000).toISOString(),
        lastAttemptAt: new Date(1000).toISOString(),
        retryPending: false,
      }),
      async () => {
        calls++;
        return true;
      },
      () => 2000,
    );
    await s.check(true);
    assert.equal(calls, 1);
    s.stop();
  });
  await test("Periodic refresh becomes due after six hours and respects persisted/manual checkpoint", async () => {
    let now = 0,
      calls = 0;
    const state: ScheduleState = {
      enabled: true,
      ready: true,
      busy: false,
      lastSyncAt: new Date(0).toISOString(),
    };
    const s = new SyncSchedule(
      () => state,
      async () => {
        calls++;
        state.lastSyncAt = new Date(now).toISOString();
        return true;
      },
      () => now,
    );
    now = 6 * 3600000 - 1;
    await s.check();
    assert.equal(calls, 0);
    now++;
    await s.check();
    assert.equal(calls, 1);
    now += 3600000;
    state.lastSyncAt = new Date(now).toISOString();
    await s.check();
    assert.equal(calls, 1);
    s.stop();
  });
  await test("Slow requests cannot overlap scheduler ticks", async () => {
    let done!: (value: boolean) => void,
      calls = 0;
    const pending = new Promise<boolean>((resolve) => (done = resolve));
    const s = new SyncSchedule(
      () => ({ enabled: true, ready: true, busy: false }),
      async () => {
        calls++;
        return pending;
      },
    );
    const first = s.check(true);
    await s.check(true);
    await s.check();
    assert.equal(calls, 1);
    done(true);
    await first;
    s.stop();
  });
  await test("Failures retry at most once per fifteen minutes without tight loops", async () => {
    let now = 0,
      calls = 0;
    const s = new SyncSchedule(
      () => ({ enabled: true, ready: true, busy: false }),
      async () => {
        calls++;
        throw new Error("Synthetic failure");
      },
      () => now,
    );
    await s.check();
    now = 14 * 60000;
    await s.check();
    assert.equal(calls, 1);
    now = 15 * 60000;
    await s.check();
    assert.equal(calls, 2);
    s.stop();
  });
  await test("Stopped schedules never resume work and invalid/future dates cannot stall sync forever", async () => {
    let calls = 0;
    const s = new SyncSchedule(
      () => ({
        enabled: true,
        ready: true,
        busy: false,
        lastSyncAt: "invalid",
      }),
      async () => {
        calls++;
        return true;
      },
      () => 0,
    );
    await s.check();
    assert.equal(calls, 1);
    s.stop();
    await s.check(true);
    assert.equal(calls, 1);
    const future = new SyncSchedule(
      () => ({
        enabled: true,
        ready: true,
        busy: false,
        lastSyncAt: new Date(100000).toISOString(),
      }),
      async () => {
        calls++;
        return true;
      },
      () => 0,
    );
    await future.check();
    assert.equal(calls, 2);
    future.stop();
  });
  await test("Starting arms the open-app schedule once and stopping clears its timer", async () => {
    let calls = 0;
    const s = new SyncSchedule(
      () => ({ enabled: true, ready: true, busy: false }),
      async () => {
        calls++;
        return true;
      },
    );
    s.start();
    s.start();
    await Promise.resolve();
    assert.equal(calls, 1);
    s.stop();
    await s.check(true);
    assert.equal(calls, 1);
  });
  console.log(`${count} scheduler tests passed`);
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
