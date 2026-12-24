import { randomUUID } from "node:crypto";
import type { APIRequestContext, Browser, Page, TestInfo } from "@playwright/test";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { execute } from "./database";
import {
  addWorkspaceMember,
  authenticatePage,
  createPublication,
  createWorkspace,
  registerUser,
} from "./helpers";

type Fixture = {
  ownerToken: string;
  workspaceID: string;
  accountID: string;
  approver: { token: string; userID: string; email: string };
};

async function reviewWorkspace(request: APIRequestContext, name: string): Promise<Fixture> {
  const owner = await registerUser(request, `review-owner-${randomUUID()}@example.com`);
  const workspace = await createWorkspace(request, owner.token, name);
  const accountID = randomUUID();
  // Connecting an account needs a provider OAuth round trip; the suites seed one directly.
  execute(
    `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${accountID}','${workspace.id}','review-${accountID}','bluesky','${accountID}','brand.bsky.social','\\x00',true);`,
  );
  const email = `review-approver-${randomUUID()}@example.com`;
  const approver = await addWorkspaceMember(request, owner.token, workspace.id, email, "approver");
  return {
    ownerToken: owner.token,
    workspaceID: workspace.id,
    accountID,
    approver: { ...approver, email },
  };
}

function draft(
  request: APIRequestContext,
  fixture: Fixture,
  text: string,
  mediaIDs: string[] = [],
) {
  return createPublication(request, fixture.ownerToken, fixture.workspaceID, text, {
    title: text,
    social_account_ids: [fixture.accountID],
    mediaIDs,
  });
}

async function sendForReview(
  request: APIRequestContext,
  fixture: Fixture,
  posts: Array<{ id: string; revision: number }>,
) {
  const response = await request.post("/api/v1/publication-reviews", {
    headers: { Authorization: `Bearer ${fixture.ownerToken}` },
    data: {
      workspace_id: fixture.workspaceID,
      reviewer_id: fixture.approver.userID,
      note: "",
      publications: posts.map((post) => ({ id: post.id, expected_revision: post.revision })),
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

async function setReviewOnly(request: APIRequestContext, fixture: Fixture) {
  const response = await request.patch(`/api/v1/workspaces/${fixture.workspaceID}/settings`, {
    headers: { Authorization: `Bearer ${fixture.ownerToken}` },
    data: { approver_review_only: true },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

async function approverPage(browser: Browser, testInfo: TestInfo, token: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const page = await context.newPage();
  await authenticatePage(page, token);
  return page;
}

function inboxItem(page: Page, text: string) {
  return page.getByRole("listitem").filter({ hasText: text });
}

test.describe("approver review", () => {
  test("a client can reject a post and the team sees it in history", async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const fixture = await reviewWorkspace(request, "Rejection E2E");
    const post = await draft(request, fixture, "A post to reject");
    await setReviewOnly(request, fixture);
    await sendForReview(request, fixture, [post]);

    const approver = await approverPage(browser, testInfo, fixture.approver.token);
    await approver.goto(`/review?workspace_id=${fixture.workspaceID}`);
    const item = inboxItem(approver, "A post to reject");
    await expect(item.getByTestId("comm-hint")).toHaveCount(0);
    const approveButton = item.getByRole("button", { name: "Approve", exact: true });
    await expect(approveButton).toBeVisible();
    expect(await approveButton.evaluate((el) => getComputedStyle(el, "::before").opacity)).toBe(
      "0",
    );
    for (const width of [1440, 390, 320]) {
      await approver.setViewportSize({ width, height: 900 });
      await expect(item.getByRole("button", { name: "Reject post", exact: true })).toBeVisible();
      await testInfo.attach(`review-actions-${width}`, {
        body: await item.screenshot({ animations: "disabled" }),
        contentType: "image/png",
      });
    }
    await item.getByRole("button", { name: "Reject post", exact: true }).click();
    const dialog = approver.getByRole("dialog", { name: "Reject post" });
    await expect(
      dialog.getByText("This post will not be published.", { exact: false }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Reject post", exact: true }).click();
    // The answered post stays in the inbox with its decision and no more actions.
    await expect(item.getByRole("status")).toContainText("Post rejected");
    await expect(item.getByRole("button", { name: "Reject post", exact: true })).toHaveCount(0);
    await expect(item.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    await approver.context().close();

    await authenticatePage(page, fixture.ownerToken);
    await page.goto(`/publications?tab=rejected&workspace_id=${fixture.workspaceID}`);
    const newPost = page.getByTestId("sidebar-new-post");
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect
        .poll(() =>
          newPost.evaluate((el) =>
            el.closest("[data-theme-scheme]")?.getAttribute("data-theme-scheme"),
          ),
        )
        .toBe(colorScheme);
      await newPost.hover();
      expect(await newPost.evaluate((el) => getComputedStyle(el, "::before").opacity)).toBe("0");
    }
    await testInfo.attach("sidebar-new-post-no-raster", {
      body: await newPost.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await expect(
      page.getByTestId("publication-list").getByText("Post rejected", { exact: true }),
    ).toBeVisible();
  });

  test("an editor sends two drafts in one step and the approver approves them all", async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const fixture = await reviewWorkspace(request, "Batch review E2E");
    await draft(request, fixture, "Spring launch teaser");
    await draft(request, fixture, "Behind the scenes photo set");

    await authenticatePage(page, fixture.ownerToken);
    await page.goto(`/publications?tab=drafts&workspace_id=${fixture.workspaceID}`);
    await page.getByRole("button", { name: "Select drafts", exact: true }).click();
    const checkboxes = page.getByRole("checkbox", { name: "Select post", exact: true });
    await expect(checkboxes).toHaveCount(2);
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await page.getByRole("button", { name: "Send to client", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Send to client" });
    await expect(dialog.getByText("Spring launch teaser")).toBeVisible();
    await expect(dialog.getByText("Behind the scenes photo set")).toBeVisible();
    // Owner decision: sending for approval carries no message to the client.
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Send 2 posts", exact: true }).click();
    await expect(page.getByText(/^Sent 2 posts to .+$/)).toBeVisible();
    await expect(dialog).toBeHidden();

    const approver = await approverPage(browser, testInfo, fixture.approver.token);
    await approver.goto(`/review?workspace_id=${fixture.workspaceID}`);
    await expect(approver.getByRole("heading", { level: 1, name: "Review" })).toBeVisible();
    await expect(inboxItem(approver, "Spring launch teaser")).toBeVisible();
    await expect(inboxItem(approver, "Behind the scenes photo set")).toBeVisible();
    await expect(inboxItem(approver, "Spring launch teaser")).toContainText(/Sent by .+ on /);
    await approver.getByRole("button", { name: "Approve all", exact: true }).click();
    const confirm = approver.getByRole("dialog", { name: "Approve all" });
    await expect(confirm).toContainText("Approve all 2 posts as they were sent?");
    await expect(approver.getByText("0 of 2 done", { exact: true })).toBeVisible();
    await confirm.getByRole("button", { name: "Approve all", exact: true }).click();
    await expect(approver.getByText(/^All done\./)).toBeVisible();
    await expect(inboxItem(approver, "Spring launch teaser")).toContainText("Approved");
    await approver.reload();
    await expect(approver.getByText("Nothing is waiting for your review.")).toBeVisible();
    await approver.context().close();

    await page.goto(`/publications?tab=approved&workspace_id=${fixture.workspaceID}`);
    await expect(
      page.getByTestId("publication-list").getByText("Client approved", { exact: true }),
    ).toHaveCount(2);
  });

  test("a long title leaves the remove action reachable on a phone", async ({ page, request }) => {
    const f = await reviewWorkspace(request, "Review on phone");
    const title = "Meet the makers behind the first collection of this season";
    await draft(request, f, title);
    await draft(request, f, "Studio tour");
    await authenticatePage(page, f.ownerToken);
    await page.goto("/publications?tab=drafts&workspace_id=" + f.workspaceID);
    await page.getByRole("button", { name: "Select drafts", exact: true }).click();
    const checks = page.getByRole("checkbox", { name: "Select post", exact: true });
    await expect(checks).toHaveCount(2);
    for (const check of await checks.all()) await check.check();
    await page.getByRole("button", { name: "Send to client", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Send to client" });
    const remove = dialog.getByRole("button", { name: "Remove " + title, exact: true });
    await expect(remove).toBeVisible();
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(dialog.getByText(title, { exact: true })).toBeInViewport({
      ratio: 1,
      timeout: 1800,
    });
    await expect(remove).toBeInViewport({ ratio: 1, timeout: 1800 });
    await remove.click();
    await expect(dialog.getByRole("button", { name: "Send 1 post", exact: true })).toBeEnabled();
  });

  test("one post goes to the only client, who sees the account alias", async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const fixture = await reviewWorkspace(request, "Single review E2E");
    execute(`UPDATE social_accounts SET alias='Acme Studio' WHERE id='${fixture.accountID}';`);
    const post = await draft(request, fixture, "Quarterly update");
    await setReviewOnly(request, fixture);

    await authenticatePage(page, fixture.ownerToken);
    await page.goto(`/publications/${post.id}?workspace_id=${fixture.workspaceID}`);
    // Teapot: the composer sends for approval from its action bar, and the dialog names the
    // client without showing e-mail addresses. The only client is preselected, so the send
    // button is ready without choosing one.
    await page.getByRole("button", { name: "Send for approval", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Send for approval", exact: true });
    // Upstream 9.31 names the only client instead of offering a select.
    await expect(dialog).toContainText("Send to");
    await expect(dialog).toContainText("Client 1");
    await expect(
      dialog.getByRole("button", { name: "Send for approval", exact: true }),
    ).toBeEnabled();
    await expect(dialog).not.toContainText(fixture.approver.email);
    await dialog.getByRole("button", { name: "Send for approval", exact: true }).click();
    await expect(page.getByText("Sent for approval", { exact: true }).first()).toBeVisible();
    await expect
      .poll(() => execute(`SELECT review_state FROM publications WHERE id='${post.id}';`))
      .toBe("pending");

    const approver = await approverPage(browser, testInfo, fixture.approver.token);
    await approver.goto(`/review?workspace_id=${fixture.workspaceID}`);
    const item = inboxItem(approver, "Quarterly update");
    await expect(item.getByRole("heading", { level: 3 })).toHaveText("Acme Studio · Bluesky");
    await expect(item).not.toContainText(`review-${fixture.accountID}`);
    await approver.context().close();
  });

  test("review-only access confines the approver to their review inbox", async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const fixture = await reviewWorkspace(request, "Review only E2E");
    const sent = await draft(request, fixture, "Post sent to the client");
    const hidden = await draft(request, fixture, "Private internal draft");
    await sendForReview(request, fixture, [sent]);

    await authenticatePage(page, fixture.ownerToken);
    await page.goto(`/settings?tab=general&workspace=${fixture.workspaceID}`);
    const toggle = page.getByRole("switch", { name: "Review-only approver access", exact: true });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await page.reload();
    await expect(toggle).toBeChecked();

    const approver = await approverPage(browser, testInfo, fixture.approver.token);
    await approver.goto("/");
    await expect(approver).toHaveURL(/\/review(\?|$)/);
    await expect(inboxItem(approver, "Post sent to the client")).toBeVisible();
    const navigation = approver.getByRole("navigation").first();
    await expect(
      approver.getByRole("link", { name: "Review, 1 waiting", exact: true }).first(),
    ).toBeVisible();
    for (const name of ["Media", "Accounts", "Inbox", "Automations"])
      await expect(navigation.getByRole("link", { name, exact: true })).toHaveCount(0);

    await approver.goto("/media");
    await expect(approver).toHaveURL(/\/review(\?|$)/);

    await approver.goto(`/publications/${hidden.id}?workspace_id=${fixture.workspaceID}`);
    await expect(approver.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(approver.getByText("Private internal draft")).toHaveCount(0);
    await approver.context().close();
  });

  test("a review-only approver opens the posts list and sees only their visible posts", async ({
    request,
    browser,
  }, testInfo) => {
    const fixture = await reviewWorkspace(request, "Approver posts list E2E");
    const sent = await draft(request, fixture, "Post sent to the client");
    await draft(request, fixture, "Private internal draft");
    await sendForReview(request, fixture, [sent]);
    await setReviewOnly(request, fixture);

    const approver = await approverPage(browser, testInfo, fixture.approver.token);
    const forbidden: string[] = [];
    approver.on("response", (response) => {
      if (response.status() === 403) forbidden.push(new URL(response.url()).pathname);
    });
    await approver.goto(`/publications?workspace_id=${fixture.workspaceID}`);
    await expect(approver.getByRole("heading", { level: 1, name: "Posts" })).toBeVisible();
    // The list renders within seconds; it must not wait on client groups the approver cannot read.
    await expect(approver.getByText("Post sent to the client")).toBeVisible({ timeout: 8_000 });
    await expect(approver.getByText("Private internal draft")).toHaveCount(0);
    // No client filter or remembered-client banner for a user without client groups.
    await expect(approver.getByRole("button", { name: /^Client:/ })).toHaveCount(0);
    await expect(approver.getByTestId("client-memory-banner")).toHaveCount(0);
    // Editor-only controls would answer 403 on click, so they are not offered.
    await expect(approver.getByRole("button", { name: "Select drafts", exact: true })).toHaveCount(
      0,
    );
    await expect(approver.getByRole("button", { name: "Send to client", exact: true })).toHaveCount(
      0,
    );
    await expect(approver.getByRole("link", { name: "Calendar", exact: true })).toHaveCount(0);
    await expect(
      approver.getByRole("button", { name: "Edit Post sent to the client", exact: true }),
    ).toHaveCount(0);
    await expect(
      approver.getByRole("button", { name: "View Post sent to the client", exact: true }),
    ).toBeVisible();
    expect(forbidden.filter((path) => path.includes("/user/preferences"))).toEqual([]);

    await approver
      .getByRole("button", { name: "View Post sent to the client", exact: true })
      .click();
    // Upstream 9.31 heads the post page with its state; the post itself is in the preview.
    await expect(
      approver
        .getByRole("region", { name: "Preview" })
        .getByText("Post sent to the client")
        .first(),
    ).toBeVisible();
    await expect(approver.getByRole("heading", { name: "Version history" })).toHaveCount(0);
    await expect(approver.getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(
      approver.getByRole("button", { name: "Awaiting client approval", exact: true }),
    ).toBeVisible();

    // Upstream 9.31: the client answers in the Review inbox.
    await approver.goto(`/review?workspace_id=${fixture.workspaceID}`);
    const item = inboxItem(approver, "Post sent to the client");
    await item.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(item).toContainText("Approved");
    expect(forbidden.filter((path) => /\/(events|team|accounts)$/.test(path))).toEqual([]);
    await approver.context().close();
  });

  test("an approver's requested changes reach the author in the composer", async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const fixture = await reviewWorkspace(request, "Request changes E2E");
    const post = await draft(request, fixture, "Holiday hours announcement");
    await sendForReview(request, fixture, [post]);
    await setReviewOnly(request, fixture);

    const approver = await approverPage(browser, testInfo, fixture.approver.token);
    await approver.goto(`/review?workspace_id=${fixture.workspaceID}`);
    // Upstream 9.31: the client answers in the Review inbox; the phone bottom navigation marks
    // Review as the current page.
    await approver.setViewportSize({ width: 320, height: 740 });
    const navigation = approver.locator('[data-slot="mobile-bottom-nav"]');
    await expect(navigation.locator('[aria-current="page"]')).toHaveText([/Review$/], {
      timeout: 2500,
    });
    const item = inboxItem(approver, "Holiday hours announcement");
    await item.getByRole("button", { name: "Ask for a change", exact: true }).click();
    const change = item.getByLabel("What would you like to change?");
    await expect(change).toBeFocused();
    await change.fill("Please add the Sunday opening time.");
    // Teapot: the item also holds the Komunikácia thread with its own Send.
    await change
      .locator("xpath=ancestor::form[1]")
      .getByRole("button", { name: "Send", exact: true })
      .click();
    await expect(item).toContainText("You asked for a change");
    await expect(item).toContainText("Please add the Sunday opening time.");
    await expect(approver.getByText(/^All done\./)).toBeVisible();
    // A client can revisit their decision from the same details link the list provides.
    const forbiddenDetailReads: string[] = [];
    approver.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path === `/api/v1/publications/${post.id}/events`) forbiddenDetailReads.push(path);
    });
    await approver.goto(`/publications?workspace_id=${fixture.workspaceID}`);
    await approver
      .getByRole("button", { name: "View Holiday hours announcement", exact: true })
      .click();
    await expect(
      approver
        .getByRole("region", { name: "Preview" })
        .getByText("Holiday hours announcement")
        .first(),
    ).toBeVisible();
    const state = approver.getByRole("button", { name: "Changes requested", exact: true });
    await expect(state).toBeVisible();
    expect(await state.evaluate((el) => getComputedStyle(el, "::before").opacity)).toBe("0");
    await expect(approver.getByText("Draft", { exact: true })).toHaveCount(0);
    await expect(approver.getByRole("heading", { name: "Destinations" })).toHaveCount(0);
    await expect(approver.getByRole("heading", { name: "Version history" })).toHaveCount(0);
    for (const width of [1440, 390, 320]) {
      await approver.setViewportSize({ width, height: 900 });
      if (width === 320) {
        await approver.emulateMedia({ colorScheme: "dark" });
        await expect
          .poll(() => state.evaluate((el) => Boolean(el.closest('[data-theme-scheme="dark"]'))))
          .toBe(true);
      }
      await expect(state).toBeVisible();
      await testInfo.attach(`review-detail-${width}`, {
        body: await approver.screenshot({ animations: "disabled" }),
        contentType: "image/png",
      });
    }
    await state.click();
    const dialog = approver.getByRole("dialog", { name: "Client review" });
    await expect(
      dialog
        .getByText("Please add the Sunday opening time.", { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    expect(forbiddenDetailReads).toEqual([]);
    await approver.context().close();

    await authenticatePage(page, fixture.ownerToken);
    await page.goto(`/publications/${post.id}?workspace_id=${fixture.workspaceID}`);
    await expect(page.getByText("Please add the Sunday opening time.")).toBeVisible();
    await expect(page.getByText("Changes requested", { exact: true }).first()).toBeVisible();
  });

  test("approve all skips a post edited after it was sent", async ({
    request,
    browser,
  }, testInfo) => {
    const fixture = await reviewWorkspace(request, "Changed after send E2E");
    const headers = { Authorization: `Bearer ${fixture.ownerToken}` };
    const image = await sharp({
      create: { width: 640, height: 360, channels: 3, background: "#376e63" },
    })
      .png()
      .toBuffer();
    const upload = await request.post("/api/v1/media/upload", {
      headers,
      multipart: {
        workspace_id: fixture.workspaceID,
        alt_text: "Green product shot",
        file: { name: "product.png", mimeType: "image/png", buffer: image },
      },
    });
    expect(upload.ok(), await upload.text()).toBe(true);
    const withImage = await draft(request, fixture, "New product photo", [
      (await upload.json()).id,
    ]);
    const textOnly = await draft(request, fixture, "Opening hours reminder");
    const edited = await draft(request, fixture, "Weekend sale details");
    await sendForReview(request, fixture, [withImage, textOnly, edited]);
    await setReviewOnly(request, fixture);

    const approver = await approverPage(browser, testInfo, fixture.approver.token);
    await approver.goto(`/review?workspace_id=${fixture.workspaceID}`);
    await expect(inboxItem(approver, "Weekend sale details")).toBeVisible();
    await expect(inboxItem(approver, "New product photo").getByRole("img").first()).toBeVisible();

    const sent = await (await request.get(`/api/v1/publications/${edited.id}`, { headers })).json();
    const change = await request.put(`/api/v1/publications/${edited.id}`, {
      headers,
      data: { expected_revision: sent.revision, source_text: "Weekend sale details, updated" },
    });
    expect(change.ok(), await change.text()).toBe(true);

    await approver.getByRole("button", { name: "Approve all", exact: true }).click();
    const confirm = approver.getByRole("dialog", { name: "Approve all" });
    await expect(confirm).toContainText("Approve all 3 posts as they were sent?");
    await confirm.getByRole("button", { name: "Approve all", exact: true }).click();
    const changed = inboxItem(approver, "Weekend sale details");
    await expect(changed).toContainText(
      "This post changed after it was sent. It needs to be sent again.",
    );
    await expect(changed.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    await expect(inboxItem(approver, "New product photo")).toContainText("Approved");
    await expect(inboxItem(approver, "Opening hours reminder")).toContainText("Approved");

    await approver.reload();
    await expect(approver.getByText("Nothing is waiting for your review.")).toBeVisible();
    await approver.context().close();
  });
});
