import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { authenticatePage, createWorkspace, registerUser } from "./helpers";

test.use({ serviceWorkers: "block" });

// Teapot Social hides upstream's What's new: its highlights are the English OpenPost
// changelog with links to openpo.st. Neither the update reminder nor the profile menu
// entry may appear, whichever version the server reports.
test("Teapot Social never shows the upstream What's new reminder or menu entry", async ({
  page,
  request,
}) => {
  const versions = Array.from(
    readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8").matchAll(
      /^## \[(\d+\.\d+\.\d+)\]/gm,
    ),
    (match) => match[1],
  );
  const auth = await registerUser(request, `alex-${randomUUID().slice(0, 5)}@example.com`);
  await createWorkspace(request, auth.token, "Studio North");
  await authenticatePage(page, auth.token);
  let version = versions[0];
  await page.route(
    (url) => url.pathname === "/publications",
    async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /<meta name="openpost-version" content="[^"]*">/,
        `<meta name="openpost-version" content="v${version}">`,
      );
      await route.fulfill({ response, body });
    },
  );
  const whatsNew = /What’s new|Čo je nové/;
  for (const next of [versions[0], "99.0.0"]) {
    version = next;
    await page.goto("/publications");
    await expect(page.getByTestId("profile-menu-trigger")).toBeVisible();
    await expect(page.getByRole("button", { name: whatsNew })).toHaveCount(0);
    await page.getByTestId("profile-menu-trigger").click();
    await expect(page.getByRole("menuitem").first()).toBeVisible();
    await expect(page.getByRole("menuitem", { name: whatsNew })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: whatsNew })).toHaveCount(0);
  }
  await expect(page.locator("a[href^='https://openpo.st/changelog']")).toHaveCount(0);
});
