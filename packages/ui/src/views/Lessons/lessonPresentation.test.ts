import { test } from "node:test";
import assert from "node:assert/strict";
import type { MemoryLessonTransition } from "../../services/api";
import {
  compactJson,
  lessonText,
  originLabel,
  retrievalNote,
  scopeLabel,
  transitionMove,
  transitionSentence,
} from "./lessonPresentation";

const revoke: MemoryLessonTransition = {
  transition_id: "t1",
  aggregate_type: "record",
  aggregate_id: "mem_seed_66487d15bf39b23f",
  from_status: "active",
  to_status: "revoked",
  actor_type: "system",
  actor_id: "local-operator",
  reason_code: "local_sample_removed",
  explanation: "Local dev sample removed.",
  decision_refs: [],
  policy_version: "p",
  occurred_at: "2026-11-06T10:21:00.000Z",
  committed_at: "2026-11-06T10:21:00.000Z",
};

test("revocation reads as 'revoked by <actor>: <reason>'", () => {
  assert.equal(transitionSentence(revoke), "revoked by local-operator: local_sample_removed");
  assert.equal(transitionMove(revoke), "record: active → revoked");
  assert.equal(transitionMove({ ...revoke, from_status: null, to_status: "active" }), "record: (none) → active");
});

test("scope labels follow the plane", () => {
  assert.equal(
    scopeLabel({ type: "repository", repository_id: "github.com/adobecom/milo", display_slug: "adobecom/milo", provider_repository_id: "1" }),
    "github.com/adobecom/milo",
  );
  assert.equal(scopeLabel({ type: "harness", harness_id: "fiesta-code" }), "fiesta-code");
  assert.equal(scopeLabel({ type: "org" }), "Org-wide");
});

test("fixture/test origin is never labelled as human-reviewed", () => {
  const fixture = originLabel({ classification: "fixture_or_local_test", markers: ["reason=local_eval_review"] });
  assert.match(fixture, /not a human-reviewed/);
  assert.doesNotMatch(originLabel({ classification: "unmarked", markers: [] }), /human-reviewed/);
});

test("content text is read from stored JSON without inventing values", () => {
  assert.deepEqual(lessonText({ summary: "S", details: "D", rationale: 3 }), {
    summary: "S",
    details: "D",
    rationale: null,
  });
  assert.deepEqual(lessonText(null), { summary: null, details: null, rationale: null });
  assert.equal(compactJson({}), null);
  assert.equal(compactJson({ a: 1 }), '{\n  "a": 1\n}');
});

test("retrieval note uses stored status and server-reported planes only", () => {
  const planes = ["codebase", "harness"];
  assert.equal(retrievalNote({ plane: "harness", current_status: "active" }, planes).eligible, true);
  assert.match(retrievalNote({ plane: "codebase", current_status: "revoked" }, planes).text, /status is revoked/);
  assert.match(retrievalNote({ plane: "org", current_status: "active" }, planes).text, /not in the v2 contract/);
  assert.equal(retrievalNote({ plane: "org", current_status: "active" }, null).eligible, true);
});
