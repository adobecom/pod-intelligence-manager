import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Badge,
  Button,
  Content,
  Heading,
  InlineAlert,
  Picker,
  PickerItem,
  ProgressCircle,
  Text,
} from "@react-spectrum/s2";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { getMemoryV2ContractInfo } from "../../services/api";
import type {
  MemoryLesson,
  MemoryV2ContractInfo,
  MemoryLessonFilters,
  MemoryLessonPlane,
  MemoryLessonStatus,
} from "../../services/api";
import { useMemoryLessons } from "../../hooks/useMemoryLessons";
import {
  LESSON_REFRESH_INTERVAL_MS,
  compactJson,
  lessonText,
  originLabel,
  retrievalNote,
  scopeLabel,
  statusVariant,
  transitionMove,
  transitionSentence,
} from "./lessonPresentation";

const column = style({ display: "flex", flexDirection: "column", gap: 20 });
const headerRow = style({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 });
const filterRow = style({ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" });
const listColumn = style({ display: "flex", flexDirection: "column", gap: 12 });
const card = style({
  backgroundColor: "layer-1",
  padding: 16,
  borderRadius: "default",
  borderWidth: 1,
  borderStyle: "solid",
  borderColor: "gray-300",
  display: "flex",
  flexDirection: "column",
  gap: 8,
});
const badgeRow = style({ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" });
const subdued = style({ color: "neutral-subdued", font: "detail" });
const code = style({ fontFamily: "code", font: "code-sm" });
const sectionLabel = style({ font: "title-sm" });
const transitionList = style({ display: "flex", flexDirection: "column", gap: 8, paddingStart: 12 });

const PLANES: MemoryLessonPlane[] = ["codebase", "harness", "org"];
const STATUSES: MemoryLessonStatus[] = ["active", "stale", "superseded", "revoked", "expired"];

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  const json = compactJson(value);
  if (!json) return null;
  return (
    <details>
      <summary className={subdued}>{label}</summary>
      <pre className={code} style={{ whiteSpace: "pre-wrap", margin: 0 }}>{json}</pre>
    </details>
  );
}

function LessonCard({ lesson, contractPlanes }: { lesson: MemoryLesson; contractPlanes: string[] | null }) {
  const retrieval = retrievalNote(lesson, contractPlanes);
  const text = lessonText(lesson.version?.content);
  const isFixture = lesson.origin.classification === "fixture_or_local_test";
  return (
    <article className={card} data-testid="memory-lesson" data-record-id={lesson.record_id}>
      <div className={badgeRow}>
        <Badge variant="informative">Plane: {lesson.plane}</Badge>
        <Badge variant={statusVariant(lesson.current_status)}>Status: {lesson.current_status}</Badge>
        <Badge variant={retrieval.eligible ? "positive" : "neutral"}>{retrieval.text}</Badge>
        <Badge variant="neutral">{lesson.kind}{lesson.subtype ? ` / ${lesson.subtype}` : ""}</Badge>
        <Badge variant={isFixture ? "notice" : "neutral"}>{originLabel(lesson.origin)}</Badge>
      </div>
      <Text styles={style({ font: "title" })}>{text.summary ?? "(no summary in stored content)"}</Text>
      <span className={subdued}>
        {lesson.plane === "codebase" ? "Repository" : lesson.plane === "harness" ? "Harness" : "Scope"}:{" "}
        <span className={code}>{scopeLabel(lesson.scope)}</span>
        {" · "}record <span className={code}>{lesson.record_id}</span>
        {" · "}v{lesson.current_version}
        {" · "}org <span className={code}>{lesson.org_id}</span>
        {" · "}project <span className={code}>{lesson.project_id}</span>
        {" · "}updated {lesson.updated_at}
      </span>
      {isFixture && lesson.origin.markers.length > 0 && (
        <span className={subdued}>Origin markers: {lesson.origin.markers.join(", ")}</span>
      )}
      {text.details && (
        <div>
          <span className={sectionLabel}>Details</span>
          <Text UNSAFE_style={{ display: "block", whiteSpace: "pre-wrap" }}>{text.details}</Text>
        </div>
      )}
      {text.rationale && (
        <div>
          <span className={sectionLabel}>Rationale</span>
          <Text UNSAFE_style={{ display: "block", whiteSpace: "pre-wrap" }}>{text.rationale}</Text>
        </div>
      )}
      {!lesson.version && (
        <InlineAlert variant="notice">
          <Content>Current version {lesson.current_version} has no stored version row.</Content>
        </InlineAlert>
      )}
      <JsonBlock label="Applicability (stored)" value={lesson.version?.applicability} />
      <JsonBlock label="Evidence summary (stored)" value={lesson.version?.evidence_summary} />
      <JsonBlock label="Provenance (stored)" value={lesson.version?.provenance} />
      <JsonBlock label="Full content (stored)" value={lesson.version?.content} />
      <div>
        <span className={sectionLabel}>History ({lesson.transitions.length})</span>
        <div className={transitionList}>
          {lesson.transitions.length === 0 && <span className={subdued}>No transitions stored.</span>}
          {lesson.transitions.map((t) => (
            <div key={t.transition_id} data-testid="memory-lesson-transition">
              <Text UNSAFE_style={{ display: "block" }}>{transitionSentence(t)}</Text>
              <span className={subdued}>
                {transitionMove(t)} · actor type {t.actor_type} · {t.committed_at}
                {t.explanation ? ` · ${t.explanation}` : ""}
              </span>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

export function Lessons() {
  const { projectId } = useParams<{ projectId: string }>();
  const [plane, setPlane] = useState("all");
  const [status, setStatus] = useState("all");
  const [resource, setResource] = useState("all");
  const filters: MemoryLessonFilters = {
    ...(plane !== "all" ? { plane: plane as MemoryLessonPlane } : {}),
    ...(status !== "all" ? { status: status as MemoryLessonStatus } : {}),
    ...(resource !== "all" ? { resource } : {}),
  };
  const { data, error, loading, lastLoadedAt, refresh } = useMemoryLessons(
    projectId,
    filters,
    LESSON_REFRESH_INTERVAL_MS,
  );
  const [contract, setContract] = useState<MemoryV2ContractInfo | null>(null);
  const [contractError, setContractError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    getMemoryV2ContractInfo()
      .then((info) => {
        if (cancelled) return;
        if (info) setContract(info);
        else setContractError("not found");
      })
      .catch((err) => {
        if (!cancelled) setContractError(err instanceof Error ? err.message : "request failed");
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const contractPlanes = contract?.known_planes ?? null;
  const lessons = data?.lessons ?? [];
  const resources = data?.resources ?? [];

  return (
    <div className={column}>
      <div className={headerRow}>
        <Heading level={2} styles={style({ marginY: 0 })}>Caramelo · Memory v2 Lessons</Heading>
        <div className={badgeRow}>
          <span className={subdued}>
            Read-only view of stored memory records. Auto-refreshes every {LESSON_REFRESH_INTERVAL_MS / 1000}s
            {lastLoadedAt ? ` · last loaded ${lastLoadedAt.toLocaleTimeString()}` : ""}
          </span>
          <Button variant="secondary" onPress={refresh}>Refresh</Button>
        </div>
      </div>

      <InlineAlert variant="informative">
        <Heading>Memory v2 governed records</Heading>
        <Content>
          Stored lessons exactly as recorded in Caramelo's memory tables. Active records on a v2 contract plane
          are the ones the v2 search/retrieval path can serve (after its trust checks); revoked, stale,
          superseded and expired records are shown for history only. This page is read-only and does not show
          which records a given run actually retrieved.
          <br />
          {contract ? (
            <>
              Server contract: <span className={code}>{contract.schema_version}</span>
              {" · "}revision <span className={code}>{contract.contract_revision}</span>
              {" · "}build <span className={code}>{contract.server_build}</span>
              {" · "}planes {contract.planes.map((p) => `${p.plane} (${p.status})`).join(", ")}
            </>
          ) : contractError ? (
            <>Server contract info unavailable ({contractError}).</>
          ) : (
            <>Loading server contract info...</>
          )}
        </Content>
      </InlineAlert>

      <div className={filterRow}>
        <Picker label="Plane" selectedKey={plane} onSelectionChange={(k) => setPlane(String(k))}>
          <PickerItem id="all">All planes</PickerItem>
          {PLANES.map((p) => <PickerItem key={p} id={p}>{p}</PickerItem>)}
        </Picker>
        <Picker label="Status" selectedKey={status} onSelectionChange={(k) => setStatus(String(k))}>
          <PickerItem id="all">All statuses</PickerItem>
          {STATUSES.map((s) => <PickerItem key={s} id={s}>{s}</PickerItem>)}
        </Picker>
        <Picker
          label="Repository / harness"
          selectedKey={resource}
          onSelectionChange={(k) => setResource(String(k))}
        >
          {[
            <PickerItem key="all" id="all">All repositories and harnesses</PickerItem>,
            ...resources.map((r) => (
              <PickerItem key={`${r.plane}:${r.id}`} id={r.id}>{`${r.plane}: ${r.label}`}</PickerItem>
            )),
          ]}
        </Picker>
      </div>

      {error && (
        <InlineAlert variant="negative">
          <Content>{error}</Content>
        </InlineAlert>
      )}
      {data?.truncated && (
        <InlineAlert variant="notice">
          <Content>Showing the {data.limit} most recently updated lessons; narrow the filters to see others.</Content>
        </InlineAlert>
      )}
      {loading && !data ? (
        <ProgressCircle aria-label="Loading lessons..." isIndeterminate />
      ) : (
        <div className={listColumn}>
          <span className={subdued}>{lessons.length} lesson{lessons.length === 1 ? "" : "s"}</span>
          {lessons.map((lesson) => <LessonCard key={lesson.record_id} lesson={lesson} contractPlanes={contractPlanes} />)}
          {lessons.length === 0 && !error && (
            <Text styles={style({ color: "neutral-subdued" })}>No lessons match these filters.</Text>
          )}
        </div>
      )}
    </div>
  );
}
