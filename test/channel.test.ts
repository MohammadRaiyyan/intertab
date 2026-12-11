import { describe, expect, it, vi } from "vitest";

import { type Listener, openChannel, tabId } from "../src/index.ts";
import type { Transport } from "../src/transport.ts";

/** A transport whose far end is the test: it records sends and injects packets. */
function createWire() {
  const receivers = new Set<(packet: unknown) => void>();
  const sent: unknown[] = [];
  const opened: string[] = [];
  const close = vi.fn<() => void>();

  const transport: Transport = (name, receive) => {
    opened.push(name);
    receivers.add(receive);

    return { send: (packet) => sent.push(packet), close };
  };

  const deliver = (packet: unknown): void => {
    for (const receive of receivers) receive(packet);
  };

  return { transport, sent, opened, close, deliver };
}

describe("openChannel", () => {
  it("opens the transport under the channel name", () => {
    const wire = createWire();

    openChannel("session", { transport: wire.transport });

    expect(wire.opened).toEqual(["session"]);
  });

  it("posts the message stamped with this tab's id", () => {
    const wire = createWire();
    const channel = openChannel<{ kind: string }>("session", { transport: wire.transport });

    channel.post({ kind: "signed-out" });

    expect(wire.sent).toEqual([{ from: tabId, data: { kind: "signed-out" } }]);
  });

  it("delivers another tab's message with its sender", () => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const listener = vi.fn<Listener<string | undefined>>();
    channel.subscribe(listener);

    wire.deliver({ from: "another-tab", data: "hello" });

    expect(listener).toHaveBeenCalledExactlyOnceWith("hello", { from: "another-tab" });
  });

  it("delivers a message that carries no data", () => {
    const wire = createWire();
    const channel = openChannel<undefined>("session", { transport: wire.transport });
    const listener = vi.fn<Listener<string | undefined>>();
    channel.subscribe(listener);

    wire.deliver({ from: "another-tab" });

    expect(listener).toHaveBeenCalledExactlyOnceWith(undefined, { from: "another-tab" });
  });

  it("ignores messages posted from this tab", () => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const listener = vi.fn<Listener<string | undefined>>();
    channel.subscribe(listener);

    wire.deliver({ from: tabId, data: "hello" });

    expect(listener).not.toHaveBeenCalled();
  });

  it.each([
    ["a string", "hello"],
    ["null", null],
    ["an object without a sender", { data: "hello" }],
    ["an object with a non-string sender", { from: 7, data: "hello" }],
  ])("ignores %s that is not a packet", (_label, foreign) => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const listener = vi.fn<Listener<string | undefined>>();
    channel.subscribe(listener);

    wire.deliver(foreign);

    expect(listener).not.toHaveBeenCalled();
  });

  it("delivers to every listener", () => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const first = vi.fn<Listener<string | undefined>>();
    const second = vi.fn<Listener<string | undefined>>();
    channel.subscribe(first);
    channel.subscribe(second);

    wire.deliver({ from: "another-tab", data: "hello" });

    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });

  it("stops delivering to a listener once it unsubscribes", () => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const kept = vi.fn<Listener<string | undefined>>();
    const dropped = vi.fn<Listener<string | undefined>>();
    channel.subscribe(kept);
    const unsubscribe = channel.subscribe(dropped);

    unsubscribe();
    wire.deliver({ from: "another-tab", data: "hello" });

    expect(kept).toHaveBeenCalledOnce();
    expect(dropped).not.toHaveBeenCalled();
  });

  it("finishes the current delivery when a listener unsubscribes another mid-way", () => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const second = vi.fn<Listener<string | undefined>>();
    let unsubscribeSecond: (() => void) | undefined;
    channel.subscribe(() => unsubscribeSecond?.());
    unsubscribeSecond = channel.subscribe(second);

    wire.deliver({ from: "another-tab", data: "first" });
    wire.deliver({ from: "another-tab", data: "second" });

    expect(second).toHaveBeenCalledExactlyOnceWith("first", { from: "another-tab" });
  });

  it("still reaches the remaining listeners when one throws, then rethrows", () => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const failure = new Error("listener failed");
    const healthy = vi.fn<Listener<string | undefined>>();
    channel.subscribe(() => {
      throw failure;
    });
    channel.subscribe(healthy);

    expect(() => wire.deliver({ from: "another-tab", data: "hello" })).toThrow(failure);
    expect(healthy).toHaveBeenCalledOnce();
  });

  it("reports every failure when several listeners throw", () => {
    const wire = createWire();
    const channel = openChannel<string>("session", { transport: wire.transport });
    const first = new Error("first failed");
    const second = new Error("second failed");
    channel.subscribe(() => {
      throw first;
    });
    channel.subscribe(() => {
      throw second;
    });

    let thrown: unknown;
    try {
      wire.deliver({ from: "another-tab", data: "hello" });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).message).toBe("Several channel listeners threw.");
    expect((thrown as AggregateError).errors).toEqual([first, second]);
  });

  describe("once closed", () => {
    it("closes the transport exactly once", () => {
      const wire = createWire();
      const channel = openChannel<string>("session", { transport: wire.transport });

      channel.close();
      channel.close();

      expect(wire.close).toHaveBeenCalledOnce();
    });

    it("posts nothing", () => {
      const wire = createWire();
      const channel = openChannel<string>("session", { transport: wire.transport });

      channel.close();
      channel.post("hello");

      expect(wire.sent).toEqual([]);
    });

    it("delivers nothing, even if the transport keeps receiving", () => {
      const wire = createWire();
      const channel = openChannel<string>("session", { transport: wire.transport });
      const before = vi.fn<Listener<string | undefined>>();
      const after = vi.fn<Listener<string | undefined>>();
      channel.subscribe(before);

      channel.close();
      channel.subscribe(after);
      wire.deliver({ from: "another-tab", data: "hello" });

      expect(before).not.toHaveBeenCalled();
      expect(after).not.toHaveBeenCalled();
    });
  });
});
