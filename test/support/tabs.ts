import { vi } from "vitest";

import type { Transport } from "../../src/transport.ts";

export interface Tab {
  core: typeof import("../../src/index.ts");
  request: typeof import("../../src/request.ts");
  shared: typeof import("../../src/shared.ts");
}

/** Each fresh copy of the library is its own tab: it gets its own `tabId`. */
export async function openTabs(count: number): Promise<Tab[]> {
  const tabs: Tab[] = [];

  for (let index = 0; index < count; index += 1) {
    vi.resetModules();
    // oxlint-disable-next-line no-await-in-loop -- each copy must load after its own module reset
    const [core, request, shared] = await Promise.all([
      import("../../src/index.ts"),
      import("../../src/request.ts"),
      import("../../src/shared.ts"),
    ]);
    tabs.push({ core, request, shared });
  }

  return tabs;
}

export interface Network {
  /** Delivers each packet to every connection except the one that sent it. */
  transport: Transport;
  /** Every packet sent so far, in order. */
  sent: unknown[];
  /** Delivers a packet to every connection, as a peer outside the test would. */
  inject: (packet: unknown) => void;
  /** Stops delivering, as when packets are still in flight. */
  hold: () => void;
  /** Delivers everything held back, in the order it was sent. */
  flush: () => void;
}

export function createNetwork(): Network {
  const receivers = new Set<(packet: unknown) => void>();
  const sent: unknown[] = [];
  let held: Array<() => void> | undefined;

  const deliver = (packet: unknown, sender?: (packet: unknown) => void): void => {
    for (const receive of Array.from(receivers)) {
      if (receive !== sender) receive(structuredClone(packet));
    }
  };

  return {
    transport: (_name, receive) => {
      receivers.add(receive);

      return {
        send: (packet) => {
          sent.push(packet);
          const go = (): void => deliver(packet, receive);

          if (held === undefined) go();
          else held.push(go);
        },
        close: () => {
          receivers.delete(receive);
        },
      };
    },
    sent,
    inject: (packet) => deliver(packet),
    hold: () => {
      held = [];
    },
    flush: () => {
      const waiting = held ?? [];
      held = undefined;
      for (const go of waiting) go();
    },
  };
}
