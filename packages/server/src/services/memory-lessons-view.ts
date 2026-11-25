import db from "../db/connection.js";

export const LESSON_PLANES = ["codebase", "harness", "org"] as const;
export const LESSON_STATUSES = ["active", "stale", "superseded", "revoked", "expired"] as const;
export const LESSON_VIEW_LIMIT = 500;

export type LessonPlane = (typeof LESSON_PLANES)[number];
export type LessonStatus = (typeof LESSON_STATUSES)[number];

export interface LessonFilters {
  plane?: LessonPlane;
  status?: LessonStatus;
  resource?: string;
}

export type LessonScope =
  | { type: "repository"; repository_id: string | null; display_slug: string | null; provider_repository_id: string | null }
  | { type: "harness"; harness_id: string | null }
  | { type: "org" };

export interface LessonTransition {
  transition_id: string;
  aggregate_type: "candidate" | "record";
  aggregate_id: string;
  from_status: string | null;
  to_status: string;
  actor_type: string;
  actor_id: string;
  reason_code: string;
  explanation: string;
  decision_refs: unknown;
  policy_version: string;
  occurred_at: string;
  committed_at: string;
}

export interface LessonOrigin {
  classification: "fixture_or_local_test" | "unmarked";
  markers: string[];
}

export interface LessonView {
  record_id: string;
  org_id: string;
  project_id: string;
  plane: LessonPlane;
  kind: string;
  subtype: string | null;
  current_status: LessonStatus;
  current_version: number;
  claim_key: string;
  prompt_eligible: boolean;
  scope: LessonScope;
  valid_from: string;
  valid_until: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  version: {
    record_version: number;
    recorded_at: string;
    content_digest: string;
    content: unknown;
    applicability: unknown;
    evidence_summary: unknown;
    provenance: unknown;
  } | null;
  transitions: LessonTransition[];
  origin: LessonOrigin;
}

export interface LessonResourceOption {
  plane: "codebase" | "harness";
  id: string;
  label: string;
}

export interface LessonListResponse {
  org_id: string;
  project_id: string;
  lessons: LessonView[];
  resources: LessonResourceOption[];
  truncated: boolean;
  limit: number;
}

interface RecordRow {
  record_id: string;
  org_id: string;
  project_id: string;
  plane: LessonPlane;
  kind: string;
  current_status: LessonStatus;
  current_version: number;
  claim_key: string;
  prompt_eligible: number;
  harness_id: string | null;
  valid_from: string;
  valid_until: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  repository_id: string | null;
  display_slug: string | null;
  provider_repository_id: string | null;
  record_version: number | null;
  recorded_at: string | null;
  content_digest: string | null;
  content_json: string | null;
  applicability_json: string | null;
  evidence_summary_json: string | null;
  provenance_json: string | null;
  subtype: string | null;
}

interface TransitionRow {
  record_id: string;
  transition_id: string;
  aggregate_type: "candidate" | "record";
  aggregate_id: string;
  from_status: string | null;
  to_status: string;
  actor_type: string;
  actor_id: string;
  reason_code: string;
  explanation: string;
  decision_refs_json: string;
  policy_version: string;
  occurred_at: string;
  committed_at: string;
}

const FIXTURE_ACTOR_IDS = new Set(["memory-seed-import", "local-operator"]);
const FIXTURE_REASON_CODES = new Set(["seed_fixture_imported"]);
const FIXTURE_PRODUCERS = new Set(["pim-server-seed"]);

function parseStoredJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { unparseable_json: raw };
  }
}

function tableExists(name: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name),
  );
}

/**
 * Flags provenance that comes from seed fixtures or local drills/evals so the
 * UI never presents those lessons as production human review. Markers are
 * derived from stored values only; anything not matched stays "unmarked".
 */
export function classifyLessonOrigin(
  provenance: unknown,
  transitions: Array<Pick<LessonTransition, "actor_id" | "reason_code">>,
): LessonOrigin {
  const markers = new Set<string>();
  if (provenance && typeof provenance === "object") {
    const p = provenance as Record<string, unknown>;
    if (typeof p.producer === "string" && FIXTURE_PRODUCERS.has(p.producer)) {
      markers.add(`provenance.producer=${p.producer}`);
    }
    if (typeof p.extractor_version === "string" && p.extractor_version.startsWith("memory-seed")) {
      markers.add(`provenance.extractor_version=${p.extractor_version}`);
    }
  }
  for (const t of transitions) {
    if (FIXTURE_ACTOR_IDS.has(t.actor_id)) markers.add(`actor=${t.actor_id}`);
    if (FIXTURE_REASON_CODES.has(t.reason_code) || t.reason_code.startsWith("local_")) {
      markers.add(`reason=${t.reason_code}`);
    }
  }
  return {
    classification: markers.size > 0 ? "fixture_or_local_test" : "unmarked",
    markers: [...markers].sort(),
  };
}

export function projectBelongsToOrg(orgId: string, projectId: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM projects WHERE project_id = ? AND org_id = ?").get(projectId, orgId),
  );
}

export function listMemoryLessons(
  orgId: string,
  projectId: string,
  filters: LessonFilters = {},
): LessonListResponse {
  const hasFacets = tableExists("memory_v2_record_facets");
  const hasCandidates = tableExists("memory_candidates_v1");

  const where = ["r.org_id = ?", "r.project_id = ?"];
  const params: string[] = [orgId, projectId];
  if (filters.plane) {
    where.push("r.plane = ?");
    params.push(filters.plane);
  }
  if (filters.status) {
    where.push("r.current_status = ?");
    params.push(filters.status);
  }
  if (filters.resource) {
    where.push("(reg.repository_id = ? OR r.harness_id = ?)");
    params.push(filters.resource, filters.resource);
  }

  const rows = db.prepare(
    `SELECT r.record_id, r.org_id, r.project_id, r.plane, r.kind, r.current_status,
            r.current_version, r.claim_key, r.prompt_eligible, r.harness_id,
            r.valid_from, r.valid_until, r.expires_at, r.created_at, r.updated_at,
            reg.repository_id, reg.display_slug, reg.provider_repository_id,
            v.record_version, v.recorded_at, v.content_digest, v.content_json,
            v.applicability_json, v.evidence_summary_json, v.provenance_json,
            ${hasFacets ? "f.subtype" : "NULL"} AS subtype
       FROM memory_records r
       LEFT JOIN memory_repository_registry reg
         ON reg.repository_row_id = r.repository_row_id AND reg.org_id = r.org_id
       LEFT JOIN memory_record_versions v
         ON v.record_id = r.record_id AND v.record_version = r.current_version
       ${hasFacets
         ? `LEFT JOIN memory_v2_record_facets f
              ON f.record_id = r.record_id AND f.record_version = r.current_version
             AND f.org_id = r.org_id AND f.project_id = r.project_id`
         : ""}
      WHERE ${where.join(" AND ")}
      ORDER BY r.updated_at DESC, r.record_id
      LIMIT ?`,
  ).all(...params, LESSON_VIEW_LIMIT + 1) as unknown as RecordRow[];

  const truncated = rows.length > LESSON_VIEW_LIMIT;
  const visible = rows.slice(0, LESSON_VIEW_LIMIT);
  const transitionsByRecord = new Map<string, LessonTransition[]>();

  if (visible.length > 0) {
    const ids = visible.map((row) => row.record_id);
    const placeholders = ids.map(() => "?").join(",");
    const candidateUnion = hasCandidates
      ? `UNION ALL
         SELECT c.active_record_id AS record_id, t.*
           FROM memory_candidates_v1 c
           JOIN memory_transitions t
             ON t.aggregate_type = 'candidate' AND t.aggregate_id = c.candidate_id
            AND t.org_id = c.org_id AND t.project_id = c.project_id
          WHERE c.org_id = ? AND c.project_id = ? AND c.active_record_id IN (${placeholders})`
      : "";
    const transitionRows = db.prepare(
      `SELECT * FROM (
         SELECT t.aggregate_id AS record_id, t.*
           FROM memory_transitions t
          WHERE t.org_id = ? AND t.project_id = ? AND t.aggregate_type = 'record'
            AND t.aggregate_id IN (${placeholders})
         ${candidateUnion}
       )
       ORDER BY committed_at, occurred_at, transition_id`,
    ).all(
      orgId,
      projectId,
      ...ids,
      ...(hasCandidates ? [orgId, projectId, ...ids] : []),
    ) as unknown as TransitionRow[];
    for (const t of transitionRows) {
      const list = transitionsByRecord.get(t.record_id) ?? [];
      list.push({
        transition_id: t.transition_id,
        aggregate_type: t.aggregate_type,
        aggregate_id: t.aggregate_id,
        from_status: t.from_status,
        to_status: t.to_status,
        actor_type: t.actor_type,
        actor_id: t.actor_id,
        reason_code: t.reason_code,
        explanation: t.explanation,
        decision_refs: parseStoredJson(t.decision_refs_json),
        policy_version: t.policy_version,
        occurred_at: t.occurred_at,
        committed_at: t.committed_at,
      });
      transitionsByRecord.set(t.record_id, list);
    }
  }

  const lessons = visible.map((row): LessonView => {
    const transitions = transitionsByRecord.get(row.record_id) ?? [];
    const provenance = parseStoredJson(row.provenance_json);
    const scope: LessonScope = row.plane === "codebase"
      ? {
          type: "repository",
          repository_id: row.repository_id,
          display_slug: row.display_slug,
          provider_repository_id: row.provider_repository_id,
        }
      : row.plane === "harness"
        ? { type: "harness", harness_id: row.harness_id }
        : { type: "org" };
    return {
      record_id: row.record_id,
      org_id: row.org_id,
      project_id: row.project_id,
      plane: row.plane,
      kind: row.kind,
      subtype: row.subtype,
      current_status: row.current_status,
      current_version: row.current_version,
      claim_key: row.claim_key,
      prompt_eligible: row.prompt_eligible === 1,
      scope,
      valid_from: row.valid_from,
      valid_until: row.valid_until,
      expires_at: row.expires_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      version: row.record_version === null
        ? null
        : {
            record_version: row.record_version,
            recorded_at: row.recorded_at ?? "",
            content_digest: row.content_digest ?? "",
            content: parseStoredJson(row.content_json),
            applicability: parseStoredJson(row.applicability_json),
            evidence_summary: parseStoredJson(row.evidence_summary_json),
            provenance,
          },
      transitions,
      origin: classifyLessonOrigin(provenance, transitions),
    };
  });

  const resourceRows = db.prepare(
    `SELECT DISTINCT r.plane AS plane,
            COALESCE(reg.repository_id, r.harness_id) AS id,
            COALESCE(reg.repository_id, r.harness_id) AS label
       FROM memory_records r
       LEFT JOIN memory_repository_registry reg
         ON reg.repository_row_id = r.repository_row_id AND reg.org_id = r.org_id
      WHERE r.org_id = ? AND r.project_id = ? AND r.plane IN ('codebase','harness')
        AND COALESCE(reg.repository_id, r.harness_id) IS NOT NULL
      ORDER BY plane, label`,
  ).all(orgId, projectId) as unknown as LessonResourceOption[];

  return {
    org_id: orgId,
    project_id: projectId,
    lessons,
    resources: resourceRows,
    truncated,
    limit: LESSON_VIEW_LIMIT,
  };
}
