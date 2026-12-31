// Intent: sharing is a deliberate press, and the page then shows the private link and when it stops working.
// A link belongs to the result it was made from.
import { expect, test } from "@playwright/test";

test.use({ locale: "en-US", timezoneId: "UTC" });

test("a share is sent only when Share this report is pressed, then the link and its end date show", async ({ page }) => {
  const shares = [];
  await page.route("**/api/share", async (route) => {
    shares.push(route.request().postDataJSON());
    await route.fulfill({
      json: { ok: true, id: "AAAAAAAAAAAAAAAAAAAAAA", url: "http://127.0.0.1/s/AAAAAAAAAAAAAAAAAAAAAA", expires_at: "2027-01-17T12:00:00.000Z" }
    });
  });
  await page.goto("/");
  await expect(page.locator("#shareBtn")).toBeDisabled();
  await expect(page.locator("#runBtn")).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator("#downloadBtn")).toBeEnabled({ timeout: 30_000 });
  expect(shares).toHaveLength(0);

  await expect(page.locator("#shareBtn")).toBeEnabled();
  await page.locator("#shareBtn").click();
  await expect(page.locator("#shareLink")).toHaveValue("http://127.0.0.1/s/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.locator("#shareMessage")).toContainText("Jan 17, 2027, 12:00 PM");
  expect(shares).toHaveLength(1);
  expect(shares[0].share).toBe(true);
  expect(shares[0].client.browser).toBeTruthy();

  await page.locator("#runBtn").click();
  await expect(page.locator("#shareOut")).toBeHidden({ timeout: 30_000 });
  await expect(page.locator("#shareLink")).toHaveValue("");
});

// Intent: the button is disabled while the request runs, which drops keyboard focus. A failure gives it back
// so the user can retry, unless they have moved elsewhere in the meantime.
async function pressShare(page, respond) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/share", async (route) => {
    await held;
    await respond(route);
  });
  await page.goto("/");
  await expect(page.locator("#shareBtn")).toBeEnabled({ timeout: 30_000 });
  await page.locator("#shareBtn").focus();
  await page.keyboard.press("Enter");
  // The reply is held until the browser has taken focus off the disabled button, as with a slow network.
  await expect(page.locator("#shareBtn")).not.toBeFocused();
  return release;
}

const refused = (route) => route.fulfill({ status: 429, json: { ok: false, error: "rate_limited" } });
const accepted = (route) => route.fulfill({
  json: { ok: true, url: "http://127.0.0.1/s/AAAAAAAAAAAAAAAAAAAAAA", expires_at: "2027-01-17T12:00:00.000Z" }
});

for (const [name, respond] of [["a refused share", refused], ["a network error", (route) => route.abort()]]) {
  test(`${name} returns focus to Share this report`, async ({ page }) => {
    const release = await pressShare(page, respond);
    release();
    await expect(page.locator("#shareMessage")).toContainText("Could not create the link.");
    await expect(page.locator("#shareBtn")).toBeFocused();
  });
}

test("a successful share moves focus to the link field", async ({ page }) => {
  const release = await pressShare(page, accepted);
  release();
  await expect(page.locator("#shareLink")).toBeFocused();
});

test("a failed share leaves focus alone after the user tabs elsewhere", async ({ page }) => {
  const release = await pressShare(page, refused);
  await page.keyboard.press("Tab");
  const movedTo = await page.evaluateHandle(() => document.activeElement);
  release();
  await expect(page.locator("#shareBtn")).toBeEnabled();
  expect(await movedTo.evaluate((element) => element !== document.body && element === document.activeElement)).toBe(true);
});

test("a failed share does not take focus after the user clicks elsewhere", async ({ page }) => {
  const release = await pressShare(page, refused);
  await page.locator("h1").first().click();
  release();
  await expect(page.locator("#shareBtn")).toBeEnabled();
  await expect(page.locator("#shareBtn")).not.toBeFocused();
});
