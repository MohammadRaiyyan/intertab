import { afterEach, describe, expect, it, vi } from "vitest";

import {
  autoTransport,
  broadcastChannelTransport,
  silentTransport,
  storageTransport,
} from "../src/transport.ts";

class FakeBroadcastChannel extends EventTarget {
  static instances: FakeBroadcastChannel[] = [];

  readonly name: string;
  readonly posted: unknown[] = [];
  closed = false;

  constructor(name: string) {
    super();
    this.name = name;
    FakeBroadcastChannel.instances.push(this);
  }

  postMessage(packet: unknown): void {
    this.posted.push(packet);
  }

  close(): void {
    this.closed = true;
  }

  receive(data: unknown): void {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
}

class UnrefableBroadcastChannel extends FakeBroadcastChannel {
  unrefed = false;

  unref(): void {
    this.unrefed = true;
  }
}

function onlyChannel(): FakeBroadcastChannel {
  const [channel, ...rest] = FakeBroadcastChannel.instances;
  if (channel === undefined || rest.length > 0) throw new Error("Expected exactly one channel.");

  return channel;
}

/** Stands in for a window: a `localStorage` and the `storage` events it fires. */
function stubWindow() {
  const items = new Map<string, string>();
  const writes: string[] = [];
  const events = new EventTarget();

  const reads: string[] = [];

  const storage = {
    getItem: (key: string): string | null => {
      reads.push(key);

      return items.get(key) ?? null;
    },
    setItem: (key: string, value: string): void => {
      items.set(key, value);
      writes.push(value);
    },
    removeItem: (key: string): void => {
      items.delete(key);
    },
  };

  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  vi.stubGlobal("removeEventListener", events.removeEventListener.bind(events));

  const fire = (init: { key: string | null; newValue: string | null; storageArea?: unknown }) => {
    events.dispatchEvent(Object.assign(new Event("storage"), { storageArea: storage, ...init }));
  };

  return { items, writes, reads, fire };
}

afterEach(() => {
  FakeBroadcastChannel.instances = [];
});

describe("broadcastChannelTransport", () => {
  it("opens a channel under the given name", () => {
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    broadcastChannelTransport("session", () => {});

    expect(onlyChannel().name).toBe("session");
  });

  it("sends packets through the channel", () => {
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    const connection = broadcastChannelTransport("session", () => {});

    connection.send({ from: "a", data: 1 });

    expect(onlyChannel().posted).toEqual([{ from: "a", data: 1 }]);
  });

  it("receives the data of incoming messages", () => {
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    const receive = vi.fn<(packet: unknown) => void>();
    broadcastChannelTransport("session", receive);

    onlyChannel().receive({ from: "b", data: 2 });

    expect(receive).toHaveBeenCalledExactlyOnceWith({ from: "b", data: 2 });
  });

  it("closes the channel", () => {
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    const connection = broadcastChannelTransport("session", () => {});

    connection.close();

    expect(onlyChannel().closed).toBe(true);
  });

  it("does not keep a server process alive where the runtime allows it", () => {
    vi.stubGlobal("BroadcastChannel", UnrefableBroadcastChannel);

    broadcastChannelTransport("session", () => {});

    expect((onlyChannel() as UnrefableBroadcastChannel).unrefed).toBe(true);
  });
});

describe("storageTransport", () => {
  it("writes the packet as JSON under a namespaced key, then clears it", () => {
    const window = stubWindow();
    const connection = storageTransport("session", () => {});

    connection.send({ from: "a", data: 1 });

    expect(window.writes).toEqual(['{"from":"a","data":1}']);
    expect(window.items.size).toBe(0);
  });

  it("reads its key once on opening, without which WebKit never delivers the events", () => {
    const window = stubWindow();

    storageTransport("session", () => {});

    expect(window.reads).toEqual(["intertab:session"]);
  });

  it("receives packets written by another tab", () => {
    const window = stubWindow();
    const receive = vi.fn<(packet: unknown) => void>();
    storageTransport("session", receive);

    window.fire({ key: "intertab:session", newValue: '{"from":"b","data":2}' });

    expect(receive).toHaveBeenCalledExactlyOnceWith({ from: "b", data: 2 });
  });

  it.each([
    ["another channel's key", { key: "intertab:other", newValue: "{}" }],
    ["an unrelated key", { key: "theme", newValue: "{}" }],
    ["the key being cleared", { key: "intertab:session", newValue: null }],
    ["storage being emptied", { key: null, newValue: null }],
    ["another storage area", { key: "intertab:session", newValue: "{}", storageArea: {} }],
    ["a value that is not JSON", { key: "intertab:session", newValue: "{not json" }],
  ])("ignores %s", (_label, init) => {
    const window = stubWindow();
    const receive = vi.fn<(packet: unknown) => void>();
    storageTransport("session", receive);

    window.fire(init);

    expect(receive).not.toHaveBeenCalled();
  });

  it("stops receiving once closed", () => {
    const window = stubWindow();
    const receive = vi.fn<(packet: unknown) => void>();
    const connection = storageTransport("session", receive);

    connection.close();
    window.fire({ key: "intertab:session", newValue: "{}" });

    expect(receive).not.toHaveBeenCalled();
  });
});

describe("silentTransport", () => {
  it("accepts sends and closes without effect", () => {
    const receive = vi.fn<(packet: unknown) => void>();
    const connection = silentTransport("session", receive);

    connection.send({ from: "a", data: 1 });
    connection.close();

    expect(receive).not.toHaveBeenCalled();
  });
});

describe("autoTransport", () => {
  it("prefers BroadcastChannel", () => {
    const window = stubWindow();
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    autoTransport("session", () => {}).send("packet");

    expect(onlyChannel().posted).toEqual(["packet"]);
    expect(window.writes).toEqual([]);
  });

  it("falls back to storage events without BroadcastChannel", () => {
    const window = stubWindow();
    vi.stubGlobal("BroadcastChannel", undefined);

    autoTransport("session", () => {}).send("packet");

    expect(window.writes).toEqual(['"packet"']);
  });

  it("goes silent without BroadcastChannel or events", () => {
    const window = stubWindow();
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("addEventListener", undefined);

    autoTransport("session", () => {}).send("packet");

    expect(window.writes).toEqual([]);
  });

  it("goes silent without BroadcastChannel or storage", () => {
    stubWindow();
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("localStorage", undefined);

    expect(() => autoTransport("session", () => {}).send("packet")).not.toThrow();
  });

  it("goes silent when the browser blocks storage access", () => {
    stubWindow();
    vi.stubGlobal("BroadcastChannel", undefined);
    const blocked = vi.fn<() => never>(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    Object.defineProperty(globalThis, "localStorage", { get: blocked, configurable: true });

    expect(() => autoTransport("session", () => {}).send("packet")).not.toThrow();
    expect(blocked).toHaveBeenCalled();
  });
});
