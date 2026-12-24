import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { execute } from "./database";
import { addWorkspaceMember, authenticatePage, createWorkspace, registerUser } from "./helpers";

// A client who reads Slovak should meet no English on the review page, and should see
// the account's own name, not the technical identifier it is stored under.
test("the approver review page speaks Slovak and names the account for people", async ({
  browser,
  request,
}, testInfo) => {
  const owner = await registerUser(request, `sk-owner-${randomUUID()}@example.com`);
  const workspace = await createWorkspace(request, owner.token, "Slovak review");
  const accountID = randomUUID();
  execute(
    `INSERT INTO social_accounts (id,workspace_id,slug,platform,account_id,account_username,access_token_encrypted,is_active) VALUES ('${accountID}','${workspace.id}','instagram-agentura-teapot','bluesky','${accountID}','agentura.teapot','\\x00',true);`,
  );
  const approverEmail = `sk-approver-${randomUUID()}@example.com`;
  const approver = await addWorkspaceMember(
    request,
    owner.token,
    workspace.id,
    approverEmail,
    "approver",
  );
  // A review-only client cannot list the workspace's accounts, so the post itself has to
  // carry a readable account name.
  const reviewOnly = await request.patch(`/api/v1/workspaces/${workspace.id}/settings`, {
    headers: { Authorization: `Bearer ${owner.token}` },
    data: { approver_review_only: true },
  });
  expect(reviewOnly.ok(), await reviewOnly.text()).toBe(true);
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    locale: "sk-SK",
  });
  const page = await context.newPage();
  await authenticatePage(page, approver.token);
  await page.goto(`/review?workspace_id=${workspace.id}`);
  await expect(page.getByText("Nič nečaká na vaše schválenie.")).toBeVisible();

  const headers = { Authorization: `Bearer ${owner.token}` };
  const created = await request.post("/api/v1/publications", {
    headers,
    data: {
      workspace_id: workspace.id,
      title: "Jarná novinka",
      content_profile: "short_text",
      source_text: "Jarná novinka",
      social_account_ids: [accountID],
      media: [],
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const post = (await created.json()) as { id: string; revision: number };
  const sent = await request.post("/api/v1/publication-reviews", {
    headers,
    data: {
      workspace_id: workspace.id,
      reviewer_id: approver.userID,
      note: "",
      publications: [{ id: post.id, expected_revision: post.revision }],
    },
  });
  expect(sent.ok(), await sent.text()).toBe(true);

  await page.goto(`/review?workspace_id=${workspace.id}`);
  const item = page.getByRole("listitem").filter({ hasText: "Jarná novinka" });
  await expect(item.getByRole("button", { name: "Schváliť", exact: true })).toBeVisible();
  await expect(item.getByRole("button", { name: "Vyžiadať zmeny", exact: true })).toBeVisible();
  await expect(page.getByText("Schválením sa príspevky nezverejnia.")).toBeVisible();
  await expect(item).toContainText(/Od .+, /);
  // The account's own name, never the identifier it is stored under.
  await expect(item).toContainText("@agentura.teapot");
  await expect(item).not.toContainText("instagram-agentura-teapot");
  await expect(page.getByText("Approve all")).toHaveCount(0);
  await expect(page.getByText("Nothing is waiting")).toHaveCount(0);
  await context.close();
});
