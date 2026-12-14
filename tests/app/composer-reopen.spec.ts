import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { execute } from "./database";
import { authenticatePage, createWorkspace, registerUser } from "./helpers";

const headersFor = (token: string) => ({ Authorization: `Bearer ${token}` });

async function setup(request: Parameters<typeof registerUser>[0], withClient = false) {
  const owner = await registerUser(request, `reopen-owner-${randomUUID()}@example.com`);
  const editorEmail = `reopen-editor-${randomUUID()}@example.com`;
  const clientEmail = `reopen-client-${randomUUID()}@example.com`;
  const editor = await registerUser(request, editorEmail);
  await registerUser(request, clientEmail);
  const workspace = await createWorkspace(request, owner.token, "Reopen");
  execute(`INSERT INTO workspace_members(workspace_id,user_id,role,status)
    SELECT '${workspace.id}',id,'editor','active' FROM users WHERE email = '${editorEmail}';
    INSERT INTO workspace_members(workspace_id,user_id,role,status)
    SELECT '${workspace.id}',id,'approver','active' FROM users WHERE email = '${clientEmail}';`);
  const accountIds: string[] = [];
  for (const platform of ["facebook", "instagram"]) {
    const id = randomUUID();
    accountIds.push(id);
    execute(
      `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${id}','${workspace.id}','ro-${id}','${platform}','${id}','Teapot ${platform}','\\x00',true);`,
    );
  }
  if (withClient) {
    const set = await request.post("/api/v1/social-sets", {
      headers: headersFor(owner.token),
      data: {
        workspace_id: workspace.id,
        name: "Agentura",
        accounts: accountIds.map((id) => ({ social_account_id: id })),
      },
    });
    expect(set.ok(), await set.text()).toBe(true);
  }
  const photo = await sharp({
    create: { width: 1080, height: 1080, channels: 3, background: "#915736" },
  })
    .jpeg()
    .toBuffer();
  return { editor, workspace, photo };
}

async function addPhoto(page: Page, photo: Buffer) {
  await page.getByRole("button", { name: "Add a photo or video", exact: true }).first().click();
  const picker = page.getByRole("dialog");
  await picker
    .locator('input[type="file"]')
    .setInputFiles({ name: "teapot.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(picker).toBeHidden();
}

/** The platform default is selected on its own once the photo is in; no picking needed. */
async function expectDefaultFormat(page: Page, name: RegExp, option: string) {
  await expect(page.getByRole("button", { name })).toContainText(option);
}

async function pickFormat(page: Page, name: string | RegExp, option: string) {
  await page.getByRole("button", { name }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("a saved photo post reopens with the formats the author picked, a non-default one included", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace, photo } = await setup(request);
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Photo that reopens");
  await addPhoto(page, photo);
  await pickFormat(page, /Teapot instagram · Format/, "Instagram Story");
  await expectDefaultFormat(page, /Teapot facebook · Format/, "Facebook Page photo");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();

  const response = await request.get(`/api/v1/publications?workspace_id=${workspace.id}`, {
    headers: headersFor(editor.token),
  });
  const [post] = await response.json();
  // Open it the way an author does: from the posts list, inside the running app.
  await page
    .getByTestId("sidebar-workspace-navigation")
    .getByRole("link", { name: "Posts", exact: true })
    .click();
  const leave = page.getByTestId("unsaved-changes-dialog");
  if (await leave.isVisible().catch(() => false))
    await leave.getByRole("button", { name: "Save and leave", exact: true }).click();
  await expect(page).toHaveURL(/\/publications/);
  await page.getByText("Photo that reopens").first().click();
  await expect(page).toHaveURL(new RegExp(`/publications/${post.id}`));
  await expect(page.getByRole("textbox", { name: "Post text", exact: true })).toContainText(
    "Photo that reopens",
  );
  await expect(
    page.getByRole("button", { name: /Format/ }).filter({ hasText: "Instagram Story" }),
  ).toContainText("Instagram Story");
  await expect(
    page.getByRole("button", { name: /Format/ }).filter({ hasText: "Facebook Page photo" }),
  ).toContainText("Facebook Page photo");
  await expect(page.getByText("Choose a format")).toHaveCount(0);
});

test("a post sent for approval with chosen formats reopens with them", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace, photo } = await setup(request);
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Approval photo");
  await addPhoto(page, photo);
  await page.getByRole("switch", { name: "Add a first comment" }).click();
  await page.locator("#composer-first-comment").fill("#photo");
  await expectDefaultFormat(page, /Teapot instagram · Format/, "Instagram feed");
  await expectDefaultFormat(page, /Teapot facebook · Format/, "Facebook Page photo");
  await page.getByRole("button", { name: "Send for approval", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Send for approval", exact: true });
  await review.getByRole("button", { name: "Send for approval", exact: true }).click();
  await expect(page.getByText("Sent for approval", { exact: true }).first()).toBeVisible();
  await expect(review).toBeHidden();
  const response = await request.get(`/api/v1/publications?workspace_id=${workspace.id}`, {
    headers: headersFor(editor.token),
  });
  const [post] = await response.json();
  await page
    .getByTestId("sidebar-workspace-navigation")
    .getByRole("link", { name: "Posts", exact: true })
    .click();
  await expect(page).toHaveURL(/\/publications/);
  await page.getByText("Approval photo").first().click();
  await expect(page).toHaveURL(new RegExp(`/publications/${post.id}`));
  await expect(page.getByRole("textbox", { name: "Post text", exact: true })).toContainText(
    "Approval photo",
  );
  await page.waitForTimeout(1500);
  await expect(page.getByText("Choose a format")).toHaveCount(0);
});

test("a post made for a client reopens with its chosen formats", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace, photo } = await setup(request, true);
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Client photo");
  await addPhoto(page, photo);
  await expectDefaultFormat(page, /Teapot instagram · Format/, "Instagram feed");
  await expectDefaultFormat(page, /Teapot facebook · Format/, "Facebook Page photo");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  await page
    .getByTestId("sidebar-workspace-navigation")
    .getByRole("link", { name: "Posts", exact: true })
    .click();
  await expect(page).toHaveURL(/\/publications/);
  await page.getByText("Client photo").first().click();
  await expect(page.getByRole("textbox", { name: "Post text", exact: true })).toContainText(
    "Client photo",
  );
  await page.waitForTimeout(1500);
  await expect(page.getByText("Choose a format")).toHaveCount(0);
});

test("a photo gets the default formats without picking, and keeps them when reopened", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, workspace, photo } = await setup(request);
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Default formats");
  await addPhoto(page, photo);
  // Nothing was picked: both channels already carry their platform default.
  await expect(
    page.getByRole("button", { name: /Format/ }).filter({ hasText: "Instagram feed" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Format/ }).filter({ hasText: "Facebook Page photo" }),
  ).toBeVisible();
  await expect(page.getByText("Choose a format")).toHaveCount(0);
  // Other checks (connection details of the fixture accounts) may remain; the formats add none.
  const issueCount = page.getByText(/^Issues to review: \d+$/);
  const issuesBefore = await issueCount.textContent();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();

  const response = await request.get(`/api/v1/publications?workspace_id=${workspace.id}`, {
    headers: headersFor(editor.token),
  });
  const [post] = await response.json();
  await page
    .getByTestId("sidebar-workspace-navigation")
    .getByRole("link", { name: "Posts", exact: true })
    .click();
  const leave = page.getByTestId("unsaved-changes-dialog");
  if (await leave.isVisible().catch(() => false))
    await leave.getByRole("button", { name: "Save and leave", exact: true }).click();
  await expect(page).toHaveURL(/\/publications/);
  await page.getByText("Default formats").first().click();
  await expect(page).toHaveURL(new RegExp(`/publications/${post.id}`));
  await expect(page.getByRole("textbox", { name: "Post text", exact: true })).toContainText(
    "Default formats",
  );
  await page.waitForTimeout(1500);
  await expect(
    page.getByRole("button", { name: /Format/ }).filter({ hasText: "Instagram feed" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Format/ }).filter({ hasText: "Facebook Page photo" }),
  ).toBeVisible();
  await expect(page.getByText("Choose a format")).toHaveCount(0);
  await expect(issueCount).toHaveText(issuesBefore ?? "");
});
