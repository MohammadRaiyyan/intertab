import { type BrowserContext, expect, type Page, test } from "@playwright/test";

// The cross-tab flows of a real dashboard: session and tenant changes made in
// one tab are adopted by every other tab, through its router and query cache.
const URL = "/examples/react-19-tanstack/";

const screenOf = (tab: Page) => tab.locator("#page");
const notice = (tab: Page) => tab.locator("#notice");
const company = (tab: Page) => tab.locator("#company");

async function openTab(context: BrowserContext): Promise<Page> {
  const tab = await context.newPage();
  await tab.goto(URL);
  await expect(screenOf(tab)).toBeVisible();

  return tab;
}

/** One tab signed in, and a second tab opened after it. */
async function signedInTabs(context: BrowserContext): Promise<[Page, Page]> {
  const first = await openTab(context);
  await first.locator("#sign-in").click();
  await expect(screenOf(first)).toHaveText("home");
  const second = await openTab(context);
  await expect(screenOf(second)).toHaveText("home");

  return [first, second];
}

test.describe("session", () => {
  test("a tab that is signed out starts on the login page", async ({ context }) => {
    const tab = await openTab(context);

    await expect(screenOf(tab)).toHaveText("login");
    await expect(tab).toHaveURL(/#\/login$/);
  });

  test("signing in takes every signed-out tab to the home page, with a notice", async ({
    context,
  }) => {
    const first = await openTab(context);
    const second = await openTab(context);

    await first.locator("#sign-in").click();

    await expect(screenOf(first)).toHaveText("home");
    await expect(screenOf(second)).toHaveText("home");
    await expect(notice(second)).toHaveText("Signed in from another tab");
    await expect(notice(first)).toHaveText("");
  });

  test("signing out takes every signed-in tab to the login page, with a notice", async ({
    context,
  }) => {
    const [first, second] = await signedInTabs(context);

    await first.locator("#sign-out").click();

    await expect(screenOf(first)).toHaveText("login");
    await expect(screenOf(second)).toHaveText("login");
    await expect(notice(second)).toHaveText("Signed out from another tab");
    await expect(second).toHaveURL(/#\/login$/);
  });

  test("a round trip leaves both tabs signed in and in step", async ({ context }) => {
    const [first, second] = await signedInTabs(context);

    await second.locator("#sign-out").click();
    await expect(screenOf(first)).toHaveText("login");
    await first.locator("#sign-in").click();

    await expect(screenOf(first)).toHaveText("home");
    await expect(screenOf(second)).toHaveText("home");
  });
});

test.describe("company", () => {
  test("switching company refreshes the data in every other tab, with a notice", async ({
    context,
  }) => {
    const [first, second] = await signedInTabs(context);
    await expect(company(second)).toHaveText("Acme");

    await first.locator("#switch-globex").click();

    await expect(company(first)).toHaveText("Globex");
    await expect(company(second)).toHaveText("Globex");
    await expect(notice(second)).toHaveText("Switched to Globex");
    await expect(notice(first)).toHaveText("");
  });

  test("a tab opened after the switch loads the new company", async ({ context }) => {
    const [first] = await signedInTabs(context);
    await first.locator("#switch-globex").click();
    await expect(company(first)).toHaveText("Globex");

    const later = await openTab(context);

    await expect(company(later)).toHaveText("Globex");
  });
});

test.describe("a tab still running an older build", () => {
  test("cannot sign the others out with a message of the old shape", async ({ context }) => {
    const [first, second] = await signedInTabs(context);

    // What the hand-written implementation used to post: the bare object.
    await first.evaluate(() => {
      const legacy = new BroadcastChannel("example:session");
      legacy.postMessage({ from: "an-old-tab", kind: "signed-out" });
      legacy.postMessage({ from: "an-old-tab", data: { kind: "expired" } });
      legacy.close();
    });
    // A message the tabs do understand, sent after the two they must ignore.
    await first.locator("#switch-globex").click();

    await expect(company(second)).toHaveText("Globex");
    await expect(screenOf(second)).toHaveText("home");
  });
});
