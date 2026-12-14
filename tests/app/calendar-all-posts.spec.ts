import { randomUUID } from "node:crypto";
import { expect, test, type Page, type APIRequestContext } from "@playwright/test";
import { execute } from "./database";
import { authenticatePage, createWorkspace, password, registerUser } from "./helpers";

/**
 * Calendar shows every dated post in every status, with previews, a side panel
 * for drafts without a date, and the posts list and calendar reopen on the
 * client the person last worked with.
 */
async function fixture(request: APIRequestContext) {
  const email = `calendar-${randomUUID()}@example.com`;
  const owner = await registerUser(request, email);
  const workspace = await createWorkspace(request, owner.token, "Calendar");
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
  const ids: Record<string, string> = {};
  const posts = [
    ["Koncept post", alphaFacebook, "status='draft', scheduled_at='2026-10-05 08:00:00+00'"],
    [
      "Pending post",
      alphaFacebook,
      "status='draft', review_state='pending', scheduled_at='2026-10-05 09:00:00+00'",
    ],
    [
      "Approved post",
      alphaFacebook,
      "status='draft', review_state='approved', scheduled_at='2026-10-06 10:00:00+00'",
    ],
    [
      "Changes post",
      alphaFacebook,
      "status='draft', review_state='changes_requested', scheduled_at='2026-10-06 11:00:00+00'",
    ],
    ["Scheduled post", betaInstagram, "status='scheduled', scheduled_at='2026-10-07 08:00:00+00'"],
    [
      "Published post",
      betaInstagram,
      "status='published', scheduled_at='2026-10-01 09:00:00+00', actual_run_at='2026-10-01 09:00:00+00'",
    ],
    ["Failed post", betaInstagram, "status='failed', scheduled_at='2026-10-02 10:00:00+00'"],
    ["Undated Alpha idea", alphaFacebook, ""],
    ["Undated Beta idea", betaInstagram, ""],
  ] as const;
  for (const [text, account, sql] of posts) {
    const created = await request.post("/api/v1/publications", {
      headers,
      data: {
        workspace_id: workspace.id,
        title: text,
        content_profile: "short_text",
        source_text: text,
        segments: [{ body: text }],
        renditions: [{ social_account_id: account }],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const { id } = await created.json();
    ids[text] = id;
    // Fixtures only: no delivery job exists, so nothing can be published.
    if (sql) execute(`UPDATE publications SET ${sql} WHERE id='${id}';`);
  }
  return { owner, workspace, email, ids };
}

/** The 15th of next month: a day the server accepts, whatever today is. */
function futureDay() {
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 15));
  return date.toISOString().slice(0, 10);
}

const items = (page: Page) => page.locator("[data-calendar-item]");
const statusLabels: Record<string, string> = {
  draft: "Draft",
  pending: "Awaiting client approval",
  changes: "Changes requested",
  approved: "Client approved",
  scheduled: "Scheduled",
  published: "Published",
  failed: "Failed",
};

test.describe("calendar with every post", () => {
  test("shows dated posts of every status with previews, badges and day counts", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    const { owner } = await fixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/calendar");

    // Previews are on by default: one card per dated post, none for undated ones.
    await expect(items(page)).toHaveCount(7);
    await expect(page.getByTestId("calendar-card")).toHaveCount(7);
    for (const [status, label] of Object.entries(statusLabels)) {
      const card = page.locator(`[data-calendar-item][data-status="${status}"]`);
      await expect(card).toHaveCount(1);
      await expect(card.locator(`[data-status="${status}"]`).last()).toHaveText(label);
    }
    // Each card names its client and channel and shows its time and title.
    const pending = page.locator('[data-calendar-item][data-status="pending"]');
    await expect(pending.getByTestId("calendar-client")).toContainText("Alpha");
    await expect(pending.getByTestId("calendar-channel")).toHaveText("FB");
    await expect(pending.getByTestId("calendar-title")).toHaveText("Pending post");
    await expect(pending.locator("time")).toHaveText(/9:00/);
    await expect(
      page.locator('[data-calendar-item][data-status="scheduled"]').getByTestId("calendar-channel"),
    ).toHaveText("IG");
    // A failed post is a coral outline, not a filled card.
    await expect(page.locator('[data-calendar-item][data-status="failed"]')).toHaveClass(
      /border-2/,
    );
    // The day count sits beside the date.
    await expect(
      page.locator('[data-calendar-day="2026-10-05"]').getByTestId("calendar-day-count"),
    ).toHaveText("2");
    await expect(
      page.locator('[data-calendar-day="2026-10-02"]').getByTestId("calendar-day-count"),
    ).toHaveText("1");
    await expect(
      page.locator('[data-calendar-day="2026-10-04"]').getByTestId("calendar-day-count"),
    ).toHaveCount(0);

    // The status filter offers every status and narrows the calendar.
    await page.getByRole("button", { name: "Status", exact: true }).click();
    for (const label of Object.values(statusLabels)) {
      await expect(page.getByRole("option", { name: label, exact: true })).toBeVisible();
    }
    await page.getByRole("option", { name: "Failed", exact: true }).click();
    await expect(items(page)).toHaveCount(1);
    await page
      .getByTestId("overview-filters")
      .getByRole("button", { name: "Clear filters", exact: true })
      .click();
    await expect(items(page)).toHaveCount(7);

    // Client filter keeps working across all statuses.
    await page.getByRole("button", { name: /^Client:/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Beta", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(items(page)).toHaveCount(3);
  });

  test("the previews toggle switches to compact rows coloured by status and is remembered", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    const { owner } = await fixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/calendar");
    await expect(page.getByTestId("calendar-card")).toHaveCount(7);

    await page.getByTestId("calendar-menu").click();
    const toggle = page.getByRole("menuitemcheckbox", { name: "Post previews" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("calendar-card")).toHaveCount(0);
    await expect(page.getByTestId("calendar-row")).toHaveCount(7);
    await expect(page.locator('[data-testid="calendar-row"][data-status="published"]')).toHaveClass(
      /bg-foreground/,
    );

    await page.reload();
    await expect(page.getByTestId("calendar-row")).toHaveCount(7);
    await page.getByTestId("calendar-menu").click();
    await expect(page.getByRole("menuitemcheckbox", { name: "Post previews" })).not.toBeChecked();
  });

  test("a draft without a date is dragged onto a day and stays an unscheduled draft", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const { owner, ids } = await fixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/calendar");
    const panel = page.getByTestId("calendar-undated-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("calendar-undated-count")).toHaveText("2");
    const cards = panel.getByTestId("calendar-undated-card");
    await expect(cards).toHaveCount(2);

    // The panel respects the client filter.
    await page.getByRole("button", { name: /^Client:/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Alpha", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("Undated Alpha idea");

    // Collapse and expand.
    await page.getByTestId("calendar-undated-collapse").click();
    await expect(cards).toHaveCount(0);
    await page.getByTestId("calendar-undated-expand").click();
    await expect(cards).toHaveCount(1);

    // Native drag and drop, driven by events so it behaves the same in every browser.
    const target = futureDay();
    await page.getByRole("button", { name: "Next month" }).click();
    const transfer = await page.evaluateHandle(() => new DataTransfer());
    const day = page.locator(`[data-calendar-day="${target}"]`);
    await cards.first().dispatchEvent("dragstart", { dataTransfer: transfer });
    await day.dispatchEvent("dragover", { dataTransfer: transfer });
    await day.dispatchEvent("drop", { dataTransfer: transfer });
    await cards.first().dispatchEvent("dragend", { dataTransfer: transfer });
    await expect(
      page.locator(`[data-calendar-day="${target}"]`).getByTestId("calendar-card"),
    ).toContainText("Undated Alpha idea");
    // Alpha had one undated draft and the panel follows the client filter.
    await expect(page.getByTestId("calendar-undated-count")).toHaveText("0");
    await expect(
      page.locator(`[data-calendar-day="${target}"]`).getByTestId("calendar-day-count"),
    ).toHaveText("1");
    await expect(
      page.locator(`[data-calendar-day="${target}"] [data-calendar-item]`),
    ).toHaveAttribute("data-status", "draft");

    // Only a date was saved: still a draft, nothing queued for publishing.
    const id = ids["Undated Alpha idea"];
    expect(
      execute(
        `SELECT status || '|' || (scheduled_at IS NOT NULL) FROM publications WHERE id='${id}';`,
      ),
    ).toBe("draft|true");
    expect(
      execute(`SELECT COUNT(*) FROM jobs WHERE scope_id='${id}' OR payload::text LIKE '%${id}%';`),
    ).toBe("0");
    expect(
      execute(
        `SELECT COUNT(*) FROM jobs WHERE type='publish_post' AND run_at > now() - interval '1 day' AND status='pending';`,
      ),
    ).toBe("0");
  });

  test("on a phone the undated drafts open in a sheet with a day picker", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const { owner, ids } = await fixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/calendar");
    await expect(page.getByTestId("calendar-undated-panel")).toBeHidden();
    await page.getByTestId("calendar-undated-open").click();
    const sheet = page.getByTestId("calendar-undated-sheet");
    await expect(sheet.getByTestId("calendar-undated-sheet-card")).toHaveCount(2);
    await expect(sheet.getByTestId("calendar-pick-day")).toBeDisabled();
    await sheet.getByTestId("calendar-undated-sheet-card").filter({ hasText: "Beta idea" }).click();
    await sheet.getByTestId("calendar-pick-day").fill(futureDay());
    await expect(sheet).toBeHidden();
    const id = ids["Undated Beta idea"];
    await expect
      .poll(() =>
        execute(`SELECT status || '|' || scheduled_at::date FROM publications WHERE id='${id}';`),
      )
      .toBe(`draft|${futureDay()}`);
    await expect(page.getByTestId("calendar-undated-open")).toContainText("1");
  });

  /** An undated post that was sent to the client, as the "time decided later" review leaves it. */
  async function addUndatedInReview(
    request: APIRequestContext,
    fx: Awaited<ReturnType<typeof fixture>>,
    title: string,
    state: "pending" | "approved" | "changes_requested",
  ) {
    const account = execute(
      `SELECT id FROM social_accounts WHERE workspace_id='${fx.workspace.id}' AND platform='facebook' LIMIT 1;`,
    );
    const created = await request.post("/api/v1/publications", {
      headers: { Authorization: `Bearer ${fx.owner.token}` },
      data: {
        workspace_id: fx.workspace.id,
        title,
        content_profile: "short_text",
        source_text: title,
        segments: [{ body: title }],
        renditions: [{ social_account_id: account }],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const { id } = await created.json();
    execute(`UPDATE publications SET status='draft', review_state='${state}' WHERE id='${id}';`);
    return id as string;
  }

  test("an undated post sent for review cannot be given a day by dragging", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const fx = await fixture(request);
    const pendingId = await addUndatedInReview(request, fx, "Undated pending", "pending");
    await addUndatedInReview(request, fx, "Undated approved", "approved");
    await authenticatePage(page, fx.owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/calendar");
    const panel = page.getByTestId("calendar-undated-panel");
    await expect(panel.getByTestId("calendar-undated-card")).toHaveCount(4);
    await expect(panel).toContainText("Posts without a date");

    const pending = panel.getByTestId("calendar-undated-card").filter({ hasText: "Undated pending" });
    await expect(pending).toHaveAttribute("draggable", "false");
    await expect(pending).toHaveAttribute("title", "Awaiting approval – cannot be moved");
    await expect(pending).toContainText("Awaiting client approval");
    const approved = panel
      .getByTestId("calendar-undated-card")
      .filter({ hasText: "Undated approved" });
    await expect(approved).toHaveAttribute("title", "Approved – cannot be moved");
    const idea = panel.getByTestId("calendar-undated-card").filter({ hasText: "Undated Alpha idea" });
    await expect(idea).toHaveAttribute("draggable", "true");
    await expect(idea).toContainText("Draft");

    // Even a forged drop of that post onto a day is refused with a message and saves nothing.
    await page.getByRole("button", { name: "Next month" }).click();
    const transfer = await page.evaluateHandle((key) => {
      const data = new DataTransfer();
      data.setData("text/plain", key);
      return data;
    }, `publication:${pendingId}`);
    const day = page.locator(`[data-calendar-day="${futureDay()}"]`);
    await day.dispatchEvent("dragover", { dataTransfer: transfer });
    await day.dispatchEvent("drop", { dataTransfer: transfer });
    await expect(page.getByText("cannot be given a date from the calendar")).toBeVisible();
    expect(execute(`SELECT scheduled_at IS NULL FROM publications WHERE id='${pendingId}';`)).toBe(
      "t",
    );
  });

  test("on a phone a post in review cannot be picked and the sheet cards do not overlap", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const fx = await fixture(request);
    const pendingId = await addUndatedInReview(request, fx, "Undated pending", "pending");
    await authenticatePage(page, fx.owner.token);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/calendar");
    await page.getByTestId("calendar-undated-open").click();
    const sheet = page.getByTestId("calendar-undated-sheet");
    const cards = sheet.getByTestId("calendar-undated-sheet-card");
    await expect(cards).toHaveCount(3);
    const boxes = await cards.evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, overflow: node.scrollHeight > node.clientHeight + 1 };
      }),
    );
    for (let index = 1; index < boxes.length; index += 1) {
      expect(boxes[index].top).toBeGreaterThanOrEqual(boxes[index - 1].bottom - 0.5);
    }
    expect(boxes.some((box) => box.overflow)).toBe(false);
    const pending = cards.filter({ hasText: "Undated pending" });
    await expect(pending).toContainText("Awaiting approval – cannot be moved");
    await pending.click();
    await expect(sheet.getByTestId("calendar-pick-day")).toBeDisabled();
    expect(execute(`SELECT scheduled_at IS NULL FROM publications WHERE id='${pendingId}';`)).toBe(
      "t",
    );
  });

  test("a calendar link with a date and no highlighted post still opens that week", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    const { owner } = await fixture(request);
    await authenticatePage(page, owner.token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/calendar?date=2026-12-09");
    await expect(page.getByRole("button", { name: "Week", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator('[data-calendar-day="2026-12-09"]').first()).toBeAttached();
    await expect(page.locator('[data-calendar-day="2026-10-07"]')).toHaveCount(0);
  });
});

test("a link from the composer opens the week and rings the post, even when a filter hides it", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
  const { owner, ids } = await fixture(request);
  await authenticatePage(page, owner.token);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/calendar?date=2026-10-07&highlight=${ids["Scheduled post"]}`);
  await expect(page.getByRole("button", { name: "Week", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const post = page.locator(`[data-highlighted="${ids["Scheduled post"]}"]:visible`);
  await expect(post).toBeVisible();
  await expect(post).toHaveClass(/ring-primary/);
  // Only the week of the link is shown.
  await expect(page.locator('[data-calendar-week-item][data-status="failed"]')).toHaveCount(0);

  // A client filter that hides the post is cleared so the post can be seen.
  await page.goto("/calendar");
  await page.getByRole("button", { name: /^Client:/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Alpha", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.goto(`/calendar?date=2026-10-07&highlight=${ids["Scheduled post"]}`);
  await expect(page.locator(`[data-highlighted="${ids["Scheduled post"]}"]:visible`)).toBeVisible();
});

test.describe("last client", () => {
  async function signIn(page: Page, email: string) {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  }

  test("is restored after signing in again and can be switched back to all clients", async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(150_000);
    const { owner, email } = await fixture(request);
    const options = {
      baseURL: testInfo.project.use.baseURL,
      viewport: { width: 1440, height: 900 },
    };
    const first = await browser.newContext(options);
    const page = await first.newPage();
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    await authenticatePage(page, owner.token);
    await page.goto("/publications");
    await expect(page.getByTestId("client-memory-banner")).toHaveCount(0);
    await page.getByRole("button", { name: /^Client:/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Alpha", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("client-memory-banner")).toContainText("Showing client Alpha.");
    await expect(page.getByTestId("client-memory-banner")).not.toContainText("worked with");
    await expect
      .poll(async () => {
        const response = await request.get("/api/v1/user/preferences", {
          headers: { Authorization: `Bearer ${owner.token}` },
        });
        return (await response.json()).client_ids;
      })
      .toEqual([expect.any(String)]);
    await first.close();

    // A new sign-in, as on another device, opens the same client.
    const second = await browser.newContext(options);
    const again = await second.newPage();
    await again.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
    await again.addInitScript(() => localStorage.setItem("openpost-landing", "compose"));
    await signIn(again, email);
    await again.goto("/publications");
    const banner = again.getByTestId("client-memory-banner");
    await expect(banner).toContainText("Showing client Alpha. You worked with this client last.");
    await expect(again.getByRole("button", { name: /^Client:/ })).toContainText("Alpha");
    await expect(
      again.getByTestId("publication-list").getByTestId("publication-row-meta"),
    ).toHaveCount(5);
    // The calendar uses the same client filter.
    await again.goto("/calendar");
    await expect(again.getByTestId("client-memory-banner")).toContainText("Showing client Alpha.");
    await expect(items(again)).toHaveCount(4);

    // The dropdown lists all clients first, then the recently used ones, then the rest.
    await again.getByRole("button", { name: /^Client:/ }).click();
    const menu = again.getByRole("menu");
    const entries = (await menu.getByRole("menuitemcheckbox").allTextContents()).map((text) =>
      text.trim(),
    );
    expect(entries).toEqual(["All clients", "Alpha", "Beta"]);
    await expect(menu).toContainText("Recently used");
    await expect(menu).toContainText("Other clients");
    await again.keyboard.press("Escape");

    await again.getByTestId("client-memory-show-all").click();
    await expect(again.getByTestId("client-memory-banner")).toHaveCount(0);
    await expect(items(again)).toHaveCount(7);
    await second.close();

    // All clients is remembered as well.
    const third = await browser.newContext(options);
    const last = await third.newPage();
    await last.addInitScript(() => localStorage.setItem("openpost-landing", "compose"));
    await signIn(last, email);
    await last.goto("/publications");
    await expect(last.getByRole("button", { name: /^Client:/ })).toContainText("All clients");
    await expect(last.getByTestId("client-memory-banner")).toHaveCount(0);
    await third.close();
  });
});
