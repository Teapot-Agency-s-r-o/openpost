import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { execute } from "./database";
import { authenticatePage, createWorkspace, registerUser } from "./helpers";

const headersFor = (token: string) => ({ Authorization: `Bearer ${token}` });

async function setup(request: Parameters<typeof registerUser>[0]) {
  const owner = await registerUser(request, `draft-owner-${randomUUID()}@example.com`);
  const editorEmail = `draft-editor-${randomUUID()}@example.com`;
  const clientEmail = `draft-client-${randomUUID()}@example.com`;
  const editor = await registerUser(request, editorEmail);
  await registerUser(request, clientEmail);
  const workspace = await createWorkspace(request, owner.token, "Draft actions");
  execute(`INSERT INTO workspace_members(workspace_id,user_id,role,status)
    SELECT '${workspace.id}',id,'editor','active' FROM users WHERE email = '${editorEmail}';
    INSERT INTO workspace_members(workspace_id,user_id,role,status)
    SELECT '${workspace.id}',id,'approver','active' FROM users WHERE email = '${clientEmail}';`);
  const ids = { facebook: randomUUID(), instagram: randomUUID() };
  for (const [platform, id] of Object.entries(ids))
    execute(
      `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${id}','${workspace.id}','da-${id}','${platform}','${id}','Teapot ${platform}','\\x00',true);`,
    );
  const photo = await sharp({
    create: { width: 1080, height: 1080, channels: 3, background: "#915736" },
  })
    .jpeg()
    .toBuffer();
  return { editor, owner, workspace, ids, photo };
}

async function addPhoto(page: Page, photo: Buffer) {
  await page.getByRole("button", { name: "Add a photo or video", exact: true }).first().click();
  const picker = page.getByRole("dialog");
  await picker
    .locator('input[type="file"]')
    .setInputFiles({ name: "teapot.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(picker).toBeHidden();
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`editor saves a draft and sends it for approval without a schedule at ${viewport.width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    const { editor, workspace, photo } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page
      .getByRole("textbox", { name: "Post text", exact: true })
      .fill("Photo for both pages");
    await addPhoto(page, photo);
    const save = page.getByRole("button", { name: "Save draft", exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    await page.getByRole("button", { name: "Send for approval", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Send for approval", exact: true });
    await review.getByRole("button", { name: "Send for approval", exact: true }).click();
    await expect(page.getByText("Sent for approval", { exact: true }).first()).toBeVisible();
    await expect(review).toBeHidden();
    const drafts = await request.get(`/api/v1/publications?workspace_id=${workspace.id}`, {
      headers: headersFor(editor.token),
    });
    const [post] = await drafts.json();
    expect(post).toMatchObject({ status: "draft", review_state: "pending" });
    expect(post.scheduled_at ?? null).toBeNull();
  });
}

test("a photo that failed to upload does not block saving or leaving", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace, photo } = await setup(request);
  await page.route("**/api/v1/media/upload**", (route) =>
    route.fulfill({ status: 500, json: { detail: "Upload failed on the server." } }),
  );
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  const input = page.getByRole("textbox", { name: "Post text", exact: true });
  await input.fill("Photo that cannot upload");
  await input.evaluate((element, base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "phone.jpg", { type: "image/jpeg" }));
    element.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, photo.toString("base64"));
  await expect(page.getByText("Upload failed on the server.").first()).toBeVisible();
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  await input.fill("Photo that cannot upload, edited");
  await page
    .getByTestId("sidebar-workspace-navigation")
    .getByRole("link", { name: "Posts", exact: true })
    .click();
  const leave = page.getByTestId("unsaved-changes-dialog");
  await expect(leave.getByRole("button", { name: "Save and leave", exact: true })).toBeVisible();
  await leave.getByRole("button", { name: "Save and leave", exact: true }).click();
  await expect(page).toHaveURL(/\/publications/);
});

test("the Schedule dialog lists every problem that blocks scheduling", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace, photo } = await setup(request);
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Photo to schedule");
  await addPhoto(page, photo);
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  const dialog = page.getByTestId("schedule-dialog-shell");
  const list = dialog.getByTestId("schedule-blockers");
  await expect(list).toBeVisible();
  // Named problems with their destination, not a count; the missing date is one of them.
  await expect(list).toContainText("Teapot facebook · Facebook");
  await expect(list).toContainText("Teapot instagram · Instagram");
  await expect(list).toContainText("Select a date and time.");
  await expect(list).not.toContainText(/Fix \d+ issues/);
  const lines = (await list.locator("li").allInnerTexts()).map((line) => line.replace(/\s+/g, " "));
  expect(new Set(lines).size).toBe(lines.length);
  // Upstream 9.31: with blockers the dialog only plans the draft's date, and waits for one.
  await expect(
    dialog.getByRole("button", { name: "Save planned date", exact: true }),
  ).toBeDisabled();
  // Picking a problem takes the author to it and keeps what they wrote.
  await list.getByRole("button").first().click();
  await expect(dialog).toBeHidden();
});

test("a missing date is listed as a problem even when nothing else blocks scheduling", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace } = await setup(request);
  // The suite has no Instagram or Facebook app configured, so answer as a ready destination.
  await page.route("**/api/v1/capabilities/resolve", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const account of body.accounts ?? []) {
      account.issues = [];
      account.immediate_readiness = { state: "healthy", publishable: true };
      account.scheduled_readiness = { state: "healthy", publishable: true };
    }
    await route.fulfill({ response, json: body });
  });
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  await page
    .getByRole("textbox", { name: "Post text", exact: true })
    .fill("Text only, no date yet");
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  const dialog = page.getByTestId("schedule-dialog-shell");
  const list = dialog.getByTestId("schedule-blockers");
  await expect(list).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveText(["Select a date and time."]);
  await expect(dialog.getByRole("button", { name: "Schedule", exact: true })).toBeDisabled();
  // Picking a time clears the problem.
  await dialog.getByRole("button", { name: /^Tomorrow/ }).click();
  await expect(list).toBeHidden();
  await expect(dialog.getByRole("button", { name: "Schedule", exact: true })).toBeEnabled();
});

test("Send for approval asks which client only when there is more than one", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace } = await setup(request);
  const secondEmail = `draft-client-two-${randomUUID()}@example.com`;
  await registerUser(request, secondEmail);
  execute(`INSERT INTO workspace_members(workspace_id,user_id,role,status)
    SELECT '${workspace.id}',id,'approver','active' FROM users WHERE email = '${secondEmail}';`);
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  await page
    .getByRole("textbox", { name: "Post text", exact: true })
    .fill("Two clients to pick from");
  await page.getByRole("button", { name: "Send for approval", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Send for approval", exact: true });
  await expect(review.getByRole("button", { name: "Choose a client" })).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Send for approval", exact: true }),
  ).toBeDisabled();
});

test.describe("Slovak", () => {
  test.use({ locale: "sk-SK" });

  test("the Schedule dialog explains problems and the time field in Slovak", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { editor, workspace, photo } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    await page
      .getByRole("textbox", { name: "Text príspevku", exact: true })
      .fill("Fotka na naplánovanie");
    await page
      .getByRole("button", { name: "Pridať fotku alebo video", exact: true })
      .first()
      .click();
    const picker = page.getByRole("dialog");
    await picker
      .locator('input[type="file"]')
      .setInputFiles({ name: "teapot.jpg", mimeType: "image/jpeg", buffer: photo });
    await expect(picker).toBeHidden();
    await page.getByRole("button", { name: "Naplánovať", exact: true }).first().click();
    const dialog = page.getByTestId("schedule-dialog-shell");
    const list = dialog.getByTestId("schedule-blockers");
    // The platform default format is already chosen, so no format question is asked.
    await expect(list).not.toContainText("Vyberte, ako sa má obsah zverejniť");
    await expect(list).toContainText("Vyberte dátum a čas.");
    await expect(list).not.toContainText("Choose how");
    await expect(
      dialog.getByPlaceholder("Napíšte dátum a čas, napríklad 2026-12-24 09:00"),
    ).toBeVisible();
    await dialog.getByRole("textbox").first().fill("blabla");
    await dialog.getByRole("textbox").first().press("Enter");
    // Upstream 9.31 reads the time back in a live region instead of an alert.
    const readback = dialog.getByTestId("schedule-readback");
    await expect(readback).toContainText("Čas sa nepodarilo rozpoznať.");
    await expect(readback).not.toContainText("tomorrow");
  });
});
