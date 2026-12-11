import { execute } from "./database";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { authenticatePage, createWorkspace, registerUser } from "./helpers";

/**
 * Posts overview: one list narrowed by status chips with counts, the same
 * client/channel filters in list and calendar, and status/channel/client on
 * every post. Statuses follow the Kontentino names.
 */
async function overviewFixture(request: Parameters<typeof registerUser>[0]) {
  const owner = await registerUser(request, `overview-${randomUUID()}@example.com`);
  const workspace = await createWorkspace(request, owner.token, "Overview");
  const headers = { Authorization: `Bearer ${owner.token}` };
  const alphaFacebook = randomUUID();
  const betaInstagram = randomUUID();
  for (const [id, platform, name] of [
    [alphaFacebook, "facebook", "Alpha page"],
    [betaInstagram, "instagram", "Beta profile"],
  ]) {
    execute(
      `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${id}','${workspace.id}','${id}','${platform}','${id}','${name}','\\x00',true);`,
    );
  }
  for (const [name, accountId] of [
    ["Alpha", alphaFacebook],
    ["Beta", betaInstagram],
  ]) {
    const set = await request.post("/api/v1/social-sets", {
      headers,
      data: { workspace_id: workspace.id, name, accounts: [{ social_account_id: accountId }] },
    });
    expect(set.ok(), await set.text()).toBe(true);
  }
  // One post per status; Alpha owns the first four, Beta the rest.
  const posts = [
    { text: "Koncept post", account: alphaFacebook, sql: "status='draft'" },
    {
      text: "Pending post",
      account: alphaFacebook,
      sql: "status='draft', review_state='pending'",
    },
    {
      text: "Approved post",
      account: alphaFacebook,
      sql: "status='draft', review_state='approved'",
    },
    {
      text: "Changes post",
      account: alphaFacebook,
      sql: "status='draft', review_state='changes_requested'",
    },
    {
      text: "Scheduled post",
      account: betaInstagram,
      sql: "status='scheduled', scheduled_at='2026-10-02 15:00:00+00'",
    },
    {
      text: "Published post",
      account: betaInstagram,
      sql: "status='published', actual_run_at='2026-10-01 09:00:00+00'",
    },
    { text: "Failed post", account: betaInstagram, sql: "status='failed'" },
  ];
  for (const post of posts) {
    const created = await request.post("/api/v1/publications", {
      headers,
      data: {
        workspace_id: workspace.id,
        title: post.text,
        content_profile: "short_text",
        source_text: post.text,
        segments: [{ body: post.text }],
        renditions: [{ social_account_id: post.account }],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const { id } = await created.json();
    // Read fixtures: no delivery job exists, so nothing can be published.
    execute(`UPDATE publications SET ${post.sql} WHERE id='${id}';`);
  }
  return { owner, workspace };
}

const chip = (page: import("@playwright/test").Page, status: string) =>
  page.locator(`[data-chip="${status}"]`);
const count = (page: import("@playwright/test").Page, status: string) =>
  chip(page, status).getByTestId("overview-chip-count");

test.describe("posts overview", () => {
  test("status chips count and narrow one list, with status, client and channel on every post", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    const { owner } = await overviewFixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/publications");

    const list = page.getByTestId("publication-list");
    await expect(chip(page, "all")).toHaveAttribute("aria-pressed", "true");
    for (const status of [
      "draft",
      "pending",
      "approved",
      "changes",
      "scheduled",
      "published",
      "failed",
    ]) {
      await expect(count(page, status)).toHaveText("1");
    }
    await expect(count(page, "all")).toHaveText("7");
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(7);

    // Each post has a coloured status badge, its client and a channel code.
    const pending = list.locator("article").filter({ hasText: "Pending post" });
    await expect(pending.locator('[data-status="pending"]')).toHaveText("Awaiting client approval");
    await expect(pending.getByTestId("publication-row-client")).toHaveText("Alpha");
    await expect(pending.getByTestId("overview-channels")).toContainText("FB");
    await expect(
      list
        .locator("article")
        .filter({ hasText: "Scheduled post" })
        .getByTestId("overview-channels"),
    ).toContainText("IG");

    // A chip narrows the list; the old drafts link maps to the draft status.
    await chip(page, "changes").click();
    await expect(page).toHaveURL(/[?&]tab=changes(?:&|$)/);
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(1);
    await expect(list).toContainText("Changes post");
    await expect(list.locator('[data-status="changes"]')).toHaveText("Changes requested");
    await page.goto("/publications?tab=drafts");
    await expect(chip(page, "draft")).toHaveAttribute("aria-pressed", "true");
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(1);
    await expect(list).toContainText("Koncept post");

    // Failed keeps its recovery list and status.
    await chip(page, "failed").click();
    await expect(list.locator('[data-status="failed"]')).toHaveText("Failed");
  });

  test("client and channel filters narrow the list and the counts, and clear again", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    const { owner } = await overviewFixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/publications");
    const list = page.getByTestId("publication-list");
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(7);

    await page.getByRole("button", { name: /^Client:/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Alpha", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(count(page, "all")).toHaveText("4");
    await expect(count(page, "scheduled")).toHaveText("0");
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(4);

    // Several clients at once.
    await page.getByRole("button", { name: /^Client:/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Beta", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /^Client:/ })).toContainText("Alpha, Beta");
    await expect(count(page, "all")).toHaveText("7");

    await page.getByRole("button", { name: "Channel", exact: true }).click();
    await page.getByRole("option", { name: "Instagram", exact: true }).click();
    await expect(count(page, "all")).toHaveText("3");
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(3);

    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await expect(count(page, "all")).toHaveText("7");
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(7);
    await expect(page.getByRole("button", { name: /^Client:/ })).toContainText("All clients");
  });

  test("on a phone the filters open in a bottom sheet", async ({ page, request }) => {
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    const { owner } = await overviewFixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/publications");
    const list = page.getByTestId("publication-list");
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(7);

    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await sheet.getByRole("checkbox", { name: "Beta" }).check();
    await sheet.getByRole("button", { name: "Done", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(3);
    // Status chips stay reachable and scroll sideways rather than wrapping.
    await chip(page, "scheduled").click();
    await expect(list.getByTestId("publication-row-meta")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^Filters/ })).toContainText("1");
  });

  test("the calendar offers the same client, channel and status filters", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    const { owner } = await overviewFixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/calendar");
    const scheduled = page.locator("[data-calendar-item]").filter({ hasText: "Scheduled post" });
    const published = page.locator("[data-calendar-item]").filter({ hasText: "Published post" });
    await expect(scheduled.first()).toBeVisible();
    await expect(published.first()).toBeVisible();
    await expect(scheduled.first()).toContainText("IG");

    await page.getByRole("button", { name: /^Client:/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Alpha", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(scheduled).toHaveCount(0);
    await page
      .getByTestId("overview-filters")
      .getByRole("button", { name: "Clear filters", exact: true })
      .click();
    await expect(scheduled.first()).toBeVisible();

    await page.getByRole("button", { name: "Status", exact: true }).click();
    await page.getByRole("option", { name: "Published", exact: true }).click();
    await expect(scheduled).toHaveCount(0);
    await expect(published.first()).toBeVisible();
  });
});
