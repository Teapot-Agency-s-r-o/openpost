import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { execute } from "./database";
import { addWorkspaceMember, authenticatePage, createWorkspace, registerUser } from "./helpers";

test("saves and sends the latest composer draft to a client before scheduling", async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const owner = await registerUser(request, `composer-review-owner-${randomUUID()}@example.com`);
  const clientEmail = `composer-review-client-${randomUUID()}@example.com`;
  const editorEmail = `composer-review-editor-${randomUUID()}@example.com`;
  const workspace = await createWorkspace(request, owner.token, "Composer review");
  const client = await addWorkspaceMember(
    request,
    owner.token,
    workspace.id,
    clientEmail,
    "approver",
  );
  const editor = await addWorkspaceMember(
    request,
    owner.token,
    workspace.id,
    editorEmail,
    "editor",
  );
  const accountId = randomUUID();
  // The 9.8.0 approver preview is drawn per destination, so the draft needs one.
  execute(
    `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${accountId}','${workspace.id}','composer-review','bluesky','${accountId}','brand.bsky.social','\\x00',true);`,
  );
  const headers = { Authorization: `Bearer ${owner.token}` };
  const writes: string[] = [];
  page.on("request", (outgoing) => {
    const path = new URL(outgoing.url()).pathname;
    if (outgoing.method() === "POST" && path.startsWith("/api/v1/publications")) writes.push(path);
  });
  let failCreate = true;
  await page.route("**/api/v1/publications", (route) =>
    route.request().method() === "POST" && failCreate
      ? route.fulfill({ status: 422, json: { detail: "Draft save unavailable for this test." } })
      : route.continue(),
  );
  await authenticatePage(page, editor.token);
  await page.goto(`/?workspace_id=${workspace.id}`);
  const composer = page.getByTestId("text-thread-composer-content");
  await composer
    .getByRole("textbox", { name: "Post text", exact: true })
    .fill("Review this new draft");
  await composer.getByRole("button", { name: "Send for approval", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Send for approval", exact: true });
  await expect(review.getByText(/Draft save unavailable for this test/)).toBeVisible();
  expect(writes).toEqual(["/api/v1/publications"]);
  failCreate = false;
  await review.getByRole("button", { name: "Try again", exact: true }).click();
  // The only client is already chosen.
  await expect(review.getByRole("button", { name: "Choose a client", exact: true })).toContainText(
    clientEmail,
  );
  const detailPath = new URL(page.url()).pathname.replace(
    "/publications/",
    "/api/v1/publications/",
  );
  await page.keyboard.press("Escape");
  const photoBytes = Array.from(
    await sharp({
      create: { width: 96, height: 96, channels: 3, background: "#81547f" },
    })
      .jpeg()
      .toBuffer(),
  );
  const uploadGate = Promise.withResolvers<void>();
  const uploadStarted = Promise.withResolvers<void>();
  await page.route(/\/api\/v1\/media\/upload(?:-session)?$/, async (route) => {
    uploadStarted.resolve();
    await uploadGate.promise;
    await route.continue();
  });
  const saveGate = Promise.withResolvers<void>();
  const saveStarted = Promise.withResolvers<void>();
  const heldDraftWrites: unknown[] = [];
  await page.route(`**${detailPath}`, async (route) => {
    if (route.request().method() === "PUT") {
      heldDraftWrites.push(route.request().postDataJSON());
      saveStarted.resolve();
      await saveGate.promise;
    }
    await route.continue();
  });
  const editorText = composer.getByRole("textbox", { name: "Post text", exact: true });
  await editorText.evaluate((node, bytes) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([Uint8Array.from(bytes)], "approval-photo.jpg", { type: "image/jpeg" }),
    );
    node.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }),
    );
  }, photoBytes);
  await uploadStarted.promise;
  const reviewAction = composer.getByRole("button", { name: "Send for approval", exact: true });
  await expect(reviewAction).toBeDisabled();
  uploadGate.resolve();
  await saveStarted.promise;
  await reviewAction.click();
  await expect(review.getByRole("button", { name: "Choose a client", exact: true })).toHaveCount(0);
  saveGate.resolve();

  await expect(review.getByRole("button", { name: "Choose a client", exact: true })).toContainText(
    clientEmail,
  );
  await review.getByRole("button", { name: "Send for approval", exact: true }).click();
  await expect(page.getByText("Sent for approval", { exact: true }).first()).toBeVisible();
  await expect(review).toBeHidden();
  expect(heldDraftWrites).toHaveLength(1);
  expect(writes).toEqual(["/api/v1/publications", "/api/v1/publications", `${detailPath}/reviews`]);
  const pending = await request.get(detailPath, { headers });
  expect(await pending.json()).toMatchObject({
    status: "draft",
    review_state: "pending",
    segments: [
      {
        body: "Review this new draft",
        media: [expect.objectContaining({ mime_type: "image/jpeg" })],
      },
    ],
  });

  const clientPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await authenticatePage(clientPage, client.token);
  await clientPage.goto(new URL(`/review?workspace_id=${workspace.id}`, page.url()).href);
  const item = clientPage.getByRole("listitem").filter({ hasText: "Review this new draft" });
  await item.getByRole("button", { name: "Approve this version", exact: true }).click();
  await expect(clientPage.getByText("Nothing is waiting for your review.")).toBeVisible();
  await clientPage.close();
  const approved = await request.get(detailPath, { headers });
  expect(await approved.json()).toMatchObject({ status: "draft", review_state: "approved" });
  await page.keyboard.press("Escape");
  await composer.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(page.getByTestId("schedule-dialog-shell")).toBeVisible();
  expect(writes.every((path) => !path.endsWith("/schedule") && !path.endsWith("/publish"))).toBe(
    true,
  );
});
