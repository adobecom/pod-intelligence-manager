import type {
  MemoryLesson,
  MemoryLessonScope,
  MemoryLessonTransition,
} from "../../services/api";

export const LESSON_REFRESH_INTERVAL_MS = 10_000;

export function scopeLabel(scope: MemoryLessonScope): string {
  if (scope.type === "repository") return scope.repository_id ?? "(repository missing from registry)";
  if (scope.type === "harness") return scope.harness_id ?? "(harness id missing)";
  return "Org-wide";
}

export function originLabel(origin: MemoryLesson["origin"]): string {
  return origin.classification === "fixture_or_local_test"
    ? "Fixture / local test: not a human-reviewed production lesson"
    : "No fixture/test marker in stored provenance";
}

export function transitionSentence(t: MemoryLessonTransition): string {
  return `${t.to_status} by ${t.actor_id}: ${t.reason_code}`;
}

export function transitionMove(t: MemoryLessonTransition): string {
  return `${t.aggregate_type}: ${t.from_status ?? "(none)"} → ${t.to_status}`;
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

/**
 * Describes v2 retrieval exposure from stored status and the server-reported
 * contract planes only. It does not claim a record was actually retrieved, and
 * active records still pass the server's trust checks before being served.
 */
export function retrievalNote(
  lesson: Pick<MemoryLesson, "plane" | "current_status">,
  contractPlanes: readonly string[] | null,
): { eligible: boolean; text: string } {
  if (contractPlanes && !contractPlanes.includes(lesson.plane)) {
    return { eligible: false, text: `Not served by v2 search: plane "${lesson.plane}" is not in the v2 contract` };
  }
  if (lesson.current_status !== "active") {
    return { eligible: false, text: `Not served by v2 search: status is ${lesson.current_status}` };
  }
  return { eligible: true, text: "Status allows v2 search/retrieval (subject to server trust checks)" };
}

export type BadgeVariant = "positive" | "notice" | "negative" | "neutral" | "informative";

export function statusVariant(status: MemoryLesson["current_status"]): BadgeVariant {
  switch (status) {
    case "active":
      return "positive";
    case "stale":
      return "notice";
    case "revoked":
      return "negative";
    default:
      return "neutral";
  }
}
