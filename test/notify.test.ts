import { describe, expect, it, vi } from "vitest";

import { notify } from "../src/notify.ts";

function failWith(error: Error): () => void {
  return () => {
    throw error;
  };
}

describe("notify", () => {
  it("passes every value to every listener", () => {
    const first = vi.fn<(a: number, b: string) => void>();
    const second = vi.fn<(a: number, b: string) => void>();

    notify([first, second], 1, "one");

    expect(first).toHaveBeenCalledExactlyOnceWith(1, "one");
    expect(second).toHaveBeenCalledExactlyOnceWith(1, "one");
  });

  it("does nothing without listeners", () => {
    expect(() => notify([], 1)).not.toThrow();
  });

  it("finishes with the listeners it started with", () => {
    const listeners = new Set<() => void>();
    const late = vi.fn<() => void>();
    const removed = vi.fn<() => void>();
    listeners.add(() => {
      listeners.delete(removed);
      listeners.add(late);
    });
    listeners.add(removed);

    notify(listeners);

    expect(removed).toHaveBeenCalledOnce();
    expect(late).not.toHaveBeenCalled();
  });

  it("still reaches the remaining listeners when one throws, then rethrows", () => {
    const failure = new Error("listener failed");
    const healthy = vi.fn<() => void>();
    const failing = (): void => {
      throw failure;
    };

    expect(() => notify([failing, healthy])).toThrow(failure);
    expect(healthy).toHaveBeenCalledOnce();
  });

  it("reports every failure when several listeners throw", () => {
    const first = new Error("first failed");
    const second = new Error("second failed");
    let thrown: unknown;
    try {
      notify([failWith(first), failWith(second)]);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).message).toBe("Several listeners threw.");
    expect((thrown as AggregateError).errors).toEqual([first, second]);
  });
});
