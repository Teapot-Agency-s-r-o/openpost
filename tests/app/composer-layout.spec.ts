import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { execute } from "./database";
import { authenticatePage, createWorkspace, registerUser } from "./helpers";

async function setup(request: Parameters<typeof registerUser>[0]) {
  const editorEmail = `layout-editor-${randomUUID()}@example.com`;
  const clientEmail = `layout-client-${randomUUID()}@example.com`;
  const owner = await registerUser(request, `layout-owner-${randomUUID()}@example.com`);
  const editor = await registerUser(request, editorEmail);
  await registerUser(request, clientEmail);
  const workspace = await createWorkspace(request, owner.token, "Layout");
  execute(`INSERT INTO workspace_members(workspace_id,user_id,role,status)
    SELECT '${workspace.id}',id,'editor','active' FROM users WHERE email = '${editorEmail}';
    INSERT INTO workspace_members(workspace_id,user_id,role,status)
    SELECT '${workspace.id}',id,'approver','active' FROM users WHERE email = '${clientEmail}';`);
  for (const platform of ["facebook", "instagram"]) {
    const id = randomUUID();
    execute(
      `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${id}','${workspace.id}','lay-${id}','${platform}','${id}','Teapot ${platform}','\\x00',true);`,
    );
  }
  return { editor, workspace };
}

const actionBar = (page: Page) => page.getByTestId("composer-action-bar");

async function expectBarInViewport(page: Page) {
  const bar = await actionBar(page).boundingBox();
  const viewport = page.viewportSize()!;
  expect(bar).not.toBeNull();
  // Visible and not pushed below the fold (the phone's bottom navigation sits under it).
  expect(bar!.y).toBeGreaterThanOrEqual(0);
  expect(bar!.y + bar!.height).toBeLessThanOrEqual(viewport.height + 1);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`numbered steps, three always-visible actions and a first comment at ${viewport.width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    const { editor, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    const steps = page.getByTestId("composer-step");
    await expect(steps).toHaveCount(6);
    expect(
      await steps.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-step"))),
    ).toEqual(["1", "2", "3", "4", "5", "6"]);
    await page.getByRole("textbox", { name: "Post text", exact: true }).fill("Hello from the form");

    // The bar shows the three finishing actions and stays on screen however far the form scrolls.
    const bar = actionBar(page);
    await expect(bar.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Send for approval", exact: true })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Schedule", exact: true })).toBeVisible();
    await expectBarInViewport(page);
    await page.getByRole("heading", { name: "When to publish" }).scrollIntoViewIfNeeded();
    await expectBarInViewport(page);
    await page.mouse.wheel(0, -4000);
    await expectBarInViewport(page);

    // Schedule is never locked by the approval flow, before or after a client is asked.
    await expect(bar.getByRole("button", { name: "Schedule", exact: true })).toBeEnabled();
    await bar.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    await bar.getByRole("button", { name: "Send for approval", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Client review" });
    await review.getByRole("button", { name: "Choose a client" }).click();
    await page.getByRole("option").first().click();
    await review.getByRole("button", { name: "Send to client", exact: true }).click();
    await expect(review.getByText("Awaiting client approval")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bar.getByRole("button", { name: "Schedule", exact: true })).toBeEnabled();
    await expect(bar).toContainText("Awaiting client approval");
  });

  test(`the preview follows the text, the first comment and the network at ${viewport.width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    const { editor, workspace } = await setup(request);
    await authenticatePage(page, editor.token);
    await page.goto(`/?workspace_id=${workspace.id}`);
    const narrow = viewport.width < 1120;
    const preview = narrow
      ? page.getByTestId("composer-compact-preview")
      : page.getByTestId("composer-side-preview");
    const text = page.getByRole("textbox", { name: "Post text", exact: true });
    await text.fill("First words");
    if (narrow) {
      await expect(preview).toBeHidden();
      await page.getByTestId("composer-phone-preview").click();
      await expect(page.getByTestId("composer-form")).toBeHidden();
      await expect(actionBar(page)).toBeVisible();
      await page.getByRole("tab", { name: "Edit", exact: true }).click();
      await expect(preview).toBeHidden();
    }
    await text.pressSequentially(" and more typing");
    await page.locator("#composer-first-comment").fill("#launch #teapot");
    if (narrow) await page.getByTestId("composer-phone-preview").click();
    await expect(preview).toBeVisible();
    // Live, with no page of its own: the preview already shows what was just typed.
    await expect(preview.getByText("First words and more typing").first()).toBeVisible();
    const tabs = preview.getByTestId("composer-preview-tab");
    await expect(tabs).toHaveText(["Instagram", "Facebook"]);
    await expect(tabs.first()).toHaveAttribute("data-state", "active");
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute("data-state", "active");
    await expect(preview.getByText("First words and more typing").first()).toBeVisible();
    // Facebook takes first comments on a text post; Instagram needs a photo first.
    await expect(preview.getByTestId("composer-preview-first-comment")).toContainText(
      "#launch #teapot",
    );
    if (!narrow) {
      // Side by side the preview keeps up with every key.
      await text.pressSequentially("!");
      await expect(preview.getByText("First words and more typing!").first()).toBeVisible();
    }
    await expectBarInViewport(page);
  });
}
