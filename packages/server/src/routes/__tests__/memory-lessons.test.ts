import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";

const { testDb } = vi.hoisted(() => {
  const { DatabaseSync } = require("node:sqlite");
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  return { testDb: database };
});

vi.mock("../../db/connection.js", () => ({
  default: testDb,
  withTransaction: (fn: () => unknown) => fn(),
  withImmediateTransaction: (fn: () => unknown) => fn(),
}));

import { createTables } from "../../db/schema.js";
import memoryLessonRoutes from "../memory-lessons.js";

const ORG = "org-lessons";
const OTHER_ORG = "org-lessons-other";
const USER = "user-lessons";
const PROJECT = "project-lessons";
const OTHER_PROJECT = "project-lessons-other";
const REPO_ROW = "repo-row-milo";
const T0 = "2026-11-04T10:00:00.000Z";

let app: FastifyInstance;
let asServiceToken = false;

function insertRecord(input: {
  recordId: string;
  orgId?: string;
  projectId?: string;
  plane: "codebase" | "harness" | "org";
  status: string;
  harnessId?: string | null;
  repositoryRowId?: string | null;
  updatedAt: string;
  provenance?: Record<string, unknown>;
}): void {
  const orgId = input.orgId ?? ORG;
  const projectId = input.projectId ?? PROJECT;
  testDb.prepare(
    `INSERT INTO memory_records
       (record_id, org_id, project_id, repository_row_id, harness_id, plane, kind,
        current_version, current_status, claim_key, valid_from, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'constraint', 1, ?, ?, ?, ?, ?)`,
  ).run(
    input.recordId,
    orgId,
    projectId,
    input.repositoryRowId ?? null,
    input.harnessId ?? null,
    input.plane,
    input.status,
    `claim:${input.recordId}`,
    T0,
    T0,
    input.updatedAt,
  );
  testDb.prepare(
    `INSERT INTO memory_record_versions
       (record_id, record_version, content_json, applicability_json, exceptions_json,
        compatibility_json, validation_json, evidence_json, evidence_summary_json,
        freshness_json, provenance_json, content_digest, recorded_at)
     VALUES (?, 1, ?, ?, '[]', '{}', '{}', '[]', ?, '{}', ?, ?, ?)`,
  ).run(
    input.recordId,
    JSON.stringify({
      summary: `Summary ${input.recordId}`,
      details: `Details ${input.recordId}`,
      rationale: `Rationale ${input.recordId}`,
    }),
    JSON.stringify({ paths: ["libs/blocks/"] }),
    JSON.stringify({ strength: "reviewed", ref_count: 1 }),
    JSON.stringify(input.provenance ?? { producer: "fiesta-code" }),
    `sha256:${input.recordId}`,
    T0,
  );
}

function insertTransition(input: {
  id: string;
  aggregateType: "record" | "candidate";
  aggregateId: string;
  from: string | null;
  to: string;
  actorType: string;
  actorId: string;
  reason: string;
  explanation: string;
  at: string;
}): void {
  testDb.prepare(
    `INSERT INTO memory_transitions
       (transition_id, org_id, project_id, aggregate_type, aggregate_id, from_status, to_status,
        actor_type, actor_id, reason_code, explanation, evidence_refs_json, decision_refs_json,
        policy_version, occurred_at, committed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 'policy-test', ?, ?)`,
  ).run(
    input.id,
    ORG,
    PROJECT,
    input.aggregateType,
    input.aggregateId,
    input.from,
    input.to,
    input.actorType,
    input.actorId,
    input.reason,
    input.explanation,
    input.at,
    input.at,
  );
}

beforeAll(async () => {
  createTables();
  testDb.prepare(
    `INSERT INTO users (user_id, ims_user_id, email, display_name, is_service, created_at, last_login_at)
     VALUES (?, NULL, 'lessons@example.test', 'Lessons', 0, ?, ?)`,
  ).run(USER, T0, T0);
  for (const org of [ORG, OTHER_ORG]) {
    testDb.prepare(
      `INSERT INTO orgs (org_id, slug, name, created_by_user_id, created_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(org, org, org, USER, T0);
  }
  for (const [projectId, orgId] of [[PROJECT, ORG], [OTHER_PROJECT, OTHER_ORG]]) {
    testDb.prepare(
      `INSERT INTO projects
         (project_id, name, description, created_at, anatomy_json, resources_json, org_id, created_by_user_id)
       VALUES (?, ?, NULL, ?, '{"internal":[],"external":[]}', '{}', ?, ?)`,
    ).run(projectId, projectId, T0, orgId, USER);
  }
  testDb.prepare(
    `INSERT INTO memory_repository_registry
       (repository_row_id, org_id, project_id, provider, provider_repository_id, repository_id,
        display_slug, valid_from, created_at, updated_at)
     VALUES (?, ?, ?, 'github', '472064898', 'github.com/adobecom/milo', 'adobecom/milo', ?, ?, ?)`,
  ).run(REPO_ROW, ORG, PROJECT, T0, T0, T0);

  insertRecord({
    recordId: "mem_seed_sample",
    plane: "codebase",
    status: "revoked",
    repositoryRowId: REPO_ROW,
    updatedAt: "2026-11-04T10:05:00.000Z",
    provenance: { producer: "pim-server-seed", extractor_version: "memory-seed-v1" },
  });
  insertTransition({
    id: "tr-seed-1",
    aggregateType: "record",
    aggregateId: "mem_seed_sample",
    from: null,
    to: "active",
    actorType: "system",
    actorId: "memory-seed-import",
    reason: "seed_fixture_imported",
    explanation: "Seed imported.",
    at: "2026-11-04T10:00:00.000Z",
  });
  insertTransition({
    id: "tr-seed-2",
    aggregateType: "record",
    aggregateId: "mem_seed_sample",
    from: "active",
    to: "revoked",
    actorType: "system",
    actorId: "local-operator",
    reason: "local_sample_removed",
    explanation: "Local dev: sample removed.",
    at: "2026-11-04T10:05:00.000Z",
  });

  insertRecord({
    recordId: "mem_eval",
    plane: "harness",
    status: "active",
    harnessId: "fiesta-code",
    updatedAt: "2026-11-04T11:00:00.000Z",
  });
  testDb.prepare(
    `INSERT INTO memory_run_receipts
       (receipt_id, org_id, project_id, producer_run_id, schema_major, request_digest, receipt_json,
        response_json, producer_harness_id, outcome_status, created_at)
     VALUES ('receipt-1', ?, ?, 'run-1', 'v2', 'digest', '{}', '{}', 'fiesta-code', 'completed', ?)`,
  ).run(ORG, PROJECT, T0);
  testDb.prepare(
    `INSERT INTO memory_candidates_v1
       (candidate_id, org_id, project_id, receipt_id, producer_harness_id, client_candidate_id,
        candidate_digest, candidate_json, plane, kind, current_status, aggregate_version,
        activation_requirement, blockers_json, active_record_id, active_record_version,
        created_at, updated_at)
     VALUES ('candidate_eval', ?, ?, 'receipt-1', 'fiesta-code', 'client-1', 'digest', '{}',
             'harness', 'constraint', 'active', 1, 'authorized_review', '[]', 'mem_eval', 1, ?, ?)`,
  ).run(ORG, PROJECT, T0, T0);
  insertTransition({
    id: "tr-eval-1",
    aggregateType: "candidate",
    aggregateId: "candidate_eval",
    from: null,
    to: "received",
    actorType: "system",
    actorId: "fiesta-code",
    reason: "candidate_received",
    explanation: "Received.",
    at: "2026-11-04T10:50:00.000Z",
  });
  insertTransition({
    id: "tr-eval-2",
    aggregateType: "record",
    aggregateId: "mem_eval",
    from: null,
    to: "active",
    actorType: "reviewer",
    actorId: "svcprn-reviewer",
    reason: "local_eval_review",
    explanation: "Approved for local eval.",
    at: "2026-11-04T11:00:00.000Z",
  });

  insertRecord({
    recordId: "mem_unmarked",
    plane: "harness",
    status: "stale",
    harnessId: "other-harness",
    updatedAt: "2026-11-04T09:00:00.000Z",
  });
  insertTransition({
    id: "tr-unmarked",
    aggregateType: "record",
    aggregateId: "mem_unmarked",
    from: null,
    to: "active",
    actorType: "reviewer",
    actorId: "svcprn-reviewer",
    reason: "authorized_review_approved",
    explanation: "Reviewed.",
    at: "2026-11-04T09:00:00.000Z",
  });

  insertRecord({ recordId: "mem_org", plane: "org", status: "active", updatedAt: "2026-11-04T08:00:00.000Z" });
  insertRecord({
    recordId: "mem_other_tenant",
    orgId: OTHER_ORG,
    projectId: OTHER_PROJECT,
    plane: "org",
    status: "active",
    updatedAt: "2026-11-04T12:00:00.000Z",
  });

  app = Fastify();
  app.addHook("onRequest", async (req: FastifyRequest) => {
    req.org = { org_id: ORG, slug: ORG, name: ORG, created_by_user_id: USER, created_at: T0 };
    if (asServiceToken) {
      req.auth = { kind: "service_token" } as FastifyRequest["auth"];
    }
  });
  await app.register(memoryLessonRoutes);
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

async function getLessons(query = "", projectId = PROJECT) {
  return app.inject({ method: "GET", url: `/api/projects/${projectId}/memory/lessons${query}` });
}

describe("GET /api/projects/:projectId/memory/lessons", () => {
  it("returns every stored lesson for the project, including revoked, newest first", async () => {
    const res = await getLessons();
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    const body = res.json();
    expect(body.lessons.map((l: { record_id: string }) => l.record_id)).toEqual([
      "mem_eval",
      "mem_seed_sample",
      "mem_unmarked",
      "mem_org",
    ]);
    expect(body.resources).toEqual([
      { plane: "codebase", id: "github.com/adobecom/milo", label: "github.com/adobecom/milo" },
      { plane: "harness", id: "fiesta-code", label: "fiesta-code" },
      { plane: "harness", id: "other-harness", label: "other-harness" },
    ]);
  });

  it("shows plane scope, stored content and the revocation transition for the seed sample", async () => {
    const body = (await getLessons()).json();
    const seed = body.lessons.find((l: { record_id: string }) => l.record_id === "mem_seed_sample");
    expect(seed.scope).toEqual({
      type: "repository",
      repository_id: "github.com/adobecom/milo",
      display_slug: "adobecom/milo",
      provider_repository_id: "472064898",
    });
    expect(seed.current_status).toBe("revoked");
    expect(seed.version.content).toEqual({
      summary: "Summary mem_seed_sample",
      details: "Details mem_seed_sample",
      rationale: "Rationale mem_seed_sample",
    });
    expect(seed.transitions.at(-1)).toMatchObject({
      from_status: "active",
      to_status: "revoked",
      actor_id: "local-operator",
      reason_code: "local_sample_removed",
    });
    expect(seed.origin.classification).toBe("fixture_or_local_test");
    expect(seed.origin.markers).toContain("actor=memory-seed-import");
    expect(seed.origin.markers).toContain("provenance.producer=pim-server-seed");

    const org = body.lessons.find((l: { record_id: string }) => l.record_id === "mem_org");
    expect(org.scope).toEqual({ type: "org" });
  });

  it("includes candidate transitions and flags local eval review, leaving unmarked review unmarked", async () => {
    const body = (await getLessons()).json();
    const evalLesson = body.lessons.find((l: { record_id: string }) => l.record_id === "mem_eval");
    expect(evalLesson.scope).toEqual({ type: "harness", harness_id: "fiesta-code" });
    expect(evalLesson.transitions.map((t: { transition_id: string }) => t.transition_id)).toEqual([
      "tr-eval-1",
      "tr-eval-2",
    ]);
    expect(evalLesson.origin).toEqual({
      classification: "fixture_or_local_test",
      markers: ["reason=local_eval_review"],
    });
    const unmarked = body.lessons.find((l: { record_id: string }) => l.record_id === "mem_unmarked");
    expect(unmarked.origin).toEqual({ classification: "unmarked", markers: [] });
  });

  it("filters by plane, status and repository or harness", async () => {
    const ids = async (query: string) =>
      (await getLessons(query)).json().lessons.map((l: { record_id: string }) => l.record_id);
    expect(await ids("?plane=harness")).toEqual(["mem_eval", "mem_unmarked"]);
    expect(await ids("?status=revoked")).toEqual(["mem_seed_sample"]);
    expect(await ids("?resource=github.com%2Fadobecom%2Fmilo")).toEqual(["mem_seed_sample"]);
    expect(await ids("?resource=fiesta-code&status=active")).toEqual(["mem_eval"]);
  });

  it("rejects invalid filters, other-org projects and service tokens", async () => {
    expect((await getLessons("?plane=bogus")).statusCode).toBe(400);
    expect((await getLessons("?status=pending")).statusCode).toBe(400);
    expect((await getLessons("", OTHER_PROJECT)).statusCode).toBe(404);
    asServiceToken = true;
    try {
      expect((await getLessons()).statusCode).toBe(403);
    } finally {
      asServiceToken = false;
    }
  });

  it("picks up newly stored lessons on the next request", async () => {
    insertRecord({
      recordId: "mem_new",
      plane: "harness",
      status: "active",
      harnessId: "fiesta-code",
      updatedAt: "2026-11-05T00:00:00.000Z",
    });
    const body = (await getLessons()).json();
    expect(body.lessons[0].record_id).toBe("mem_new");
  });
});
