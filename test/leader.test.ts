import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { electLeader } from "../src/leader.ts";
import { createLocks } from "./support/locks.ts";

const resignations: Array<() => void> = [];
let elections = 0;

function uniqueName(): string {
  elections += 1;

  return `leader-test-${elections}`;
}

function elect(name: string, onElected: () => void | (() => void)): () => void {
  const resign = electLeader(name, onElected);
  resignations.push(resign);

  return resign;
}

async function heldLocks(): Promise<Array<string | undefined>> {
  const { held = [] } = await navigator.locks.query();

  return held.map((lock) => lock.name);
}

beforeEach(() => {
  vi.stubGlobal("navigator", { locks: createLocks() });
});

afterEach(() => {
  for (const resign of resignations.splice(0)) resign();
});

describe("electLeader", () => {
  it("elects the only candidate", async () => {
    const onElected = vi.fn<() => void>();

    elect(uniqueName(), onElected);

    await vi.waitFor(() => expect(onElected).toHaveBeenCalledOnce());
  });

  it("holds a lock named after the election while leading", async () => {
    const name = uniqueName();
    const onElected = vi.fn<() => void>();

    const resign = elect(name, onElected);
    await vi.waitFor(() => expect(onElected).toHaveBeenCalledOnce());

    expect(await heldLocks()).toContain(`intertab:${name}`);

    resign();

    await vi.waitFor(async () => expect(await heldLocks()).not.toContain(`intertab:${name}`));
  });

  it("keeps a second candidate waiting until the leader resigns", async () => {
    const name = uniqueName();
    const first = vi.fn<() => void>();
    const second = vi.fn<() => void>();

    const resignFirst = elect(name, first);
    await vi.waitFor(() => expect(first).toHaveBeenCalledOnce());
    elect(name, second);
    await heldLocks();

    expect(second).not.toHaveBeenCalled();

    resignFirst();

    await vi.waitFor(() => expect(second).toHaveBeenCalledOnce());
  });

  it("runs separate elections for separate names", async () => {
    const first = vi.fn<() => void>();
    const second = vi.fn<() => void>();

    elect(uniqueName(), first);
    elect(uniqueName(), second);

    await vi.waitFor(() => {
      expect(first).toHaveBeenCalledOnce();
      expect(second).toHaveBeenCalledOnce();
    });
  });

  it("runs the leader's cleanup once when it resigns", async () => {
    const cleanup = vi.fn<() => void>();
    const onElected = vi.fn<() => () => void>(() => cleanup);

    const resign = elect(uniqueName(), onElected);
    await vi.waitFor(() => expect(onElected).toHaveBeenCalledOnce());

    expect(cleanup).not.toHaveBeenCalled();

    resign();
    resign();

    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("never elects a candidate that resigned while waiting", async () => {
    const name = uniqueName();
    const leader = vi.fn<() => void>();
    const quitter = vi.fn<() => void>();
    const successor = vi.fn<() => void>();

    const resignLeader = elect(name, leader);
    await vi.waitFor(() => expect(leader).toHaveBeenCalledOnce());
    const resignQuitter = elect(name, quitter);
    elect(name, successor);

    resignQuitter();
    resignLeader();

    await vi.waitFor(() => expect(successor).toHaveBeenCalledOnce());
    expect(quitter).not.toHaveBeenCalled();
  });

  describe.each([
    ["without the Web Locks API", {}],
    ["without a navigator", undefined],
  ])("%s", (_label, navigator) => {
    it("leads at once", () => {
      vi.stubGlobal("navigator", navigator);
      const onElected = vi.fn<() => void>();

      elect("anything", onElected);

      expect(onElected).toHaveBeenCalledOnce();
    });

    it("still runs the cleanup on resigning", () => {
      vi.stubGlobal("navigator", navigator);
      const cleanup = vi.fn<() => void>();

      const resign = elect("anything", () => cleanup);
      resign();

      expect(cleanup).toHaveBeenCalledOnce();
    });
  });
});
