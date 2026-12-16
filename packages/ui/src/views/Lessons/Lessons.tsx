import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  Badge,
  Content,
  Disclosure,
  DisclosurePanel,
  DisclosureTitle,
  Heading,
  IllustratedMessage,
  InlineAlert,
  Picker,
  PickerItem,
  ProgressCircle,
  SearchField,
  Text,
} from "@react-spectrum/s2";
import Lightbulb from "@react-spectrum/s2/illustrations/gradient/generic1/Lightbulb";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { getMemoryV2ContractInfo } from "../../services/api";
import type {
  MemoryV2ContractInfo,
  MemoryLessonFilters,
  MemoryLessonPlane,
} from "../../services/api";
import { useMemoryLessons } from "../../hooks/useMemoryLessons";
import { RelativeTime } from "../../components/RelativeTime";
import { LessonPanel } from "./LessonPanel";
import {
  LESSON_PLANES,
  LESSON_REFRESH_INTERVAL_MS,
  groupByScope,
  isTestData,
  lessonText,
  matchesSearch,
  matchesStatusView,
  planeLabel,
  statusLabel,
  statusTone,
  unusedReason,
  type LessonEntry,
  type StatusView,
} from "./lessonPresentation";
import "./Lessons.css";

const STATUS_VIEWS: [StatusView, string][] = [
  ["active", "Active"],
  ["retired", "Retired"],
  ["all", "All"],
];
const page = style({ display: "flex", flexDirection: "column", gap: 20, maxWidth: 1400 });
const controls = style({ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" });
const list = style({ display: "flex", flexDirection: "column", gap: 28 });
const group = style({ display: "flex", flexDirection: "column", gap: 8 });
const titleRow = style({ display: "flex", gap: 8, alignItems: "center" });
const meta = style({ font: "detail", color: "neutral-subdued" });

function LessonCard({
  entry,
  contractPlanes,
  selected,
  onSelect,
}: {
  entry: LessonEntry;
  contractPlanes: string[] | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const { lesson, duplicates } = entry;
  const text = lessonText(lesson.version?.content);
  const unused = unusedReason(lesson, contractPlanes);
  const status = lesson.current_status;
  return (
    <article
      className="lesson-card"
      role="button"
      tabIndex={0}
      aria-current={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      data-testid="memory-lesson"
      data-record-id={lesson.record_id}
    >
      <div className={titleRow}>
        <span className="lesson-dot" data-tone={statusTone(status)} title={statusLabel(status)} />
        <span className={`lesson-clamp ${style({ font: "title-sm", flexGrow: 1 })}`}>
          {text.summary ?? "Untitled lesson"}
        </span>
        {duplicates.length > 0 && (
          <Badge variant="neutral" fillStyle="subtle" size="S">×{duplicates.length + 1}</Badge>
        )}
        {isTestData(lesson) && <Badge variant="neutral" fillStyle="subtle" size="S">Test</Badge>}
      </div>
      {(text.rationale ?? text.details) && (
        <span className={`lesson-clamp ${style({ font: "body-sm", color: "neutral-subdued" })}`}>
          {text.rationale ?? text.details}
        </span>
      )}
      <span className={meta}>
        {planeLabel(lesson.plane)} · <RelativeTime timestamp={lesson.updated_at} />
        {status !== "active" && <> · {statusLabel(status)}</>}
        {status === "active" && unused && <> · {unused}</>}
      </span>
    </article>
  );
}

function ServerInfo({ contract, error }: { contract: MemoryV2ContractInfo | null; error: string | null }) {
  return (
    <Disclosure isQuiet size="S">
      <DisclosureTitle>Memory service</DisclosureTitle>
      <DisclosurePanel>
        <span className={meta}>
          {contract
            ? `Schema ${contract.schema_version} · contract ${contract.contract_revision} · build ${contract.server_build} · planes ${contract.planes.map((p) => `${p.plane} (${p.status})`).join(", ")}`
            : error
              ? `Unavailable (${error}).`
              : "Loading..."}
        </span>
      </DisclosurePanel>
    </Disclosure>
  );
}

export function Lessons() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("lesson");
  const [plane, setPlane] = useState("all");
  const [statusView, setStatusView] = useState<StatusView>("active");
  const [resource, setResource] = useState("all");
  const [query, setQuery] = useState("");
  const filters: MemoryLessonFilters = {
    ...(plane !== "all" ? { plane: plane as MemoryLessonPlane } : {}),
    ...(statusView === "active" ? { status: "active" as const } : {}),
    ...(resource !== "all" ? { resource } : {}),
  };
  const { data, error, loading } = useMemoryLessons(projectId, filters, LESSON_REFRESH_INTERVAL_MS);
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
  const resources = data?.resources ?? [];
  const lessons = (data?.lessons ?? []).filter(
    (l) => matchesStatusView(l, statusView) && matchesSearch(l, query),
  );
  const groups = groupByScope(lessons);
  const entryCount = groups.reduce((n, g) => n + g.entries.length, 0);
  const selected = groups
    .flatMap((g) => g.entries)
    .find((e) => e.lesson.record_id === selectedId || e.duplicates.some((d) => d.record_id === selectedId));
  const filtered = statusView !== "active" || plane !== "all" || resource !== "all" || query.trim() !== "";

  const select = (id: string | null) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("lesson", id);
        else next.delete("lesson");
        return next;
      },
      { replace: true },
    );

  return (
    <div className={page}>
      <div>
        <Heading level={2} styles={style({ marginY: 0 })}>
          Lessons{" "}
          {data && (
            <span className={style({ font: "title", color: "neutral-subdued", fontWeight: "normal" })}>
              {entryCount}
            </span>
          )}
        </Heading>
        <Text styles={style({ color: "neutral-subdued", font: "body-sm" })}>
          What agents learned from past runs. Active lessons are given to later runs in the same repository.
        </Text>
      </div>

      <div className={controls}>
        <SearchField
          aria-label="Search lessons"
          placeholder="Search lessons"
          value={query}
          onChange={setQuery}
          styles={style({ width: 256 })}
        />
        <div role="group" aria-label="Status" className="pill-group">
          {STATUS_VIEWS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="pill-option"
              aria-pressed={statusView === id}
              onClick={() => setStatusView(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <Picker isQuiet aria-label="Type" selectedKey={plane} onSelectionChange={(k) => setPlane(String(k))}>
          {[
            <PickerItem key="all" id="all">All types</PickerItem>,
            ...LESSON_PLANES.map((p) => <PickerItem key={p} id={p}>{planeLabel(p)}</PickerItem>),
          ]}
        </Picker>
        {resources.length > 1 && (
          <Picker isQuiet aria-label="Repository" selectedKey={resource} onSelectionChange={(k) => setResource(String(k))}>
            {[
              <PickerItem key="all" id="all">All repositories</PickerItem>,
              ...resources.map((r) => <PickerItem key={`${r.plane}:${r.id}`} id={r.id}>{r.label}</PickerItem>),
            ]}
          </Picker>
        )}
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
      ) : entryCount === 0 && !error ? (
        <IllustratedMessage>
          <Lightbulb />
          <Heading>{filtered ? "No matching lessons" : "No lessons yet"}</Heading>
          <Content>
            {filtered
              ? "Try another search or status."
              : "Lessons appear here after a run proposes one and a person approves it."}
          </Content>
        </IllustratedMessage>
      ) : (
        <div className="lessons-layout" data-panel-open={selected ? "true" : "false"}>
          <div className={list}>
            {groups.map((g) => (
              <section key={g.label} className={group}>
                <Heading level={3} styles={style({ marginY: 0, font: "title-sm" })}>
                  {g.label} <span className={meta}>{g.entries.length}</span>
                </Heading>
                {g.entries.map((entry) => (
                  <LessonCard
                    key={entry.lesson.record_id}
                    entry={entry}
                    contractPlanes={contractPlanes}
                    selected={entry === selected}
                    onSelect={() => select(entry === selected ? null : entry.lesson.record_id)}
                  />
                ))}
              </section>
            ))}
          </div>
          {selected && (
            <div className="lessons-panel">
              <LessonPanel
                lesson={selected.lesson}
                duplicates={selected.duplicates}
                contractPlanes={contractPlanes}
                onClose={() => select(null)}
              />
            </div>
          )}
        </div>
      )}

      <ServerInfo contract={contract} error={contractError} />
    </div>
  );
}
