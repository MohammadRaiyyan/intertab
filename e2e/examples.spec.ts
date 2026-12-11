import { type BrowserContext, expect, type Page, test } from "@playwright/test";

declare global {
  interface Window {
    example: { mount: () => void; unmount: () => void };
  }
}

// Every example is the same small app: a counter held in that ecosystem's
// store and shared across tabs, and a log of plain messages from other tabs.
const EXAMPLES = [
  { name: "vanilla" },
  { name: "react-18-redux" },
  { name: "react-19-zustand" },
  { name: "react-19-jotai" },
  { name: "vue-pinia" },
  { name: "solid-1-store" },
  { name: "solid-2-store" },
  { name: "angular-ngrx" },
  { name: "react-19-ssr", serverRendered: true },
  { name: "vue-ssr", serverRendered: true },
] as const;

async function openTab(context: BrowserContext, example: string): Promise<Page> {
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));

  await page.goto(`/examples/${example}/`);
  await expect(page.locator("#count"), problems.join("\n")).toHaveText("0");

  return page;
}

const count = (page: Page) => page.locator("#count");
const log = (page: Page) => page.locator("#log li");
const increment = (page: Page) => page.locator("#increment").click();
const send = (page: Page) => page.locator("#send").click();

for (const { name: example, ...traits } of EXAMPLES) {
  test.describe(example, () => {
    if ("serverRendered" in traits) {
      test("arrives rendered by the server and hydrates without complaint", async ({
        context,
        request,
      }) => {
        const response = await request.get(`/examples/${example}/`);
        expect(await response.text()).toMatch(/<output id="count">0<\/output>/);

        const page = await context.newPage();
        const complaints: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error" || message.type() === "warning") {
            complaints.push(message.text());
          }
        });
        page.on("pageerror", (error) => complaints.push(error.message));
        await page.goto(`/examples/${example}/`);
        await increment(page);

        await expect(count(page)).toHaveText("1");
        expect(complaints).toEqual([]);
      });
    }

    test("a change to the store shows up in the other tab", async ({ context }) => {
      const first = await openTab(context, example);
      const second = await openTab(context, example);

      await increment(first);

      await expect(count(first)).toHaveText("1");
      await expect(count(second)).toHaveText("1");
    });

    test("both tabs can change the store, and they stay equal", async ({ context }) => {
      const first = await openTab(context, example);
      const second = await openTab(context, example);

      await increment(first);
      await expect(count(second)).toHaveText("1");
      await increment(second);
      await expect(count(first)).toHaveText("2");
      await increment(first);

      await expect(count(first)).toHaveText("3");
      await expect(count(second)).toHaveText("3");
    });

    test("a tab opened later starts from the current state", async ({ context }) => {
      const first = await openTab(context, example);
      await increment(first);
      await increment(first);
      await expect(count(first)).toHaveText("2");

      const later = await context.newPage();
      await later.goto(`/examples/${example}/`);

      await expect(count(later)).toHaveText("2");
    });

    test("a message reaches the other tab exactly once, and not its sender", async ({
      context,
    }) => {
      const first = await openTab(context, example);
      const second = await openTab(context, example);

      await send(first);
      await expect(log(second)).toHaveCount(1);
      await send(first);

      await expect(log(second)).toHaveText(["hello", "hello"]);
      await expect(log(first)).toHaveCount(0);
    });

    test("a tab that unmounts and mounts again catches up and listens once", async ({
      context,
    }) => {
      const first = await openTab(context, example);
      const second = await openTab(context, example);

      await second.evaluate(() => window.example.unmount());
      await expect(count(second)).toHaveCount(0);
      await increment(first);
      await send(first);
      await expect(count(first)).toHaveText("1");

      await second.evaluate(() => window.example.mount());
      await expect(count(second)).toHaveText("1");
      await expect(log(second)).toHaveCount(0);

      await send(first);
      await expect(log(second)).toHaveCount(1);
      await increment(second);
      await expect(count(first)).toHaveText("2");
    });
  });
}
