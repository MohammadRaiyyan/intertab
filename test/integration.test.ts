import { afterEach, describe, expect, it, vi } from "vitest";

import type { Channel } from "../src/index.ts";

type Library = typeof import("../src/index.ts");

const opened: Channel<string>[] = [];

/** Each fresh copy of the library is its own tab: it gets its own `tabId`. */
async function openTab(): Promise<Library> {
  vi.resetModules();

  return import("../src/index.ts");
}

function open(tab: Library, name: string): Channel<string> {
  const channel = tab.openChannel<string>(name);
  opened.push(channel);

  return channel;
}

afterEach(() => {
  for (const channel of opened.splice(0)) channel.close();
});

describe("two tabs over a real BroadcastChannel", () => {
  it("gives each tab its own id", async () => {
    const here = await openTab();
    const there = await openTab();

    expect(here.tabId).not.toBe(there.tabId);
  });

  it("delivers across tabs but never within the posting tab", async () => {
    const here = await openTab();
    const there = await openTab();
    const name = `intertab-test-${here.tabId}`;

    const poster = open(here, name);
    const sibling = open(here, name);
    const remote = open(there, name);

    const heardBySibling: Array<[string, string]> = [];
    const replied = new Promise<void>((resolve) => {
      sibling.subscribe((message, meta) => {
        heardBySibling.push([message, meta.from]);
        resolve();
      });
    });

    const heardByRemote: Array<[string, string]> = [];
    remote.subscribe((message, meta) => {
      heardByRemote.push([message, meta.from]);
      remote.post("pong");
    });

    poster.post("ping");
    await replied;

    // The sibling shares the poster's tab. Had "ping" been delivered to it, it
    // would have arrived ahead of the reply that "ping" itself triggered.
    expect(heardByRemote).toEqual([["ping", here.tabId]]);
    expect(heardBySibling).toEqual([["pong", there.tabId]]);
  });
});
