import { beforeEach, describe, expect, it, vi } from "vitest";

import { runExclusive } from "../src/lock.ts";
import { createLocks } from "./support/locks.ts";

interface Deferred<TValue> {
  promise: Promise<TValue>;
  resolve: (value: TValue) => void;
}

function defer<TValue>(): Deferred<TValue> {
  let resolve!: (value: TValue) => void;
  const promise = new Promise<TValue>((onResolve) => {
    resolve = onResolve;
  });

  return { promise, resolve };
}

async function heldLocks(): Promise<Array<string | undefined>> {
  const { held = [] } = await navigator.locks.query();

  return held.map((lock) => lock.name);
}

beforeEach(() => {
  vi.stubGlobal("navigator", { locks: createLocks() });
});

describe("runExclusive", () => {
  it("resolves with what the task returns", async () => {
    await expect(runExclusive("job", () => "done")).resolves.toBe("done");
  });

  it("resolves with what an asynchronous task resolves with", async () => {
    await expect(runExclusive("job", () => Promise.resolve("done"))).resolves.toBe("done");
  });

  it("rejects with what the task throws", async () => {
    const failure = new Error("task failed");

    await expect(
      runExclusive("job", () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });

  it("holds a lock named after the job while the task runs", async () => {
    const gate = defer<void>();

    const running = runExclusive("job", () => gate.promise);
    await vi.waitFor(async () => expect(await heldLocks()).toEqual(["intertab-lock:job"]));
    gate.resolve();
    await running;

    expect(await heldLocks()).toEqual([]);
  });

  it("makes a second task wait for the first to finish", async () => {
    const gate = defer<void>();
    const first = vi.fn<() => Promise<void>>(() => gate.promise);
    const second = vi.fn<() => string>(() => "second");

    const running = runExclusive("job", first);
    const waiting = runExclusive("job", second);
    await vi.waitFor(() => expect(first).toHaveBeenCalledOnce());
    await heldLocks();

    expect(second).not.toHaveBeenCalled();

    gate.resolve();

    await expect(waiting).resolves.toBe("second");
    await running;
  });

  it("lets a waiting task run after the one before it failed", async () => {
    const failing = runExclusive("job", () => Promise.reject(new Error("first failed")));
    const next = runExclusive("job", () => "second");

    await expect(failing).rejects.toThrow("first failed");
    await expect(next).resolves.toBe("second");
  });

  it("does not make differently named jobs wait for each other", async () => {
    const gate = defer<void>();

    const blocked = runExclusive("one", () => gate.promise);

    await expect(runExclusive("two", () => "free")).resolves.toBe("free");
    gate.resolve();
    await blocked;
  });

  describe.each([
    ["without the Web Locks API", {}],
    ["without a navigator", undefined],
  ])("%s", (_label, navigator) => {
    it("simply runs the task", async () => {
      vi.stubGlobal("navigator", navigator);

      await expect(runExclusive("job", () => "done")).resolves.toBe("done");
    });

    it("still reports a failing task by rejecting", async () => {
      vi.stubGlobal("navigator", navigator);
      const failure = new Error("task failed");

      const outcome = runExclusive("job", () => {
        throw failure;
      });

      await expect(outcome).rejects.toBe(failure);
    });
  });
});
