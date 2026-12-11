import { type BrowserContext, expect, type Page, test } from "@playwright/test";

declare global {
  interface Window {
    lab: {
      core: typeof import("../src/index.ts");
      leader: typeof import("../src/leader.ts");
      lock: typeof import("../src/lock.ts");
      request: typeof import("../src/request.ts");
      shared: typeof import("../src/shared.ts");
      frames: typeof import("../src/window.ts");
      store: {
        get: (key: string) => Promise<unknown>;
        set: (key: string, value: unknown) => Promise<void>;
      };
      state: Record<string, unknown>;
    };
  }
}

const HERE = "http://127.0.0.1:4173";
const ELSEWHERE = "http://localhost:4173";

async function openLab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/lab");
  await page.waitForFunction(() => window.lab !== undefined);

  return page;
}

async function stand(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.lab.state.leading = false;
    window.lab.state.resign = window.lab.leader.electLeader("job", () => {
      window.lab.state.leading = true;

      return () => {
        window.lab.state.leading = false;
      };
    });
  });
}

const isLeading = (page: Page): Promise<boolean> =>
  page.evaluate(() => window.lab.state.leading === true);

async function leadersAmong(pages: Page[]): Promise<Page[]> {
  const leading = await Promise.all(pages.map(isLeading));

  return pages.filter((_page, index) => leading[index]);
}

const readTheme = (tab: Page): Promise<string> =>
  tab.evaluate(() => (window.lab.state.theme as { get: () => string }).get());

const listenToPeer = (peerOrigin: string): void => {
  const peer =
    window.parent === window
      ? (document.querySelector("iframe") as HTMLIFrameElement).contentWindow
      : window.parent;
  const channel = window.lab.core.openChannel<string>("frame", {
    transport: window.lab.frames.windowTransport(peer as Window, peerOrigin),
  });
  const received: string[] = [];
  channel.subscribe((message) => received.push(message));
  window.lab.state.channel = channel;
  window.lab.state.received = received;
};

const postToPeer = (message: string): void =>
  (window.lab.state.channel as { post: (message: string) => void }).post(message);

test.describe("leader election", () => {
  test("exactly one tab leads, and another takes over when it closes or resigns", async ({
    context,
  }) => {
    const tabs = await Promise.all([openLab(context), openLab(context), openLab(context)]);
    await Promise.all(tabs.map(stand));

    await expect.poll(async () => (await leadersAmong(tabs)).length).toBe(1);
    const [first] = await leadersAmong(tabs);
    const afterClose = tabs.filter((tab) => tab !== first);

    await first?.close();

    await expect.poll(async () => (await leadersAmong(afterClose)).length).toBe(1);
    const [second] = await leadersAmong(afterClose);
    const last = afterClose.filter((tab) => tab !== second);

    await second?.evaluate(() => (window.lab.state.resign as () => void)());

    await expect.poll(async () => (await leadersAmong(last)).length).toBe(1);
    expect(second === undefined ? true : await isLeading(second)).toBe(false);
  });
});

test.describe("request and response", () => {
  test("a question is answered by another tab", async ({ context }) => {
    const asker = await openLab(context);
    const helper = await openLab(context);
    await helper.evaluate(() => {
      window.lab.request.answer<string, string>("shout", (text) => text.toUpperCase());
    });

    const reply = await asker.evaluate(() =>
      window.lab.request.ask<string, string>("shout", "hello"),
    );

    expect(reply).toBe("HELLO");
  });

  test("a question nobody answers resolves with undefined", async ({ context }) => {
    const asker = await openLab(context);
    await openLab(context);

    const reply = await asker.evaluate(async () => {
      const response = await window.lab.request.ask("shout", "hello", { timeout: 200 });

      return response === undefined ? "nobody answered" : "answered";
    });

    expect(reply).toBe("nobody answered");
  });
});

test.describe("shared value", () => {
  test("tabs that set it at the same moment settle on one value", async ({ context }) => {
    const tabs = await Promise.all([openLab(context), openLab(context), openLab(context)]);
    await Promise.all(
      tabs.map((tab) =>
        tab.evaluate(() => {
          window.lab.state.theme = window.lab.shared.shareValue("theme", "unset");
        }),
      ),
    );

    await Promise.all(
      tabs.map((tab, index) =>
        tab.evaluate(
          (value) => (window.lab.state.theme as { set: (value: string) => void }).set(value),
          `from tab ${index}`,
        ),
      ),
    );

    await expect
      .poll(async () => new Set(await Promise.all(tabs.map(readTheme))).size, { timeout: 5000 })
      .toBe(1);
    expect(await readTheme(tabs[0] as Page)).toMatch(/^from tab \d$/);
  });
});

test.describe("window transport", () => {
  test("carries a channel between a page and an iframe on another origin", async ({ page }) => {
    await page.goto("/lab");
    await page.waitForFunction(() => window.lab !== undefined);
    await page.evaluate((source) => {
      const iframe = document.createElement("iframe");
      iframe.src = source;
      document.body.append(iframe);
    }, `${ELSEWHERE}/lab`);
    const frame = page.frame({ url: `${ELSEWHERE}/lab` }) ?? page.frames()[1];
    if (frame === undefined) throw new Error("The iframe did not load.");
    await frame.waitForFunction(() => window.lab !== undefined);

    await page.evaluate(listenToPeer, ELSEWHERE);
    await frame.evaluate(listenToPeer, HERE);

    await page.evaluate(postToPeer, "from the page");
    await frame.evaluate(postToPeer, "from the frame");

    await expect
      .poll(() => frame.evaluate(() => window.lab.state.received))
      .toEqual(["from the page"]);
    await expect
      .poll(() => page.evaluate(() => window.lab.state.received))
      .toEqual(["from the frame"]);
  });
});

test.describe("persisted shared value", () => {
  test("outlives the last tab", async ({ context }) => {
    const first = await openLab(context);
    await first.evaluate(() => {
      window.lab.shared.shareValue("cart", "empty", { persist: true }).set("three items");
    });
    await first.close();
    expect(context.pages()).toHaveLength(0);

    const reopened = await openLab(context);
    const value = await reopened.evaluate(() =>
      window.lab.shared.shareValue("cart", "empty", { persist: true }).get(),
    );

    expect(value).toBe("three items");
  });

  test("reaches a tab that does not persist, opened after every writer closed", async ({
    context,
  }) => {
    const writer = await openLab(context);
    await writer.evaluate(() => {
      window.lab.shared.shareValue("cart", "empty", { persist: true }).set("three items");
    });
    await writer.close();
    const keeper = await openLab(context);
    await keeper.evaluate(() => {
      window.lab.state.cart = window.lab.shared.shareValue("cart", "empty", { persist: true });
    });

    const newcomer = await openLab(context);
    await newcomer.evaluate(() => {
      window.lab.state.cart = window.lab.shared.shareValue("cart", "empty");
    });

    await expect
      .poll(() => newcomer.evaluate(() => (window.lab.state.cart as { get: () => string }).get()))
      .toBe("three items");
  });
});

test.describe("locks", () => {
  test("tasks under one name never overlap, across tabs", async ({ context }) => {
    const tabs = await Promise.all([openLab(context), openLab(context), openLab(context)]);

    // Each task reads a counter, waits, and writes it back incremented: the
    // classic lost update, unless the tasks really do take turns.
    await Promise.all(
      tabs.map((tab) =>
        tab.evaluate(() =>
          window.lab.lock.runExclusive("counter", async () => {
            const before = ((await window.lab.store.get("counter")) as number | undefined) ?? 0;
            await new Promise((resolve) => setTimeout(resolve, 50));
            await window.lab.store.set("counter", before + 1);
          }),
        ),
      ),
    );

    expect(await tabs[0]?.evaluate(() => window.lab.store.get("counter"))).toBe(3);
  });

  test("work guarded by a check runs once, however many tabs ask at the same moment", async ({
    context,
  }) => {
    const tabs = await Promise.all([openLab(context), openLab(context), openLab(context)]);

    // The token-refresh pattern: take the lock, look again, and only then work.
    const tokens = await Promise.all(
      tabs.map((tab) =>
        tab.evaluate(() =>
          window.lab.lock.runExclusive("refresh", async () => {
            const fresh = await window.lab.store.get("token");
            if (fresh !== undefined) return fresh;

            const refreshes =
              ((await window.lab.store.get("refreshes")) as number | undefined) ?? 0;
            await window.lab.store.set("refreshes", refreshes + 1);
            await new Promise((resolve) => setTimeout(resolve, 100));
            const token = `token from ${window.lab.core.tabId}`;
            await window.lab.store.set("token", token);

            return token;
          }),
        ),
      ),
    );

    expect(new Set(tokens).size).toBe(1);
    expect(await tabs[0]?.evaluate(() => window.lab.store.get("refreshes"))).toBe(1);
  });
});
