import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SharedValue } from "../src/shared.ts";
import { createNetwork, type Network, openTabs, type Tab } from "./support/tabs.ts";

let network: Network;
let here: Tab;
let there: Tab;
let later: Tab;
const opened: SharedValue<string>[] = [];

function share(tab: Tab, initial = "initial"): SharedValue<string> {
  const value = tab.shared.shareValue("theme", initial, { transport: network.transport });
  opened.push(value);

  return value;
}

function persisted(tab: Tab, initial = "initial"): SharedValue<string> {
  const value = tab.shared.shareValue("theme", initial, {
    transport: network.transport,
    persist: true,
  });
  opened.push(value);

  return value;
}

beforeEach(async () => {
  network = createNetwork();
  [here, there, later] = (await openTabs(3)) as [Tab, Tab, Tab];
});

afterEach(() => {
  for (const value of opened.splice(0)) value.close();
});

describe("shareValue", () => {
  it("starts from the initial value", () => {
    expect(share(here).get()).toBe("initial");
  });

  it("asks the other tabs for the value on opening", () => {
    share(here);

    expect(network.sent).toEqual([{ from: here.core.tabId, data: { kind: "hello" } }]);
  });

  it("changes the value in the tab that sets it, and tells its listeners", () => {
    const theme = share(here);
    const listener = vi.fn<(value: string) => void>();
    theme.subscribe(listener);

    theme.set("dark");

    expect(theme.get()).toBe("dark");
    expect(listener).toHaveBeenCalledExactlyOnceWith("dark");
  });

  it("changes the value in every other tab, and tells their listeners", () => {
    const local = share(here);
    const remote = share(there);
    const listener = vi.fn<(value: string) => void>();
    remote.subscribe(listener);

    local.set("dark");

    expect(remote.get()).toBe("dark");
    expect(listener).toHaveBeenCalledExactlyOnceWith("dark");
  });

  it("follows a series of changes from either side", () => {
    const local = share(here);
    const remote = share(there);

    local.set("dark");
    remote.set("light");
    local.set("sepia");

    expect(local.get()).toBe("sepia");
    expect(remote.get()).toBe("sepia");
  });

  it("does nothing when set to the value it already has", () => {
    const theme = share(here);
    const listener = vi.fn<(value: string) => void>();
    theme.subscribe(listener);
    theme.set("dark");
    const sentBefore = network.sent.length;

    theme.set("dark");

    expect(listener).toHaveBeenCalledOnce();
    expect(network.sent).toHaveLength(sentBefore);
  });

  it("brings a tab that opens later up to date", () => {
    share(here).set("dark");

    expect(share(later, "its own initial").get()).toBe("dark");
  });

  it("says nothing to a newcomer while the value has never been set", () => {
    share(here);
    share(there);

    expect(network.sent.map((packet) => (packet as { data: { kind: string } }).data.kind)).toEqual([
      "hello",
      "hello",
    ]);
  });

  it("settles every tab on the same value when two set it at once", () => {
    const local = share(here);
    const remote = share(there);
    const winner = here.core.tabId > there.core.tabId ? "from here" : "from there";

    network.hold();
    local.set("from here");
    remote.set("from there");
    network.flush();

    expect(local.get()).toBe(winner);
    expect(remote.get()).toBe(winner);
  });

  it("gives a newcomer the settled value, whichever tab relays it", () => {
    const local = share(here);
    const remote = share(there);
    const winner = here.core.tabId > there.core.tabId ? "from here" : "from there";
    network.hold();
    local.set("from here");
    remote.set("from there");
    network.flush();

    expect(share(later).get()).toBe(winner);
  });

  it("ignores a value older than the one it has", () => {
    const theme = share(here);
    theme.set("dark");
    theme.set("sepia");
    const listener = vi.fn<(value: string) => void>();
    theme.subscribe(listener);

    network.inject({
      from: "another-tab",
      data: { kind: "value", value: "stale", version: 1, author: "zzzz" },
    });

    expect(theme.get()).toBe("sepia");
    expect(listener).not.toHaveBeenCalled();
  });

  it("ignores the value it already has when it is relayed back", () => {
    const theme = share(here);
    theme.set("dark");
    const listener = vi.fn<(value: string) => void>();
    theme.subscribe(listener);

    network.inject({
      from: "another-tab",
      data: { kind: "value", value: "dark", version: 1, author: here.core.tabId },
    });

    expect(listener).not.toHaveBeenCalled();
  });

  it("takes a newer value from a tab outside the test", () => {
    const theme = share(here);
    theme.set("dark");

    network.inject({
      from: "another-tab",
      data: { kind: "value", value: "newer", version: 2, author: "" },
    });

    expect(theme.get()).toBe("newer");
  });

  it("keeps counting from the newest version it has seen", () => {
    const theme = share(here);
    network.inject({
      from: "another-tab",
      data: { kind: "value", value: "remote", version: 7, author: "another-tab" },
    });

    theme.set("local");

    expect(network.sent.at(-1)).toEqual({
      from: here.core.tabId,
      data: { kind: "value", value: "local", version: 8, author: here.core.tabId },
    });
  });

  it("relays the value under its original author", () => {
    const local = share(here);
    share(there);
    local.set("dark");

    share(later);

    expect(network.sent.at(-1)).toEqual({
      from: expect.any(String) as string,
      data: { kind: "value", value: "dark", version: 1, author: here.core.tabId },
    });
  });

  it("stops telling a listener that unsubscribed", () => {
    const theme = share(here);
    const kept = vi.fn<(value: string) => void>();
    const dropped = vi.fn<(value: string) => void>();
    theme.subscribe(kept);
    const unsubscribe = theme.subscribe(dropped);

    unsubscribe();
    theme.set("dark");

    expect(kept).toHaveBeenCalledOnce();
    expect(dropped).not.toHaveBeenCalled();
  });

  it("stops following the other tabs once closed", () => {
    const local = share(here);
    const remote = share(there);

    remote.close();
    local.set("dark");

    expect(remote.get()).toBe("initial");
  });

  it.each([
    ["a string", "value"],
    ["null", null],
    ["an object with no kind", { value: "x", version: 9, author: "z" }],
    ["an object of another kind", { kind: "other", value: "x", version: 9, author: "z" }],
    ["a value with no version", { kind: "value", value: "x", author: "z" }],
    [
      "a value with a non-numeric version",
      { kind: "value", value: "x", version: "9", author: "z" },
    ],
    ["a value with no author", { kind: "value", value: "x", version: 9 }],
    ["a value with a non-string author", { kind: "value", value: "x", version: 9, author: 1 }],
  ])("ignores %s that is not part of the protocol", (_label, data) => {
    const theme = share(here);

    expect(() => network.inject({ from: "another-tab", data })).not.toThrow();
    expect(theme.get()).toBe("initial");
  });

  describe("with persist", () => {
    let items: Map<string, string>;

    const kept = (): unknown => JSON.parse(items.get("intertab-value:theme") ?? "null");

    beforeEach(() => {
      items = new Map();
      vi.stubGlobal("localStorage", {
        getItem: (key: string): string | null => items.get(key) ?? null,
        setItem: (key: string, value: string): void => {
          items.set(key, value);
        },
      });
    });

    it("keeps nothing until the value is set", () => {
      persisted(here);

      expect(items.size).toBe(0);
    });

    it("keeps the value, its version and its author when set", () => {
      persisted(here).set("dark");

      expect(kept()).toEqual({ kind: "value", value: "dark", version: 1, author: here.core.tabId });
    });

    it("starts from the kept value once every tab has closed", () => {
      const first = persisted(here);
      first.set("dark");
      first.close();

      expect(persisted(later, "its own initial").get()).toBe("dark");
    });

    it("carries on from the kept version, and gives the kept value to newcomers", () => {
      const first = persisted(here);
      first.set("dark");
      first.close();
      const reopened = persisted(there);

      expect(share(later).get()).toBe("dark");
      expect(network.sent.at(-1)).toEqual({
        from: there.core.tabId,
        data: { kind: "value", value: "dark", version: 1, author: here.core.tabId },
      });

      reopened.set("sepia");

      expect(kept()).toEqual({
        kind: "value",
        value: "sepia",
        version: 2,
        author: there.core.tabId,
      });
    });

    it("keeps a value set in another tab", () => {
      persisted(here);
      share(there).set("dark");

      expect(kept()).toEqual({
        kind: "value",
        value: "dark",
        version: 1,
        author: there.core.tabId,
      });
    });

    it("keeps the value every tab settled on when two set it at once", () => {
      const local = persisted(here);
      const remote = persisted(there);

      network.hold();
      local.set("from here");
      remote.set("from there");
      network.flush();

      expect((kept() as { value: string }).value).toBe(local.get());
      expect(remote.get()).toBe(local.get());
    });

    it("does not start from a kept value without the option", () => {
      const first = persisted(here);
      first.set("dark");
      first.close();

      expect(share(later).get()).toBe("initial");
    });

    it("keeps nothing without the option", () => {
      share(here).set("dark");

      expect(items.size).toBe(0);
    });

    it("keeps nothing when the option is off", () => {
      const value = here.shared.shareValue("theme", "initial", {
        transport: network.transport,
        persist: false,
      });
      opened.push(value);
      items.set(
        "intertab-value:theme",
        JSON.stringify({ kind: "value", value: "kept", version: 3, author: "z" }),
      );

      value.set("dark");

      expect(value.get()).toBe("dark");
      expect((kept() as { value: string }).value).toBe("kept");
    });

    it.each([
      ["text that is not JSON", "{not json"],
      ["JSON of another shape", JSON.stringify({ value: "x" })],
      ["a greeting rather than a value", JSON.stringify({ kind: "hello" })],
      ["a value with no version", JSON.stringify({ kind: "value", value: "x", author: "z" })],
    ])("starts from the initial value when storage holds %s", (_label, raw) => {
      items.set("intertab-value:theme", raw);

      expect(persisted(here).get()).toBe("initial");
    });

    it("shares the value as usual when storage is blocked", () => {
      const blocked = vi.fn<() => never>(() => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      });
      Object.defineProperty(globalThis, "localStorage", { get: blocked, configurable: true });
      const local = persisted(here);
      const remote = share(there);

      expect(() => local.set("dark")).not.toThrow();
      expect(remote.get()).toBe("dark");
      expect(blocked).toHaveBeenCalled();
    });
  });
});
