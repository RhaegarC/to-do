import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { signExportLink } from "../../shared/export";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createApp } from "../../worker/app";
import { uploadAttachment } from "../../worker/attachments/service";
import { createList } from "../../worker/lists/service";
import { createTask } from "../../worker/tasks/service";

type ExportBody = {
  user: { id: string };
  lists: Array<{ name: string }>;
  attachmentManifest: Array<{
    attachmentId: string;
    url: string;
    expiresAt: string;
  }>;
};

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Export Host User",
    preferred_username: "export-host@example.com",
    email: "export-host@example.com",
    ...overrides,
  };
}

function appFor(claims: EntraClaims) {
  return createApp({ verifyToken: async () => claims });
}

async function request(
  claims: EntraClaims,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer test-token");

  return appFor(claims).request(path, { ...init, headers }, env);
}

async function setupExport() {
  const ownerClaims = claims({ email: "export-request@example.com" });
  const owner = (await ensureUser(env.DB, ownerClaims)).user;
  const listResult = await createList(env.DB, owner.id, { name: "Export list" });
  expect(listResult.ok).toBe(true);
  if (!listResult.ok) {
    throw new Error("list_create_failed");
  }

  const taskResult = await createTask(env.DB, owner.id, listResult.list.id, {
    title: "Export task",
  });
  expect(taskResult.ok).toBe(true);
  if (!taskResult.ok) {
    throw new Error("task_create_failed");
  }

  const attachment = await uploadAttachment(
    env.DB,
    env.BUCKET,
    owner.id,
    taskResult.task.id,
    new File(["exported content"], "manifest.txt", { type: "text/plain" }),
  );
  expect(attachment.ok).toBe(true);
  if (!attachment.ok) {
    throw new Error("attachment_upload_failed");
  }

  return { owner, ownerClaims, attachment: attachment.attachment };
}

describe("export API", () => {
  it("exports JSON with expiring user-bound attachment links and rate-limits", async () => {
    const { owner, ownerClaims, attachment } = await setupExport();
    const exported = await request(ownerClaims, "/api/v1/me/export");

    expect(exported.status).toBe(200);
    expect(exported.headers.get("Content-Disposition")).toContain("todo-export-");

    const body = (await exported.json()) as ExportBody;
    expect(body.user.id).toBe(owner.id);
    expect(body.lists.map((list) => list.name)).toContain("Export list");
    expect(body.attachmentManifest).toHaveLength(1);
    expect(body.attachmentManifest[0]).toMatchObject({
      attachmentId: attachment.id,
      expiresAt: expect.any(String),
    });

    const manifest = body.attachmentManifest[0]!;
    const token = new URL(manifest.url, "https://example.com").searchParams.get("token");
    expect(token).toBeTruthy();

    const download = await request(ownerClaims, manifest.url);
    expect(download.status).toBe(200);
    expect(await download.text()).toBe("exported content");
    expect(download.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const second = await request(ownerClaims, "/api/v1/me/export");
    expect(second.status).toBe(429);
    expect(Number(second.headers.get("Retry-After"))).toBeGreaterThan(0);

    const anonymous = await createApp({ verifyToken: async () => ownerClaims }).request(
      "/api/v1/me/export",
      {},
      env,
    );
    expect(anonymous.status).toBe(401);

    const otherClaims = claims({ email: "export-other@example.com" });
    await ensureUser(env.DB, otherClaims);
    expect((await request(otherClaims, manifest.url)).status).toBe(403);

    const tampered = `${manifest.url}x`;
    expect((await request(ownerClaims, tampered)).status).toBe(403);

    const expiredToken = await signExportLink(
      "test-export-secret",
      owner.id,
      attachment.id,
      Date.now() - 1000,
    );
    expect(
      (
        await request(
          ownerClaims,
          `/api/v1/me/export/attachments/${encodeURIComponent(
            attachment.id,
          )}?token=${encodeURIComponent(expiredToken)}`,
        )
      ).status,
    ).toBe(403);
  });
});
