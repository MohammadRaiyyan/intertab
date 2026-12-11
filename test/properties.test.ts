import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { openChannel, tabId } from "../src/index.ts";
import { storageTransport, type Transport } from "../src/transport.ts";

type Library = typeof import("../src/index.ts");

interface Heard {
  message: unknown;
  from: string;
}

/** Each fresh copy of the library is its own tab: it gets its own `tabId`. */
async function loadTabs(count: number): Promise<Library[]> {
  const tabs: Library[] = [];

  for (let index = 0; index < count; index += 1) {
    vi.resetModules();
    // oxlint-disable-next-line no-await-in-loop -- each copy must load after its own module reset
    tabs.push(await import("../src/index.ts"));
  }

  return tabs;
}

/** Delivers each packet to every connection except the one that sent it. */
function createNetwork(): Transport {
  const receivers = new Set<(packet: unknown) => void>();

  return (_name, receive) => {
    receivers.add(receive);

    return {
      send: (packet) => {
        for (const other of receivers) if (other !== receive) other(structuredClone(packet));
      },
      close: () => receivers.delete(receive),
    };
  };
}

describe("properties", () => {
  it("every tab hears exactly what the others posted, in order", async () => {
    const tabs = await loadTabs(3);
    const posts = fc.array(
      fc.record({ sender: fc.nat({ max: tabs.length - 1 }), message: fc.jsonValue() }),
    );

    fc.assert(
      fc.property(posts, (sequence) => {
        const transport = createNetwork();
        const heard: Heard[][] = tabs.map(() => []);
        const channels = tabs.map((tab, index) => {
          const channel = tab.openChannel<unknown>("room", { transport });
          channel.subscribe((message, meta) => heard[index]?.push({ message, from: meta.from }));

          return channel;
        });

        for (const { sender, message } of sequence) channels[sender]?.post(message);

        tabs.forEach((_tab, index) => {
          const fromOthers = sequence
            .filter(({ sender }) => sender !== index)
            .map(({ sender, message }) => ({ message, from: tabs[sender]?.tabId }));

          expect(heard[index]).toStrictEqual(fromOthers);
        });

        for (const channel of channels) channel.close();
      }),
    );
  });

  it("never throws on, nor misattributes, whatever arrives on the wire", () => {
    fc.assert(
      fc.property(fc.anything(), (arrival) => {
        const senders: unknown[] = [];
        const channel = openChannel<unknown>("room", {
          transport: (_name, receive) => ({ send: () => receive(arrival), close: () => {} }),
        });
        channel.subscribe((_message, meta) => senders.push(meta.from));

        // The transport above loops straight back, standing in for a hostile peer.
        expect(() => channel.post("trigger")).not.toThrow();

        for (const sender of senders) {
          expect(sender).toBeTypeOf("string");
          expect(sender).not.toBe(tabId);
        }
      }),
    );
  });

  it("carries any JSON value through storage unchanged", () => {
    fc.assert(
      fc.property(fc.string(), fc.jsonValue(), (name, packet) => {
        const events = new EventTarget();
        const items = new Map<string, string>();
        const storage = {
          getItem: (key: string): string | null => items.get(key) ?? null,
          setItem: (key: string, value: string): void => {
            items.set(key, value);
            // The browser tells the other tabs about the write.
            events.dispatchEvent(
              Object.assign(new Event("storage"), { key, newValue: value, storageArea: storage }),
            );
          },
          removeItem: (key: string): void => {
            items.delete(key);
            events.dispatchEvent(
              Object.assign(new Event("storage"), { key, newValue: null, storageArea: storage }),
            );
          },
        };
        vi.stubGlobal("localStorage", storage);
        vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
        vi.stubGlobal("removeEventListener", events.removeEventListener.bind(events));

        const received: unknown[] = [];
        const receiving = storageTransport(name, (arrived) => received.push(arrived));
        const sending = storageTransport(`${name}-other`, () => {});
        const sameName = storageTransport(name, () => {});

        sending.send(packet);
        expect(received).toStrictEqual([]);

        sameName.send(packet);
        expect(received).toStrictEqual([JSON.parse(JSON.stringify(packet))]);
        expect(items.size).toBe(0);

        receiving.close();
        sending.close();
        sameName.close();
      }),
    );
  });
});
