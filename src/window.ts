import type { Transport } from "./transport.ts";

interface Frame {
  intertab: string;
  packet: unknown;
}

/**
 * Carries a channel between this window and one other — an iframe and its
 * parent, or a window and the popup it opened — including across origins,
 * where the built-in transports cannot reach.
 *
 * `targetOrigin` must be the exact origin of `target`. Messages are sent only
 * to that origin, and accepted only from that window at that origin.
 */
export function windowTransport(target: Window, targetOrigin: string): Transport {
  return (name, receive) => {
    const onMessage = (event: MessageEvent<unknown>): void => {
      if (event.source !== target || event.origin !== targetOrigin) return;
      if (!isFrame(event.data) || event.data.intertab !== name) return;

      receive(event.data.packet);
    };

    globalThis.addEventListener("message", onMessage);

    return {
      send: (packet) => {
        const frame: Frame = { intertab: name, packet };
        target.postMessage(frame, targetOrigin);
      },
      close: () => globalThis.removeEventListener("message", onMessage),
    };
  };
}

function isFrame(value: unknown): value is Frame {
  return typeof value === "object" && value !== null && "intertab" in value && "packet" in value;
}
