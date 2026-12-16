import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";

const { testDb } = vi.hoisted(() => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  return { testDb: db };
});

vi.mock("../db/connection.js", () => ({
  default: testDb,
  withTransaction: (fn: () => unknown) => fn(),
}));

const { sendToUser } = vi.hoisted(() => ({ sendToUser: vi.fn() }));

vi.mock("../ws/index.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ws/index.js")>()),
  sendToUser,
}));

// Knowledge graph has side-effects at import; stub it
vi.mock("../services/knowledge-graph.js", () => ({
  initializeKnowledgeGraph: vi.fn(),
  refreshAnalysis: vi.fn(),
  getRelevantLearnings: vi.fn().mockReturnValue({ nodes: [], truncated: false, total_matching: 0, token_estimate: 0, edges: [] }),
  getPrecedents: vi.fn().mockReturnValue({ nodes: [] }),
}));

import { createTables } from "../db/schema.js";
import orgsRoutes from "../routes/orgs.js";
import { upsertUserByIms, type UserRecord } from "../services/users.js";
import { createOrg } from "../services/orgs.js";
import type { FastifyRequest } from "fastify";

/**
 * Build a Fastify app that authenticates as the user supplied in the
 * `X-Test-User-Email` header. This lets a single test exercise multiple
 * identities (inviter, invitee, unrelated user) without spinning up the
 * full IMS stack.
 */
function buildApp(): FastifyInstance {
  const app = Fastify();

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    reply.code(err.statusCode ?? 500).send({ error: err.message });
  });

  app.addHook("onRequest", async (req: FastifyRequest, reply) => {
    const email = req.headers["x-test-user-email"];
    if (typeof email !== "string" || !email) {
      reply.code(401).send({ error: "Missing X-Test-User-Email" });
      return;
    }
    const user = upsertUserByIms({ email, display_name: email });
    (req as FastifyRequest & { userRecord: UserRecord }).userRecord = user;
  });

  app.register(orgsRoutes);
  return app;
}

let app: FastifyInstance;
let ownerUserId: string;
let orgSlug: string;

beforeAll(async () => {
  createTables();
  app = buildApp();
  await app.ready();

  const owner = upsertUserByIms({ email: "owner@example.com", display_name: "Owner" });
  ownerUserId = owner.user_id;
  const org = createOrg({ slug: "acme", name: "Acme", creatorUserId: ownerUserId });
  orgSlug = org.slug;
});

afterAll(async () => {
  await app.close();
  testDb.close();
});

async function call(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  email: string,
  payload?: unknown,
) {
  const headers: Record<string, string> = { "x-test-user-email": email };
  if (payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    payload: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
}

beforeEach(() => {
  sendToUser.mockClear();
});

async function invite(email: string, role: "member" | "admin" = "member") {
  const res = await call("POST", `/api/orgs/${orgSlug}/invites`, "owner@example.com", { email, role });
  expect(res.statusCode).toBe(200);
  return res.json() as { invite_id: string; expires_at: string };
}

function expire(inviteId: string) {
  testDb
    .prepare("UPDATE org_invites SET expires_at = ? WHERE invite_id = ?")
    .run("2000-01-01T00:00:00.000Z", inviteId);
}

describe("Org members + invites", () => {
  let inviteId = "";

  it("owner can invite by email", async () => {
    const res = await call("POST", `/api/orgs/${orgSlug}/invites`, "owner@example.com", {
      email: "newbie@example.com",
      role: "member",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.email).toBe("newbie@example.com");
    expect(body.role).toBe("member");
    inviteId = body.invite_id;
  });

  it("non-member cannot list members", async () => {
    const res = await call("GET", `/api/orgs/${orgSlug}/members`, "stranger@example.com");
    expect(res.statusCode).toBe(403);
  });

  it("owner sees the pending invite in /members", async () => {
    const res = await call("GET", `/api/orgs/${orgSlug}/members`, "owner@example.com");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.invites).toHaveLength(1);
    expect(body.invites[0].email).toBe("newbie@example.com");
  });

  it("invitee sees the invite in /api/me", async () => {
    const res = await call("GET", "/api/me", "newbie@example.com");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.pending_invites).toHaveLength(1);
    expect(body.pending_invites[0].org_slug).toBe(orgSlug);
  });

  it("wrong email cannot accept someone else's invite", async () => {
    const res = await call("POST", `/api/orgs/accept/${inviteId}`, "stranger@example.com");
    expect(res.statusCode).toBe(403);
  });

  it("invitee accepts → becomes member", async () => {
    const res = await call("POST", `/api/orgs/accept/${inviteId}`, "newbie@example.com");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.role).toBe("member");

    const members = (await call("GET", `/api/orgs/${orgSlug}/members`, "owner@example.com")).json();
    expect(members.members).toHaveLength(2);
    expect(members.invites).toHaveLength(0);
  });

  it("member cannot invite others", async () => {
    const res = await call("POST", `/api/orgs/${orgSlug}/invites`, "newbie@example.com", {
      email: "another@example.com",
      role: "member",
    });
    expect(res.statusCode).toBe(403);
  });

  it("owner can promote member to admin", async () => {
    const newbieUser = upsertUserByIms({ email: "newbie@example.com" });
    const res = await call(
      "PATCH",
      `/api/orgs/${orgSlug}/members/${newbieUser.user_id}`,
      "owner@example.com",
      { role: "admin" },
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().role).toBe("admin");
  });

  it("promoted admin can now invite", async () => {
    const res = await call("POST", `/api/orgs/${orgSlug}/invites`, "newbie@example.com", {
      email: "third@example.com",
      role: "member",
    });
    expect(res.statusCode).toBe(200);
  });

  it("owner cannot be demoted when they're the last owner", async () => {
    const res = await call(
      "PATCH",
      `/api/orgs/${orgSlug}/members/${ownerUserId}`,
      "owner@example.com",
      { role: "member" },
    );
    expect(res.statusCode).toBe(400);
  });

  it("owner can remove a member", async () => {
    const newbieUser = upsertUserByIms({ email: "newbie@example.com" });
    const res = await call(
      "DELETE",
      `/api/orgs/${orgSlug}/members/${newbieUser.user_id}`,
      "owner@example.com",
    );
    expect(res.statusCode).toBe(200);

    const check = await call("GET", `/api/orgs/${orgSlug}/members`, "owner@example.com");
    const emails = check.json().members.map((m: { email: string }) => m.email);
    expect(emails).not.toContain("newbie@example.com");
  });

  it("owner can revoke a pending invite", async () => {
    const invite = (
      await call("POST", `/api/orgs/${orgSlug}/invites`, "owner@example.com", {
        email: "revoke-me@example.com",
        role: "member",
      })
    ).json();

    const res = await call(
      "DELETE",
      `/api/orgs/${orgSlug}/invites/${invite.invite_id}`,
      "owner@example.com",
    );
    expect(res.statusCode).toBe(200);

    const membersRes = await call("GET", `/api/orgs/${orgSlug}/members`, "owner@example.com");
    const emails = membersRes.json().invites.map((i: { email: string }) => i.email);
    expect(emails).not.toContain("revoke-me@example.com");
  });

  it("inviting the same email twice returns the same invite", async () => {
    upsertUserByIms({ email: "dedupe@example.com" });
    const first = (
      await call("POST", `/api/orgs/${orgSlug}/invites`, "owner@example.com", {
        email: "dedupe@example.com",
        role: "member",
      })
    ).json();
    const second = (
      await call("POST", `/api/orgs/${orgSlug}/invites`, "owner@example.com", {
        email: "dedupe@example.com",
        role: "member",
      })
    ).json();
    expect(second.invite_id).toBe(first.invite_id);
    expect(sendToUser).toHaveBeenCalledTimes(1);
  });
});

describe("Invite onboarding", () => {
  it("new invites expire after 14 days", async () => {
    const inv = await invite("ttl@example.com");
    const days = (Date.parse(inv.expires_at) - Date.now()) / 864e5;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
  });

  it("invitee can preview the invite before accepting", async () => {
    const inv = await invite("preview@example.com", "admin");
    const res = await call("GET", `/api/orgs/invites/${inv.invite_id}`, "preview@example.com");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      org_slug: orgSlug,
      org_name: "Acme",
      role: "admin",
      inviter_label: "Owner",
      status: "pending",
      current_role: null,
    });
  });

  it("preview for a different account returns a masked email hint", async () => {
    const inv = await invite("someone@example.com");
    const res = await call("GET", `/api/orgs/invites/${inv.invite_id}`, "stranger@example.com");
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "email_mismatch", invited_email: "s***@example.com" });
    expect(JSON.stringify(res.json())).not.toContain("Acme");
  });

  it("preview of an unknown invite returns 404", async () => {
    const res = await call("GET", "/api/orgs/invites/inv_missing", "stranger@example.com");
    expect(res.statusCode).toBe(404);
  });

  it("invitee can decline; the invite disappears and cannot be accepted", async () => {
    const inv = await invite("decline@example.com");
    const res = await call("POST", `/api/orgs/invites/${inv.invite_id}/decline`, "decline@example.com");
    expect(res.statusCode).toBe(200);

    const me = (await call("GET", "/api/me", "decline@example.com")).json();
    expect(me.pending_invites).toHaveLength(0);
    const members = (await call("GET", `/api/orgs/${orgSlug}/members`, "owner@example.com")).json();
    expect(members.invites.map((i: { email: string }) => i.email)).not.toContain("decline@example.com");

    const accept = await call("POST", `/api/orgs/accept/${inv.invite_id}`, "decline@example.com");
    expect(accept.statusCode).toBe(410);
    expect(accept.json().code).toBe("declined");
  });

  it("only the invitee can decline", async () => {
    const inv = await invite("keep@example.com");
    const res = await call("POST", `/api/orgs/invites/${inv.invite_id}/decline`, "stranger@example.com");
    expect(res.statusCode).toBe(403);
    expect((await call("GET", "/api/me", "keep@example.com")).json().pending_invites).toHaveLength(1);
  });

  it("expired invites cannot be accepted and are hidden from the invitee", async () => {
    const inv = await invite("late@example.com");
    expire(inv.invite_id);

    const accept = await call("POST", `/api/orgs/accept/${inv.invite_id}`, "late@example.com");
    expect(accept.statusCode).toBe(410);
    expect(accept.json().code).toBe("expired");
    expect((await call("GET", "/api/me", "late@example.com")).json().pending_invites).toHaveLength(0);

    const members = (await call("GET", `/api/orgs/${orgSlug}/members`, "owner@example.com")).json();
    const listed = members.invites.find((i: { invite_id: string }) => i.invite_id === inv.invite_id);
    expect(listed.status).toBe("expired");
  });

  it("re-inviting an expired invite renews it and notifies again", async () => {
    const user = upsertUserByIms({ email: "renew@example.com" });
    const inv = await invite("renew@example.com");
    expire(inv.invite_id);
    sendToUser.mockClear();

    const again = await invite("renew@example.com");
    expect(again.invite_id).toBe(inv.invite_id);
    expect(Date.parse(again.expires_at)).toBeGreaterThan(Date.now());
    expect(sendToUser).toHaveBeenCalledWith(user.user_id, { type: "invites_changed" });
  });

  it("admin can resend an invite, renewing its expiry", async () => {
    const user = upsertUserByIms({ email: "resend@example.com" });
    const inv = await invite("resend@example.com");
    expire(inv.invite_id);
    sendToUser.mockClear();

    const res = await call(
      "POST",
      `/api/orgs/${orgSlug}/invites/${inv.invite_id}/resend`,
      "owner@example.com",
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("pending");
    expect(sendToUser).toHaveBeenCalledWith(user.user_id, { type: "invites_changed" });

    const accept = await call("POST", `/api/orgs/accept/${inv.invite_id}`, "resend@example.com");
    expect(accept.statusCode).toBe(200);
    expect(accept.json().org_slug).toBe(orgSlug);
  });

  it("non-admins cannot resend invites", async () => {
    const inv = await invite("resend-denied@example.com");
    const res = await call(
      "POST",
      `/api/orgs/${orgSlug}/invites/${inv.invite_id}/resend`,
      "stranger@example.com",
    );
    expect(res.statusCode).toBe(403);
  });

  it("accepting an invite never changes an existing member's role", async () => {
    const promoted = await invite("existing@example.com", "admin");
    await call("POST", `/api/orgs/accept/${promoted.invite_id}`, "existing@example.com");

    // A second invite can exist if it was created before the first acceptance.
    const user = upsertUserByIms({ email: "existing@example.com" });
    testDb
      .prepare(
        `INSERT INTO org_invites (invite_id, org_id, email, role, invited_by_user_id, created_at, expires_at)
         SELECT 'inv_stale', org_id, 'existing@example.com', 'member', ?, ?, ? FROM orgs WHERE slug = ?`,
      )
      .run(ownerUserId, new Date().toISOString(), new Date(Date.now() + 864e5).toISOString(), orgSlug);

    const preview = (await call("GET", "/api/orgs/invites/inv_stale", "existing@example.com")).json();
    expect(preview.current_role).toBe("admin");
    const accept = await call("POST", "/api/orgs/accept/inv_stale", "existing@example.com");
    expect(accept.statusCode).toBe(200);
    expect(accept.json().role).toBe("admin");
    expect(user.user_id).toBe(accept.json().user_id);
  });

  it("accepting twice returns 409 instead of a generic error", async () => {
    const inv = await invite("twice@example.com");
    expect((await call("POST", `/api/orgs/accept/${inv.invite_id}`, "twice@example.com")).statusCode).toBe(200);
    const second = await call("POST", `/api/orgs/accept/${inv.invite_id}`, "twice@example.com");
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe("accepted");
  });

  it("notifies an existing invitee account when invites change", async () => {
    const user = upsertUserByIms({ email: "live@example.com" });
    const inv = await invite("live@example.com");
    expect(sendToUser).toHaveBeenCalledWith(user.user_id, { type: "invites_changed" });

    sendToUser.mockClear();
    await call("DELETE", `/api/orgs/${orgSlug}/invites/${inv.invite_id}`, "owner@example.com");
    expect(sendToUser).toHaveBeenCalledWith(user.user_id, { type: "invites_changed" });
  });

  it("does not notify when the invitee has no account yet", async () => {
    await invite("no-account-yet@example.com");
    expect(sendToUser).not.toHaveBeenCalled();
  });

  it("rejects org slugs that collide with invite routes", async () => {
    for (const slug of ["accept", "invites"]) {
      const res = await call("POST", "/api/orgs", "owner@example.com", { slug, name: slug });
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(res.statusCode).toBeLessThan(500);
    }
  });
});
