import { type BrowserContext, expect, type Page, test } from "@playwright/test";

// Next.js App Router: the session lives in a cookie the server reads on every
// request, and each tab follows the others through the Next.js router.
const screenOf = (tab: Page) => tab.locator("#page");
const notice = (tab: Page) => tab.locator("#notice");

async function openTab(context: BrowserContext, path = "/"): Promise<Page> {
  const tab = await context.newPage();
  await tab.goto(path);
  await expect(screenOf(tab)).toBeVisible();

  return tab;
}

test.describe("server rendering", () => {
  test("the server redirects a request without a session to the login page", async ({
    request,
  }) => {
    const response = await request.get("/", { maxRedirects: 0 });

    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe("/login");
  });

  test("the login page arrives rendered, and hydrates without complaint", async ({
    context,
    request,
  }) => {
    const response = await request.get("/login");
    expect(await response.text()).toContain('<h1 id="page">login</h1>');

    const tab = await context.newPage();
    const complaints: string[] = [];
    tab.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") {
        complaints.push(message.text());
      }
    });
    tab.on("pageerror", (error) => complaints.push(error.message));
    await tab.goto("/login");
    await tab.locator("#sign-in").click();

    await expect(screenOf(tab)).toHaveText("home");
    expect(complaints).toEqual([]);
  });
});

test.describe("session across tabs", () => {
  test("signing in takes every signed-out tab to the home page, with a notice", async ({
    context,
  }) => {
    const first = await openTab(context);
    const second = await openTab(context);
    await expect(screenOf(second)).toHaveText("login");

    await first.locator("#sign-in").click();

    await expect(screenOf(first)).toHaveText("home");
    await expect(screenOf(second)).toHaveText("home");
    await expect(second).toHaveURL(/\/$/);
    await expect(notice(second)).toHaveText("Signed in from another tab");
    await expect(notice(first)).toHaveText("");
  });

  test("signing out takes every signed-in tab to the login page, with a notice", async ({
    context,
  }) => {
    const first = await openTab(context);
    await first.locator("#sign-in").click();
    await expect(screenOf(first)).toHaveText("home");
    const second = await openTab(context);
    await expect(screenOf(second)).toHaveText("home");

    await first.locator("#sign-out").click();

    await expect(screenOf(first)).toHaveText("login");
    await expect(screenOf(second)).toHaveText("login");
    await expect(second).toHaveURL(/\/login$/);
    await expect(notice(second)).toHaveText("Signed out from another tab");
  });

  test("a round trip leaves both tabs signed in and in step", async ({ context }) => {
    const first = await openTab(context);
    const second = await openTab(context);

    await first.locator("#sign-in").click();
    await expect(screenOf(second)).toHaveText("home");
    await second.locator("#sign-out").click();
    await expect(screenOf(first)).toHaveText("login");
    await first.locator("#sign-in").click();

    await expect(screenOf(first)).toHaveText("home");
    await expect(screenOf(second)).toHaveText("home");
  });
});
