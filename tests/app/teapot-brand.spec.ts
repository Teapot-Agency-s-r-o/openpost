import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { authenticatePage, createWorkspace, registerUser } from "./helpers";

// Teapot fork only: the whole app wears the Teapot brand (approved 18. 12. 2026).
// Set TEAPOT_BRAND_SHOTS=<dir> to also save screenshots of both modes.
const SHOTS = process.env.TEAPOT_BRAND_SHOTS;

async function token(page: Page, name: string) {
  return page.evaluate(
    (variable) => getComputedStyle(document.documentElement).getPropertyValue(variable).trim(),
    name,
  ).then((value) =>
    // The production build may shorten #ffffff to #fff.
    /^#[0-9a-f]{3}$/i.test(value)
      ? `#${[...value.slice(1)].map((digit) => digit + digit).join("")}`.toLowerCase()
      : value.toLowerCase(),
  );
}

for (const mode of ["light", "dark"] as const) {
  test(`Teapot Social brand in ${mode} mode`, async ({ page, request, context, baseURL }) => {
    test.setTimeout(120_000);
    await context.addCookies([{ name: "PARAGLIDE_LOCALE", value: "sk", url: baseURL! }]);
    await page.emulateMedia({ colorScheme: mode });
    await context.addInitScript((value) => {
      try {
        localStorage.setItem("mode-watcher-mode", value);
      } catch {}
    }, mode);
    const auth = await registerUser(request, `brand-${mode}-${randomUUID()}@example.com`);
    const workspace = await createWorkspace(request, auth.token, "Teapot – skúšobný");
    const headers = { Authorization: `Bearer ${auth.token}` };
    for (const title of ["Vianoce sú o malých momentoch", "Novoročná zľava na retiazky"]) {
      const created = await request.post("/api/v1/publications", {
        headers,
        data: {
          workspace_id: workspace.id,
          content_profile: "short_text",
          title,
          source_text: title,
        },
      });
      expect(created.ok(), await created.text()).toBe(true);
    }
    await authenticatePage(page, auth.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/publications");

    const brand = page.getByTestId("sidebar-home-brand");
    await expect(brand).toHaveAccessibleName("Úvodná stránka Teapot Social");
    await expect(brand).toContainText("Teapot Social");
    await expect(brand.locator("svg[data-teapot-mark] g")).toHaveAttribute("fill", "#3bc1ca");
    await expect(page.locator("html")).toHaveClass(mode === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);

    expect(await token(page, "--primary")).toBe("#3bc1ca");
    expect(await token(page, "--action-focal")).toBe("#3bc1ca");
    expect(await token(page, "--action-focal-foreground")).toBe("#ffffff");
    expect(await token(page, "--background")).toBe(mode === "dark" ? "#1a1a1a" : "#ffffff");
    expect(await token(page, "--foreground")).toBe(mode === "dark" ? "#ffffff" : "#1a1a1a");

    const newPost = page.getByTestId("sidebar-new-post");
    await expect(newPost).toHaveCSS("background-color", "rgb(59, 193, 202)");
    await expect(newPost).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(newPost).toHaveCSS("font-family", /Montserrat/);
    await expect(page.locator("body")).toHaveCSS("font-family", /Hanken Grotesk/);
    await expect(page).toHaveTitle(/Teapot Social/);

    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/${mode}-1-prispevky.png` });
      await page.goto("/calendar");
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${SHOTS}/${mode}-2-kalendar.png` });
      await page.goto("/");
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${SHOTS}/${mode}-3-novy-prispevok.png` });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/publications");
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${SHOTS}/${mode}-4-mobil.png` });
      await context.clearCookies();
      await context.addCookies([{ name: "PARAGLIDE_LOCALE", value: "sk", url: baseURL! }]);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/login");
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${SHOTS}/${mode}-5-prihlasenie.png` });
    }
  });
}
