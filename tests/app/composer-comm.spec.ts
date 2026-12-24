import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execute } from "./database";
import { addWorkspaceMember, authenticatePage, createWorkspace, registerUser } from "./helpers";

async function setup(request: APIRequestContext) {
  const owner = await registerUser(request, `comm-owner-${randomUUID()}@example.com`);
  const workspace = await createWorkspace(request, owner.token, "Comm");
  const editor = await addWorkspaceMember(
    request,
    owner.token,
    workspace.id,
    `comm-editor-${randomUUID()}@example.com`,
    "editor",
  );
  const clientEmail = `comm-client-${randomUUID()}@example.com`;
  const client = await addWorkspaceMember(
    request,
    owner.token,
    workspace.id,
    clientEmail,
    "approver",
  );
  for (const platform of ["facebook", "instagram"]) {
    const id = randomUUID();
    execute(
      `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${id}','${workspace.id}','comm-${id}','${platform}','${id}','Teapot ${platform}','\\x00',true);`,
    );
  }
  return { owner, editor, client, clientEmail, workspace };
}

const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
const toggle = (page: Page) => page.getByRole("switch", { name: "Add a first comment" });
const send = (page: Page) =>
  page
    .getByTestId("composer-action-bar")
    .getByRole("button", { name: "Send for approval", exact: true });

async function saveDraft(page: Page) {
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  await expect(page).toHaveURL(/\/publications\/[0-9a-f-]+/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

async function status(request: APIRequestContext, token: string, id: string) {
  const response = await request.get(`/api/v1/publications/${id}`, { headers: headers(token) });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

test.describe("first comment", () => {
  test("is off by default, appears with its switch, and reopens on when saved", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { editor, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Gingerbread is here");

    // Off by default: no field, one short explanation.
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
    await expect(page.locator("#composer-first-comment")).toHaveCount(0);
    await expect(page.getByText(/It is not a message to the client\./)).toBeVisible();
    const preview = page.getByTestId("composer-side-preview");
    await preview.getByTestId("composer-preview-tab").nth(1).click();
    await expect(preview.getByTestId("composer-preview-first-comment")).toHaveCount(0);

    // On: the field appears and the preview shows it.
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-checked", "true");
    await page.locator("#composer-first-comment").fill("#gingerbread #bakery");
    await expect(preview.getByTestId("composer-preview-first-comment")).toContainText(
      "#gingerbread #bakery",
    );
    const id = await saveDraft(page);

    // A saved first comment opens with the switch on.
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Post text", exact: true })).toContainText(
      "Gingerbread is here",
    );
    await expect(toggle(page)).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#composer-first-comment")).toHaveValue("#gingerbread #bakery");

    // Off asks first, because the text would be lost; cancelling keeps it.
    await toggle(page).click();
    const confirm = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(confirm.getByText("Remove the first comment?")).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("#composer-first-comment")).toHaveValue("#gingerbread #bakery");
    await toggle(page).click();
    await confirm.getByRole("button", { name: "Remove comment", exact: true }).click();
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
    await expect(page.locator("#composer-first-comment")).toHaveCount(0);
    await preview.getByTestId("composer-preview-tab").nth(1).click();
    await expect(preview.getByTestId("composer-preview-first-comment")).toHaveCount(0);
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    // The saved post no longer carries the first comment.
    expect(JSON.stringify(await status(request, editor.token, id))).not.toContain("#gingerbread");
    await page.reload();
    await expect(toggle(page)).toHaveAttribute("aria-checked", "false");
  });

  test("switching off an empty first comment needs no confirmation", async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { editor, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await toggle(page).click();
    await expect(page.locator("#composer-first-comment")).toBeVisible();
    await toggle(page).click();
    await expect(page.locator("#composer-first-comment")).toHaveCount(0);
    await expect(page.getByText("Remove the first comment?")).toHaveCount(0);
  });
});

test.describe("send for approval", () => {
  test("the dialog only picks the client, then confirms with a toast and a link", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { editor, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Undated draft");
    await send(page).click();
    const dialog = page.getByRole("dialog", { name: "Send for approval", exact: true });
    // No message to the client; the only client is already chosen.
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    // Upstream 9.31 names the only client instead of offering a select.
    await expect(dialog).toContainText("Client 1");
    await dialog.getByRole("button", { name: "Send for approval", exact: true }).click();
    await expect(dialog).toBeHidden();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Sent for approval" });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("To the client.");
    await expect(toast).not.toContainText("@");
    // It stays long enough to read, and can be dismissed.
    await page.waitForTimeout(6000);
    await expect(toast).toBeVisible();
    await expect(toast.getByRole("button", { name: "Close", exact: true })).toBeVisible();
    // No date, so the link leads to the posts waiting for approval.
    await toast.getByRole("button", { name: "Show in posts", exact: true }).click();
    await expect(page).toHaveURL(/\/publications\?tab=pending/);
  });

  test("a dated draft links to its day in the calendar", async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { editor, workspace, clientEmail } = await setup(request);
    execute(`UPDATE users SET display_name='Jana Kováčová' WHERE email='${clientEmail}';`);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Dated draft");
    await page.getByText("Schedule for a date and time", { exact: true }).first().click();
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    // The composer proposes a default slot a moment after the mode is chosen; wait for it so it
    // cannot overwrite the typed date.
    await expect(page.getByLabel("Date", { exact: true })).not.toHaveValue("");
    await expect(page.getByLabel("Time", { exact: true })).not.toHaveValue("");
    await page.getByLabel("Date", { exact: true }).fill(day);
    await page.getByLabel("Time", { exact: true }).fill("09:30");
    await expect(page.getByLabel("Date", { exact: true })).toHaveValue(day);
    await expect(page.getByLabel("Time", { exact: true })).toHaveValue("09:30");
    const id = await saveDraft(page);
    await send(page).click();
    await page
      .getByRole("dialog", { name: "Send for approval", exact: true })
      .getByRole("button", { name: "Send for approval", exact: true })
      .click();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Sent for approval" });
    await expect(toast).toContainText("To client Jana Kováčová (Comm).");
    await toast.getByRole("button", { name: "Show in calendar", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/calendar\\?date=${day}&highlight=${id}`));
  });

  test("a failed send shows a red error and the post stays a draft", async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { editor, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Will not be sent");
    await page.route("**/api/v1/publications/*/reviews", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 422, json: { detail: "The client has no email address." } })
        : route.continue(),
    );
    await send(page).click();
    const dialog = page.getByRole("dialog", { name: "Send for approval", exact: true });
    await dialog.getByRole("button", { name: "Send for approval", exact: true }).click();
    await expect(
      dialog.getByRole("alert").getByText("The client has no email address."),
    ).toBeVisible();
    await expect(page.getByText("Sent for approval", { exact: true })).toHaveCount(0);
    const [post] = await (
      await request.get(`/api/v1/publications?workspace_id=${workspace.id}`, {
        headers: headers(editor.token),
      })
    ).json();
    expect(post).toMatchObject({ status: "draft" });
    expect(post.review_state ?? "").toBe("");
  });
});

test.describe("communication", () => {
  test("the team and the client write to each other, and the client never sees internal notes", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { editor, client, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page
      .getByRole("textbox", { name: "Post text", exact: true })
      .fill("Talk about this post");
    // Unsaved post: nothing to write to yet.
    await page.getByTestId("composer-side-tab-comm").click();
    await expect(page.getByTestId("comm-unsaved")).toBeVisible();
    const id = await saveDraft(page);
    await page.getByTestId("composer-side-tab-comm").click();
    const panel = page.getByTestId("publication-communication");

    await panel.getByTestId("comm-tab-internal").click();
    await expect(panel.getByTestId("comm-hint")).toContainText("Only your colleagues");
    await panel.getByTestId("comm-input").fill("Check the price with Mirka first");
    await panel.getByTestId("comm-send").click();
    await expect(panel.getByTestId("comm-messages")).toContainText(
      "Check the price with Mirka first",
    );

    await send(page).click();
    await page
      .getByRole("dialog", { name: "Send for approval", exact: true })
      .getByRole("button", { name: "Send for approval", exact: true })
      .click();
    await expect(page.getByText("Sent for approval", { exact: true }).first()).toBeVisible();
    await panel.getByTestId("comm-tab-client").click();
    await expect(panel.getByTestId("comm-hint")).toContainText("They can see it");
    await panel.getByTestId("comm-input").fill("Hello, the draft is ready for you.");
    await panel.getByTestId("comm-send").click();
    await expect(panel.getByTestId("comm-messages")).toContainText("the draft is ready for you");

    // The client sees the team's message on their review page, but no internal tab or note.
    const clientPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await authenticatePage(clientPage, client.token);
    await clientPage.goto(new URL(`/review?workspace_id=${workspace.id}`, page.url()).href);
    const item = clientPage.getByRole("listitem").filter({ hasText: "Talk about this post" });
    const thread = item.getByTestId("publication-communication");
    await expect(thread).toContainText("the draft is ready for you");
    await expect(item.getByTestId("comm-tab-internal")).toHaveCount(0);
    await expect(clientPage.getByText("Check the price with Mirka first")).toHaveCount(0);
    await thread.getByTestId("comm-input").fill("Could you add the price?");
    await thread.getByTestId("comm-send").click();
    await expect(thread.getByTestId("comm-messages")).toContainText("Could you add the price?");

    // The API refuses the client the internal thread, and posts it never received.
    const internal = await request.get(`/api/v1/publications/${id}/messages?channel=internal`, {
      headers: headers(client.token),
    });
    expect(internal.status()).toBe(404);
    const write = await request.post(`/api/v1/publications/${id}/messages`, {
      headers: headers(client.token),
      data: { channel: "internal", body: "sneaky" },
    });
    expect(write.status()).toBe(404);

    // The team sees the client's reply, marked as the client's.
    await page.reload();
    await page.getByTestId("composer-side-tab-comm").click();
    await panel.getByTestId("comm-tab-client").click();
    await expect(panel.getByTestId("comm-messages")).toContainText("Could you add the price?");
    await expect(
      panel.getByTestId("comm-messages").locator('[data-from-client="true"]'),
    ).toHaveCount(1);

    // A change request with feedback becomes part of the same client thread.
    // Upstream 9.31: the client asks for a change in the Review inbox.
    await item.getByRole("button", { name: "Ask for a change", exact: true }).click();
    const change = item.getByLabel("What would you like to change?");
    await change.fill("Also add the opening hours.");
    await change
      .locator("xpath=ancestor::form[1]")
      .getByRole("button", { name: "Send", exact: true })
      .click();
    await expect(item).toContainText("You asked for a change");
    await clientPage.close();
    await page.reload();
    await page.getByTestId("composer-side-tab-comm").click();
    await panel.getByTestId("comm-tab-client").click();
    await expect(panel.getByTestId("comm-messages")).toContainText("Also add the opening hours.");
    // And the internal thread is still the team's own.
    await panel.getByTestId("comm-tab-internal").click();
    await expect(panel.getByTestId("comm-messages")).not.toContainText("opening hours");
    await expect(panel.getByTestId("comm-messages")).toContainText(
      "Check the price with Mirka first",
    );
  });

  test("on a phone Communication is a third tab", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { editor, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Phone post");
    await saveDraft(page);
    const tabs = page.getByTestId("composer-pane-switch").getByRole("tab");
    await expect(tabs).toHaveText(["Edit", "Preview", "Communication"]);
    await page.getByTestId("composer-phone-comm").click();
    await expect(page.getByTestId("composer-comm-pane")).toBeVisible();
    await expect(page.getByTestId("composer-form")).toBeHidden();
    await page.getByTestId("comm-tab-internal").click();
    await page.getByTestId("comm-input").fill("Phone note");
    await page.getByTestId("comm-send").click();
    await expect(page.getByTestId("comm-messages")).toContainText("Phone note");
  });
});
