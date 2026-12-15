import { test } from "node:test";
import assert from "node:assert/strict";
import type { MemoryLesson, MemoryLessonTransition } from "../../services/api";
import {
  appliesToPaths,
  compactJson,
  evidenceSummary,
  flatFacts,
  groupByScope,
  historyEntries,
  lessonText,
  matchesSearch,
  matchesStatusView,
  scopeLabel,
  unusedReason,
} from "./lessonPresentation";

const revoke: MemoryLessonTransition = {
  transition_id: "t1",
  aggregate_type: "record",
  aggregate_id: "mem_seed_66487d15bf39b23f",
  from_status: "active",
  to_status: "revoked",
  actor_type: "reviewer",
  actor_id: "local-operator",
  reason_code: "local_sample_removed",
  explanation: "Local dev sample removed.",
  decision_refs: [],
  policy_version: "p",
  occurred_at: "2026-11-06T10:21:00.000Z",
  committed_at: "2026-11-06T10:21:00.000Z",
};

test("history reads as sentences, prefers the stored explanation, and drops the duplicate approval", () => {
  const approvedAt = "2026-12-07T17:26:21.580Z";
  const approval = {
    ...revoke,
    to_status: "active",
    actor_id: "svcprnd29076da941092ac",
    reason_code: "human_review_approved",
    explanation: "Approved by cisakoglou in the Pinata gateway",
    committed_at: approvedAt,
  };
  const entries = historyEntries([
    { ...revoke, transition_id: "c1", aggregate_type: "candidate", to_status: "pending_review", actor_type: "system", explanation: "" },
    { ...approval, transition_id: "c2", aggregate_type: "candidate" },
    { ...approval, transition_id: "r1", aggregate_type: "record" },
    { ...revoke, transition_id: "r2", explanation: "" },
  ]);
  assert.deepEqual(entries.map((e) => [e.id, e.sentence, e.note]), [
    ["c1", "Waiting for review automatically", "Local sample removed"],
    ["r1", "Activated", "Approved by cisakoglou in the Pinata gateway"],
    ["r2", "Revoked by local-operator", "Local sample removed"],
  ]);
});

test("scope labels prefer the readable repository slug", () => {
  assert.equal(
    scopeLabel({ type: "repository", repository_id: "github.com/adobecom/milo", display_slug: "adobecom/milo", provider_repository_id: "1" }),
    "adobecom/milo",
  );
  assert.equal(
    scopeLabel({ type: "repository", repository_id: "github.com/adobecom/milo", display_slug: null, provider_repository_id: null }),
    "github.com/adobecom/milo",
  );
  assert.equal(scopeLabel({ type: "harness", harness_id: "fiesta-code" }), "fiesta-code");
  assert.equal(scopeLabel({ type: "org" }), "Organization");
});

test("an active lesson on a served plane says nothing; others say why they are not used", () => {
  const planes = ["codebase", "harness"];
  assert.equal(unusedReason({ plane: "harness", current_status: "active" }, planes), null);
  assert.equal(unusedReason({ plane: "codebase", current_status: "stale" }, planes), "Not used in runs: out of date");
  assert.match(unusedReason({ plane: "org", current_status: "active" }, planes) ?? "", /organization lessons aren't supported/);
  assert.equal(unusedReason({ plane: "org", current_status: "active" }, null), null);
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
  assert.deepEqual(flatFacts({ strength: "reviewed", ref_count: 2 }), [["Strength", "reviewed"], ["Ref count", "2"]]);
  assert.equal(flatFacts({ paths: ["a"] }), null);
});

test("grouping keeps newest-first order and folds repeated summaries into one entry", () => {
  const lesson = (id: string, slug: string, summary: string, status = "active") =>
    ({
      record_id: id,
      current_status: status,
      scope: { type: "repository", repository_id: slug, display_slug: slug, provider_repository_id: null },
      version: { content: { summary } },
    }) as unknown as MemoryLesson;
  const groups = groupByScope([
    lesson("a", "milo", "Run lint"),
    lesson("b", "fiesta", "Run lint"),
    lesson("c", "milo", "Run lint"),
    lesson("d", "milo", "Run lint", "revoked"),
    lesson("e", "milo", "Ship css"),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.label, g.entries.map((e) => [e.lesson.record_id, e.duplicates.map((d) => d.record_id)])]),
    [
      ["milo", [["a", ["c"]], ["d", []], ["e", []]]],
      ["fiesta", [["b", []]]],
    ],
  );
});

test("status views, search, applies-to paths and evidence read without inventing values", () => {
  assert.equal(matchesStatusView({ current_status: "stale" }, "retired"), true);
  assert.equal(matchesStatusView({ current_status: "active" }, "retired"), false);
  const milo = {
    scope: { type: "repository", repository_id: "m", display_slug: "adobecom/milo", provider_repository_id: null },
    version: { content: { summary: "Ship CSS", details: null, rationale: "Gate fails" } },
  } as unknown as MemoryLesson;
  assert.equal(matchesSearch(milo, " gate "), true);
  assert.equal(matchesSearch(milo, "MILO"), true);
  assert.equal(matchesSearch(milo, "harness"), false);
  assert.deepEqual(appliesToPaths({ paths: ["a.js", 3] }), ["a.js"]);
  assert.deepEqual(appliesToPaths(null), []);
  assert.equal(evidenceSummary({ strength: "reviewed", ref_count: 1 }), "Reviewed · 1 source");
  assert.equal(evidenceSummary({}), null);
});
