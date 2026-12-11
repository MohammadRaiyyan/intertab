import { type BrowserContext, expect, type Page, test } from "@playwright/test";

interface Received {
  message: unknown;
  from: string;
}

declare global {
  interface Window {
    tab: {
      id: string;
      received: Received[];
      post: (message: unknown) => void;
      close: () => void;
    };
  }
}

type TransportName = "auto" | "broadcastChannel" | "storage";

async function openTab(context: BrowserContext, transport: TransportName): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`/?transport=${transport}`);
  await page.waitForFunction(() => window.tab !== undefined);

  return page;
}

const idOf = (page: Page): Promise<string> => page.evaluate(() => window.tab.id);
const receivedBy = (page: Page): Promise<Received[]> => page.evaluate(() => window.tab.received);
const post = (page: Page, message: unknown): Promise<void> =>
  page.evaluate((sent) => window.tab.post(sent), message);

for (const transport of ["auto", "broadcastChannel", "storage"] as const) {
  test.describe(`${transport} transport`, () => {
    test("a message reaches the other tab, tagged with its sender", async ({ context }) => {
      const sender = await openTab(context, transport);
      const receiver = await openTab(context, transport);

      await post(sender, { kind: "signed-out", reasons: ["expired", 401] });

      await expect
        .poll(() => receivedBy(receiver))
        .toEqual([
          { message: { kind: "signed-out", reasons: ["expired", 401] }, from: await idOf(sender) },
        ]);
    });

    test("a tab never hears its own message", async ({ context }) => {
      const first = await openTab(context, transport);
      const second = await openTab(context, transport);

      await post(first, "ping");
      await expect.poll(() => receivedBy(second)).toHaveLength(1);
      await post(second, "pong");

      // Had "ping" come back to its sender, it would sit ahead of the reply.
      await expect
        .poll(() => receivedBy(first))
        .toEqual([{ message: "pong", from: await idOf(second) }]);
    });

    test("messages arrive in the order they were posted", async ({ context }) => {
      const sender = await openTab(context, transport);
      const receiver = await openTab(context, transport);
      const messages = Array.from({ length: 25 }, (_, index) => `message ${index}`);

      await sender.evaluate((batch) => {
        for (const message of batch) window.tab.post(message);
      }, messages);

      await expect
        .poll(async () => (await receivedBy(receiver)).map((entry) => entry.message))
        .toEqual(messages);
    });

    test("every open tab receives the message", async ({ context }) => {
      const sender = await openTab(context, transport);
      const receivers = await Promise.all([
        openTab(context, transport),
        openTab(context, transport),
        openTab(context, transport),
      ]);

      await post(sender, "to everyone");

      await Promise.all(
        receivers.map((receiver) => expect.poll(() => receivedBy(receiver)).toHaveLength(1)),
      );
    });

    test("a closed channel stops receiving", async ({ context }) => {
      const sender = await openTab(context, transport);
      const closed = await openTab(context, transport);
      const witness = await openTab(context, transport);

      await closed.evaluate(() => window.tab.close());
      await post(sender, "after close");

      await expect.poll(() => receivedBy(witness)).toHaveLength(1);
      expect(await receivedBy(closed)).toEqual([]);
    });

    test("leaves nothing behind in storage", async ({ context }) => {
      const sender = await openTab(context, transport);
      const receiver = await openTab(context, transport);

      await post(sender, "transient");
      await expect.poll(() => receivedBy(receiver)).toHaveLength(1);

      expect(await sender.evaluate(() => Object.keys(localStorage))).toEqual([]);
    });
  });
}

test.describe("a browser without BroadcastChannel", () => {
  test("falls back to storage events on its own", async ({ context }) => {
    await context.addInitScript(() => {
      Reflect.deleteProperty(window, "BroadcastChannel");
    });
    const sender = await openTab(context, "auto");
    const receiver = await openTab(context, "auto");

    expect(await sender.evaluate(() => typeof window.BroadcastChannel)).toBe("undefined");
    await post(sender, "via storage");

    await expect
      .poll(() => receivedBy(receiver))
      .toEqual([{ message: "via storage", from: await idOf(sender) }]);
  });
});

test.describe("structured data", () => {
  test("BroadcastChannel keeps values that JSON cannot carry", async ({ context }) => {
    const sender = await openTab(context, "broadcastChannel");
    const receiver = await openTab(context, "broadcastChannel");

    await sender.evaluate(() => window.tab.post(new Map([["at", new Date(0)]])));
    await expect.poll(() => receivedBy(receiver)).toHaveLength(1);

    const arrived = await receiver.evaluate(() => {
      const message = window.tab.received[0]?.message;

      return message instanceof Map && message.get("at") instanceof Date;
    });
    expect(arrived).toBe(true);
  });
});
