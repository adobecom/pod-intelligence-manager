import type {
  MemoryLesson,
  MemoryLessonPlane,
  MemoryLessonScope,
  MemoryLessonStatus,
  MemoryLessonTransition,
} from "../../services/api";

export const LESSON_REFRESH_INTERVAL_MS = 10_000;

export const LESSON_PLANES: MemoryLessonPlane[] = ["codebase", "harness"];

const PLANE_LABELS: Record<MemoryLessonPlane, string> = {
  codebase: "Codebase",
  harness: "Harness",
  org: "Organization",
};

const STATUS_LABELS: Record<MemoryLessonStatus, string> = {
  active: "Active",
  stale: "Out of date",
  superseded: "Replaced",
  revoked: "Revoked",
  expired: "Expired",
};

export type StatusTone = "positive" | "neutral" | "informative" | "negative";

const STATUS_TONES: Record<MemoryLessonStatus, StatusTone> = {
  active: "positive",
  stale: "neutral",
  superseded: "informative",
  revoked: "negative",
  expired: "neutral",
};

export function statusTone(status: MemoryLessonStatus): StatusTone {
  return STATUS_TONES[status] ?? "neutral";
}

export type StatusView = "active" | "retired" | "all";

/** "Retired" has no server-side equivalent, so it is applied on the client over an unfiltered list. */
export function matchesStatusView(lesson: Pick<MemoryLesson, "current_status">, view: StatusView): boolean {
  if (view === "all") return true;
  return view === "active" ? lesson.current_status === "active" : lesson.current_status !== "active";
}

export function planeLabel(plane: MemoryLessonPlane): string {
  return PLANE_LABELS[plane] ?? plane;
}

export function statusLabel(status: MemoryLessonStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function scopeLabel(scope: MemoryLessonScope): string {
  if (scope.type === "repository") return scope.display_slug ?? scope.repository_id ?? "Unknown repository";
  if (scope.type === "harness") return scope.harness_id ?? "Unknown harness";
  return "Organization";
}

export function humanizeCode(code: string): string {
  const words = code.replace(/[_-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : code;
}

/**
 * Only says something when a lesson will not be used, so the normal case stays quiet.
 * Based on stored status and the server-reported planes; an active lesson still passes
 * the server's trust checks before a run gets it.
 */
export function unusedReason(
  lesson: Pick<MemoryLesson, "plane" | "current_status">,
  contractPlanes: readonly string[] | null,
): string | null {
  if (contractPlanes && !contractPlanes.includes(lesson.plane)) {
    return `Not used in runs: ${planeLabel(lesson.plane).toLowerCase()} lessons aren't supported`;
  }
  if (lesson.current_status !== "active") {
    return `Not used in runs: ${statusLabel(lesson.current_status).toLowerCase()}`;
  }
  return null;
}

export function isTestData(lesson: Pick<MemoryLesson, "origin">): boolean {
  return lesson.origin.classification === "fixture_or_local_test";
}

const STATUS_VERBS: Record<string, string> = {
  received: "Proposed by a run",
  validating: "Checked",
  pending_review: "Waiting for review",
  rejected: "Rejected",
  active: "Activated",
  stale: "Marked out of date",
  superseded: "Replaced by a newer lesson",
  revoked: "Revoked",
  expired: "Expired",
};

export interface HistoryEntry {
  id: string;
  sentence: string;
  note: string;
  at: string;
}

/**
 * Plain-language history. An approval writes the same move twice (candidate and record):
 * the candidate copy is dropped when the record copy exists. A stored explanation names the
 * person better than the actor id, which is often a service token, so it wins when present.
 */
export function historyEntries(transitions: MemoryLessonTransition[]): HistoryEntry[] {
  const recordMoves = new Set(
    transitions.filter((t) => t.aggregate_type === "record").map((t) => `${t.to_status}@${t.committed_at}`),
  );
  return transitions
    .filter((t) => !(t.aggregate_type === "candidate" && recordMoves.has(`${t.to_status}@${t.committed_at}`)))
    .map((t) => {
      const verb = STATUS_VERBS[t.to_status] ?? `Moved to ${humanizeCode(t.to_status).toLowerCase()}`;
      const who = t.actor_type === "system" ? "automatically" : `by ${t.actor_id}`;
      return {
        id: t.transition_id,
        sentence: t.explanation ? verb : `${verb} ${who}`,
        note: t.explanation || humanizeCode(t.reason_code),
        at: t.committed_at,
      };
    });
}

export interface LessonText {
  summary: string | null;
  details: string | null;
  rationale: string | null;
}

export function lessonText(content: unknown): LessonText {
  const pick = (key: string): string | null => {
    if (!content || typeof content !== "object") return null;
    const value = (content as Record<string, unknown>)[key];
    return typeof value === "string" ? value : null;
  };
  return { summary: pick("summary"), details: pick("details"), rationale: pick("rationale") };
}

export function compactJson(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "object" && Object.keys(value as object).length === 0) return null;
  return JSON.stringify(value, null, 2);
}

/** A flat object of plain values reads better as label/value rows than as JSON. */
export function flatFacts(value: unknown): Array<[string, string]> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return null;
  if (!entries.every(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))) return null;
  return entries.map(([k, v]) => [humanizeCode(k), String(v)]);
}

export function matchesSearch(lesson: MemoryLesson, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const text = lessonText(lesson.version?.content);
  return [text.summary, text.details, text.rationale, scopeLabel(lesson.scope)]
    .some((field) => field?.toLowerCase().includes(q));
}

/** Paths a lesson is scoped to, read from its applicability; empty when it applies repository-wide. */
export function appliesToPaths(applicability: unknown): string[] {
  if (!applicability || typeof applicability !== "object") return [];
  const paths = (applicability as Record<string, unknown>).paths;
  return Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string") : [];
}

export function evidenceSummary(evidence: unknown): string | null {
  if (!evidence || typeof evidence !== "object") return null;
  const { strength, ref_count: refs } = evidence as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof strength === "string") parts.push(humanizeCode(strength));
  if (typeof refs === "number") parts.push(`${refs} ${refs === 1 ? "source" : "sources"}`);
  return parts.length ? parts.join(" · ") : null;
}

export interface LessonEntry {
  lesson: MemoryLesson;
  /** Older records with the same summary in the same scope, newest first. */
  duplicates: MemoryLesson[];
}

export interface LessonGroup {
  label: string;
  entries: LessonEntry[];
}

/**
 * Groups by repository or harness, keeping the server's newest-first order inside and across groups.
 * Records repeating an earlier summary in the same group fold into that entry, so repeated
 * proposals of one lesson read as one card.
 */
export function groupByScope(lessons: MemoryLesson[]): LessonGroup[] {
  const groups = new Map<string, LessonGroup>();
  const bySummary = new Map<string, LessonEntry>();
  for (const lesson of lessons) {
    const label = scopeLabel(lesson.scope);
    const group = groups.get(label) ?? { label, entries: [] };
    groups.set(label, group);
    const summary = lessonText(lesson.version?.content).summary;
    const key = summary ? `${label}\u0000${lesson.current_status}\u0000${summary}` : null;
    const existing = key ? bySummary.get(key) : undefined;
    if (existing) {
      existing.duplicates.push(lesson);
      continue;
    }
    const entry = { lesson, duplicates: [] };
    group.entries.push(entry);
    if (key) bySummary.set(key, entry);
  }
  return [...groups.values()];
}
