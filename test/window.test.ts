import { describe, expect, it, vi } from "vitest";

import { windowTransport } from "../src/window.ts";

const ORIGIN = "https://widget.example";

function stubWindows() {
  const events = new EventTarget();
  const postMessage = vi.fn<(message: unknown, targetOrigin: string) => void>();
  const target = { postMessage } as unknown as Window;

  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  vi.stubGlobal("removeEventListener", events.removeEventListener.bind(events));

  const arrive = (init: { data: unknown; source?: unknown; origin?: string }): void => {
    events.dispatchEvent(
      Object.assign(new Event("message"), { source: target, origin: ORIGIN, ...init }),
    );
  };

  return { target, postMessage, arrive };
}

describe("windowTransport", () => {
  it("posts the packet to the target window, addressed to its origin only", () => {
    const { target, postMessage } = stubWindows();
    const connection = windowTransport(target, ORIGIN)("chat", () => {});

    connection.send({ from: "a", data: 1 });

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { intertab: "chat", packet: { from: "a", data: 1 } },
      ORIGIN,
    );
  });

  it("receives packets the target window sends on the same channel", () => {
    const { target, arrive } = stubWindows();
    const receive = vi.fn<(packet: unknown) => void>();
    windowTransport(target, ORIGIN)("chat", receive);

    arrive({ data: { intertab: "chat", packet: { from: "b", data: 2 } } });

    expect(receive).toHaveBeenCalledExactlyOnceWith({ from: "b", data: 2 });
  });

  it("receives a packet that is undefined", () => {
    const { target, arrive } = stubWindows();
    const receive = vi.fn<(packet: unknown) => void>();
    windowTransport(target, ORIGIN)("chat", receive);

    arrive({ data: { intertab: "chat", packet: undefined } });

    expect(receive).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it.each([
    ["another window", { data: { intertab: "chat", packet: 1 }, source: {} }],
    ["another origin", { data: { intertab: "chat", packet: 1 }, origin: "https://evil.example" }],
    ["another channel", { data: { intertab: "other", packet: 1 } }],
    ["a frame without a packet", { data: { intertab: "chat" } }],
    ["a frame without a channel", { data: { packet: 1 } }],
    ["a string", { data: "chat" }],
    ["null", { data: null }],
  ])("ignores a message from %s", (_label, init) => {
    const { target, arrive } = stubWindows();
    const receive = vi.fn<(packet: unknown) => void>();
    windowTransport(target, ORIGIN)("chat", receive);

    arrive(init);

    expect(receive).not.toHaveBeenCalled();
  });

  it("stops receiving once closed", () => {
    const { target, arrive } = stubWindows();
    const receive = vi.fn<(packet: unknown) => void>();
    const connection = windowTransport(target, ORIGIN)("chat", receive);

    connection.close();
    arrive({ data: { intertab: "chat", packet: 1 } });

    expect(receive).not.toHaveBeenCalled();
  });
});
