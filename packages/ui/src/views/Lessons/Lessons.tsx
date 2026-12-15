import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  ActionButton,
  Badge,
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
import { RelativeTime } from "../../components/RelativeTime";
import {
  LESSON_PLANES,
  LESSON_REFRESH_INTERVAL_MS,
  LESSON_STATUSES,
  compactJson,
  flatFacts,
  groupByScope,
  historyEntries,
  isTestData,
  lessonText,
  planeLabel,
  statusLabel,
  unusedReason,
} from "./lessonPresentation";

const column = style({ display: "flex", flexDirection: "column", gap: 24 });
const headerRow = style({ display: "flex", alignItems: "start", justifyContent: "space-between", gap: 12 });
const filterRow = style({ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" });
const groupColumn = style({ display: "flex", flexDirection: "column", gap: 12 });
const card = style({
  backgroundColor: "layer-1",
  padding: 16,
  borderRadius: "default",
  borderWidth: 1,
  borderStyle: "solid",
  borderColor: "gray-200",
  display: "flex",
  flexDirection: "column",
  gap: 8,
});
const titleRow = style({ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" });
const badgeRow = style({ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" });
const subdued = style({ color: "neutral-subdued", font: "detail" });
const body = style({ font: "body" });
const code = style({ fontFamily: "code", font: "code-sm" });
const sectionLabel = style({ font: "title-sm", marginTop: 8 });
const detailsBody = style({ display: "flex", flexDirection: "column", gap: 8, paddingTop: 8 });
const factGrid = style({ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 16, rowGap: 4 });

const preStyle = { whiteSpace: "pre-wrap", margin: 0, overflowX: "auto" } as const;

function Json({ label, value }: { label: string; value: unknown }) {
  const facts = flatFacts(value);
  if (facts) {
    return (
      <div>
        <div className={sectionLabel}>{label}</div>
        <div className={factGrid}>
          {facts.map(([k, v]) => <Fact key={k} label={k} value={v} />)}
        </div>
      </div>
    );
  }
  const json = compactJson(value);
  if (!json) return null;
  return (
    <div>
      <div className={sectionLabel}>{label}</div>
      <pre className={code} style={preStyle}>{json}</pre>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <>
      <span className={subdued}>{label}</span>
      <span className={code}>{String(value)}</span>
    </>
  );
}

function LessonDetails({ lesson }: { lesson: MemoryLesson }) {
  const history = historyEntries(lesson.transitions);
  return (
    <details>
      <summary className={subdued}>Show details</summary>
      <div className={detailsBody}>
        <Json label="Evidence" value={lesson.version?.evidence_summary} />
        <div>
          <div className={sectionLabel}>History</div>
          {history.length === 0 ? (
            <span className={subdued}>No history recorded.</span>
          ) : (
            history.map((h) => (
              <div key={h.id} data-testid="memory-lesson-transition">
                <span className={body}>{h.sentence}</span>
                <span className={subdued}>
                  {" · "}<RelativeTime timestamp={h.at} />
                  {" · "}{h.note}
                </span>
              </div>
            ))
          )}
        </div>
        <div>
          <div className={sectionLabel}>Technical details</div>
          <div className={factGrid}>
            <Fact label="Lesson ID" value={lesson.record_id} />
            <Fact label="Version" value={lesson.current_version} />
            <Fact label="Kind" value={lesson.subtype ? `${lesson.kind} / ${lesson.subtype}` : lesson.kind} />
            <Fact label="Status" value={lesson.current_status} />
            <Fact label="Org" value={lesson.org_id} />
            <Fact label="Project" value={lesson.project_id} />
            <Fact label="Updated" value={lesson.updated_at} />
            {isTestData(lesson) && <Fact label="Test markers" value={lesson.origin.markers.join(", ")} />}
          </div>
          {!lesson.version && (
            <span className={subdued}>Version {lesson.current_version} has no stored content.</span>
          )}
        </div>
        <Json label="Applies when" value={lesson.version?.applicability} />
        <Json label="Provenance" value={lesson.version?.provenance} />
        <Json label="Stored content" value={lesson.version?.content} />
      </div>
    </details>
  );
}

function LessonCard({ lesson, contractPlanes }: { lesson: MemoryLesson; contractPlanes: string[] | null }) {
  const text = lessonText(lesson.version?.content);
  const unused = unusedReason(lesson, contractPlanes);
  const testData = isTestData(lesson);
  return (
    <article className={card} data-testid="memory-lesson" data-record-id={lesson.record_id}>
      <div className={titleRow}>
        <Text styles={style({ font: "title" })}>{text.summary ?? "Untitled lesson"}</Text>
        {(unused || testData) && (
          <div className={badgeRow}>
            {unused && <Badge variant="neutral">{unused}</Badge>}
            {testData && <Badge variant="notice">Test data</Badge>}
          </div>
        )}
      </div>
      <span className={subdued}>
        {planeLabel(lesson.plane)}
        {" · "}updated <RelativeTime timestamp={lesson.updated_at} />
      </span>
      {text.details && <Text UNSAFE_style={{ display: "block", whiteSpace: "pre-wrap" }}>{text.details}</Text>}
      {text.rationale && (
        <Text UNSAFE_style={{ display: "block", whiteSpace: "pre-wrap" }}>
          <span className={subdued}>Why: </span>{text.rationale}
        </Text>
      )}
      <LessonDetails lesson={lesson} />
    </article>
  );
}

function ServerInfo({ contract, error }: { contract: MemoryV2ContractInfo | null; error: string | null }) {
  return (
    <details>
      <summary className={subdued}>Memory service details</summary>
      <div className={detailsBody}>
        {contract ? (
          <div className={factGrid}>
            <Fact label="Schema" value={contract.schema_version} />
            <Fact label="Contract revision" value={contract.contract_revision} />
            <Fact label="Server build" value={contract.server_build} />
            <Fact label="Planes" value={contract.planes.map((p) => `${p.plane} (${p.status})`).join(", ")} />
          </div>
        ) : (
          <span className={subdued}>{error ? `Unavailable (${error}).` : "Loading..."}</span>
        )}
      </div>
    </details>
  );
}

export function Lessons() {
  const { projectId } = useParams<{ projectId: string }>();
  const [plane, setPlane] = useState("all");
  const [status, setStatus] = useState<string>("active");
  const [resource, setResource] = useState("all");
  const filters: MemoryLessonFilters = {
    ...(plane !== "all" ? { plane: plane as MemoryLessonPlane } : {}),
    ...(status !== "all" ? { status: status as MemoryLessonStatus } : {}),
    ...(resource !== "all" ? { resource } : {}),
  };
  const { data, error, loading, refresh } = useMemoryLessons(projectId, filters, LESSON_REFRESH_INTERVAL_MS);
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
  const groups = groupByScope(lessons);

  return (
    <div className={column}>
      <div className={headerRow}>
        <div>
          <Heading level={2} styles={style({ marginY: 0 })}>Lessons</Heading>
          <Text styles={style({ color: "neutral-subdued" })}>
            What Piñata has learned from past runs. Active lessons can be given to later runs in the same repository.
          </Text>
        </div>
        <ActionButton onPress={refresh}>Refresh</ActionButton>
      </div>

      <div className={filterRow}>
        <Picker label="Repository" selectedKey={resource} onSelectionChange={(k) => setResource(String(k))}>
          {[
            <PickerItem key="all" id="all">All repositories</PickerItem>,
            ...resources.map((r) => <PickerItem key={`${r.plane}:${r.id}`} id={r.id}>{r.label}</PickerItem>),
          ]}
        </Picker>
        <Picker label="Status" selectedKey={status} onSelectionChange={(k) => setStatus(String(k))}>
          {[
            <PickerItem key="all" id="all">Any status</PickerItem>,
            ...LESSON_STATUSES.map((s) => <PickerItem key={s} id={s}>{statusLabel(s)}</PickerItem>),
          ]}
        </Picker>
        <Picker label="Type" selectedKey={plane} onSelectionChange={(k) => setPlane(String(k))}>
          {[
            <PickerItem key="all" id="all">All types</PickerItem>,
            ...LESSON_PLANES.map((p) => <PickerItem key={p} id={p}>{planeLabel(p)}</PickerItem>),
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
          <Content>Showing the {data.limit} most recently updated lessons. Narrow the filters to see others.</Content>
        </InlineAlert>
      )}
      {loading && !data ? (
        <ProgressCircle aria-label="Loading lessons..." isIndeterminate />
      ) : lessons.length === 0 && !error ? (
        <Text styles={style({ color: "neutral-subdued" })}>
          {status === "active" && plane === "all" && resource === "all"
            ? "No active lessons yet. Lessons appear here after a run proposes one and it is approved."
            : "No lessons match these filters."}
        </Text>
      ) : (
        groups.map((group) => (
          <section key={group.label} className={groupColumn}>
            <Heading level={3} styles={style({ marginY: 0 })}>
              {group.label} <span className={subdued}>({group.lessons.length})</span>
            </Heading>
            {group.lessons.map((lesson) => (
              <LessonCard key={lesson.record_id} lesson={lesson} contractPlanes={contractPlanes} />
            ))}
          </section>
        ))
      )}

      <ServerInfo contract={contract} error={contractError} />
    </div>
  );
}
