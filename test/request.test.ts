import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MessageMeta } from "../src/index.ts";
import { createNetwork, type Network, openTabs, type Tab } from "./support/tabs.ts";

type Respond = (request: string, meta: MessageMeta) => string | undefined;

let network: Network;
let asker: Tab;
let helper: Tab;
let bystander: Tab;
const stops: Array<() => void> = [];

function answerFrom(tab: Tab, respond: Parameters<typeof tab.request.answer<string, string>>[1]) {
  const stop = tab.request.answer<string, string>("token", respond, {
    transport: network.transport,
  });
  stops.push(stop);

  return stop;
}

function askFrom(tab: Tab, request: string, timeout?: number): Promise<string | undefined> {
  return tab.request.ask<string, string>("token", request, {
    transport: network.transport,
    ...(timeout === undefined ? {} : { timeout }),
  });
}

beforeEach(async () => {
  vi.useFakeTimers();
  network = createNetwork();
  [asker, helper, bystander] = (await openTabs(3)) as [Tab, Tab, Tab];
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
});

describe("ask and answer", () => {
  it("resolves with another tab's answer", async () => {
    answerFrom(helper, (request) => `answer to ${request}`);

    await expect(askFrom(asker, "question")).resolves.toBe("answer to question");
  });

  it("tells the responder who is asking", async () => {
    const respond = vi.fn<Respond>(() => "answer");
    answerFrom(helper, respond);

    await askFrom(asker, "question");

    expect(respond).toHaveBeenCalledExactlyOnceWith("question", { from: asker.core.tabId });
  });

  it("waits for a responder that answers asynchronously", async () => {
    answerFrom(helper, async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 200));

      return `late answer to ${request}`;
    });

    const pending = askFrom(asker, "question");
    await vi.advanceTimersByTimeAsync(200);

    await expect(pending).resolves.toBe("late answer to question");
  });

  it("resolves with undefined when no tab answers within a second", async () => {
    const settled = vi.fn<(response: string | undefined) => void>();
    void askFrom(asker, "question").then(settled);

    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("waits only as long as the given timeout", async () => {
    const settled = vi.fn<(response: string | undefined) => void>();
    void askFrom(asker, "question", 50).then(settled);

    await vi.advanceTimersByTimeAsync(49);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("leaves the question to another tab when a responder returns undefined", async () => {
    answerFrom(helper, () => undefined);
    answerFrom(bystander, () => "from the bystander");

    await expect(askFrom(asker, "question")).resolves.toBe("from the bystander");
    expect(network.sent.filter((packet) => isReply(packet))).toHaveLength(1);
  });

  it("takes the first answer and ignores the rest", async () => {
    answerFrom(helper, () => "first");
    answerFrom(bystander, () => "second");

    await expect(askFrom(asker, "question")).resolves.toBe("first");
  });

  it("puts a question to each responder once, and never an answer", async () => {
    const first = vi.fn<Respond>(() => "first");
    const second = vi.fn<Respond>(() => "second");
    answerFrom(helper, first);
    answerFrom(bystander, second);

    await askFrom(asker, "question");
    await vi.advanceTimersByTimeAsync(0);

    expect(first).toHaveBeenCalledExactlyOnceWith("question", { from: asker.core.tabId });
    expect(second).toHaveBeenCalledExactlyOnceWith("question", { from: asker.core.tabId });
  });

  it("does not mistake a question carrying its id for the answer", async () => {
    const pending = askFrom(asker, "question", 10);
    const [question] = network.sent as [{ data: { id: string } }];

    network.inject({
      from: "another-tab",
      data: { kind: "ask", id: question.data.id, body: "no" },
    });
    await vi.advanceTimersByTimeAsync(10);

    await expect(pending).resolves.toBeUndefined();
  });

  it("closes its connection once answered", async () => {
    const close = vi.fn<() => void>();
    answerFrom(helper, () => "answer");

    await asker.request.ask<string, string>("token", "question", {
      transport: (name, receive) => {
        const connection = network.transport(name, receive);

        return {
          send: connection.send,
          close: () => {
            close();
            connection.close();
          },
        };
      },
    });

    expect(close).toHaveBeenCalledOnce();
  });

  it("gives each of several questions its own answer", async () => {
    answerFrom(helper, async (request) => {
      await new Promise((resolve) => setTimeout(resolve, request === "slow" ? 300 : 100));

      return `answer to ${request}`;
    });

    const slow = askFrom(asker, "slow");
    const fast = askFrom(asker, "fast");
    await vi.advanceTimersByTimeAsync(300);

    await expect(slow).resolves.toBe("answer to slow");
    await expect(fast).resolves.toBe("answer to fast");
  });

  it("does not put a tab's question to its own responder", async () => {
    const respond = vi.fn<Respond>(() => "talking to myself");
    answerFrom(asker, respond);

    const pending = askFrom(asker, "question", 10);
    await vi.advanceTimersByTimeAsync(10);

    await expect(pending).resolves.toBeUndefined();
    expect(respond).not.toHaveBeenCalled();
  });

  it("stops answering once told to", async () => {
    const stop = answerFrom(helper, () => "answer");

    stop();
    const pending = askFrom(asker, "question", 10);
    await vi.advanceTimersByTimeAsync(10);

    await expect(pending).resolves.toBeUndefined();
  });

  it("lets go of its timer and its channel once answered", async () => {
    answerFrom(helper, () => "answer");

    await askFrom(asker, "question");
    const sentBefore = network.sent.length;
    network.inject({ from: "late-tab", data: { kind: "ask", id: "late", body: "again" } });
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
    // Only the helper is still listening: one more reply, none from the asker.
    expect(network.sent).toHaveLength(sentBefore + 1);
  });

  it.each([
    ["a string", "ask"],
    ["null", null],
    ["an object of another kind", { kind: "other", id: "1", body: "x" }],
    ["an object with no kind", { id: "1", body: "x" }],
    ["a question with no id", { kind: "ask", body: "x" }],
    ["a question with a non-string id", { kind: "ask", id: 1, body: "x" }],
  ])("ignores %s that is not part of an exchange", async (_label, data) => {
    const respond = vi.fn<Respond>(() => "answer");
    answerFrom(helper, respond);

    network.inject({ from: "another-tab", data });
    await vi.advanceTimersByTimeAsync(0);

    expect(respond).not.toHaveBeenCalled();
    expect(network.sent).toEqual([]);
  });

  it("accepts a well-formed reply from a tab outside the test", async () => {
    const pending = askFrom(asker, "question");
    const [question] = network.sent as [{ data: { id: string } }];

    network.inject({
      from: "another-tab",
      data: { kind: "reply", id: "someone-else", body: "no" },
    });
    network.inject({
      from: "another-tab",
      data: { kind: "reply", id: question.data.id, body: "yes" },
    });

    await expect(pending).resolves.toBe("yes");
  });

  it("answers with the id of the question", async () => {
    answerFrom(helper, () => "answer");

    await askFrom(asker, "question");

    expect(network.sent).toEqual([
      {
        from: asker.core.tabId,
        data: { kind: "ask", id: `${asker.core.tabId}:1`, body: "question" },
      },
      {
        from: helper.core.tabId,
        data: { kind: "reply", id: `${asker.core.tabId}:1`, body: "answer" },
      },
    ]);
  });
});

function isReply(packet: unknown): boolean {
  return (packet as { data: { kind: string } }).data.kind === "reply";
}
