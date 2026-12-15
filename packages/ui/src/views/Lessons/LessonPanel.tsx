import {
  CloseButton,
  Disclosure,
  DisclosurePanel,
  DisclosureTitle,
  StatusLight,
  Tag,
  TagGroup,
  Text,
} from "@react-spectrum/s2";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import type { MemoryLesson } from "../../services/api";
import { RelativeTime } from "../../components/RelativeTime";
import {
  appliesToPaths,
  compactJson,
  evidenceSummary,
  flatFacts,
  historyEntries,
  isTestData,
  lessonText,
  planeLabel,
  statusLabel,
  statusTone,
  unusedReason,
} from "./lessonPresentation";

const panel = style({
  backgroundColor: "layer-2",
  borderRadius: "xl",
  borderWidth: 1,
  borderStyle: "solid",
  borderColor: "gray-100",
  boxShadow: "elevated",
  padding: 24,
  display: "flex",
  flexDirection: "column",
  gap: 20,
});
const panelHeader = style({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 });
const meta = style({ font: "detail", color: "neutral-subdued" });
const sectionTitle = style({ font: "title-xs", color: "neutral-subdued", marginBottom: 8 });
const bodyText = style({ font: "body-sm", whiteSpace: "pre-wrap", overflowWrap: "anywhere" });
const whyBox = style({
  backgroundColor: "layer-1",
  borderRadius: "lg",
  padding: 12,
  font: "body-sm",
});
const code = style({ font: "code-sm", whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 });
const factGrid = style({ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 16, rowGap: 4 });
const timeline = style({ display: "flex", flexDirection: "column", gap: 12, margin: 0, padding: 0 });
const step = style({ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 12 });
const stepDot = style({
  width: 10,
  height: 10,
  borderRadius: "full",
  marginTop: 4,
  backgroundColor: "gray-400",
});
const stepDotLast = style({
  width: 10,
  height: 10,
  borderRadius: "full",
  marginTop: 4,
  backgroundColor: "accent",
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <div className={sectionTitle}>{title}</div>
      {children}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <>
      <span className={meta}>{label}</span>
      <span className={code}>{String(value)}</span>
    </>
  );
}

function Raw({ label, value }: { label: string; value: unknown }) {
  const facts = flatFacts(value);
  if (facts) {
    return (
      <Section title={label}>
        <div className={factGrid}>{facts.map(([k, v]) => <Fact key={k} label={k} value={v} />)}</div>
      </Section>
    );
  }
  const json = compactJson(value);
  if (!json) return null;
  return (
    <Section title={label}>
      <pre className={code}>{json}</pre>
    </Section>
  );
}

export function LessonPanel({
  lesson,
  duplicates,
  contractPlanes,
  onClose,
}: {
  lesson: MemoryLesson;
  duplicates: MemoryLesson[];
  contractPlanes: string[] | null;
  onClose: () => void;
}) {
  const text = lessonText(lesson.version?.content);
  const history = historyEntries(lesson.transitions);
  const paths = appliesToPaths(lesson.version?.applicability);
  const evidence = evidenceSummary(lesson.version?.evidence_summary);
  const unused = unusedReason(lesson, contractPlanes);

  return (
    <aside className={panel} aria-label="Lesson details" data-testid="memory-lesson-panel">
      <div className={panelHeader}>
        <StatusLight variant={statusTone(lesson.current_status)}>
          {statusLabel(lesson.current_status)} · {planeLabel(lesson.plane)} · v{lesson.current_version}
        </StatusLight>
        <CloseButton size="S" onPress={onClose} />
      </div>

      <div>
        <Text styles={style({ font: "title-lg", display: "block" })}>{text.summary ?? "Untitled lesson"}</Text>
        <div className={meta} style={{ marginTop: 4 }}>
          Updated <RelativeTime timestamp={lesson.updated_at} />
          {evidence && <> · {evidence}</>}
          {duplicates.length > 0 && <> · proposed {duplicates.length + 1} times</>}
          {isTestData(lesson) && <> · test data</>}
        </div>
        {unused && <div className={meta} style={{ marginTop: 4 }}>{unused}</div>}
      </div>

      {text.details && <div className={bodyText}>{text.details}</div>}

      {text.rationale && (
        <div className={whyBox}>
          <strong>Why it matters. </strong>
          {text.rationale}
        </div>
      )}

      {paths.length > 0 && (
        <Section title="Applies to">
          <TagGroup aria-label="Files this lesson applies to" size="S">
            {paths.map((p) => <Tag key={p} id={p}>{p}</Tag>)}
          </TagGroup>
        </Section>
      )}

      <Section title="History">
        {history.length === 0 ? (
          <span className={meta}>No history recorded.</span>
        ) : (
          <ol className={timeline}>
            {history.map((h, i) => (
              <li key={h.id} className={step} data-testid="memory-lesson-transition">
                <span className={i === history.length - 1 ? stepDotLast : stepDot} />
                <div>
                  <div className={style({ font: "body-sm", fontWeight: "bold" })}>
                    {h.sentence} <span className={meta}>· <RelativeTime timestamp={h.at} /></span>
                  </div>
                  <div className={meta}>{h.note}</div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Disclosure isQuiet size="S">
        <DisclosureTitle>Technical details</DisclosureTitle>
        <DisclosurePanel>
          <div className={style({ display: "flex", flexDirection: "column", gap: 16 })}>
            <div className={factGrid}>
              <Fact label="Lesson ID" value={lesson.record_id} />
              <Fact label="Kind" value={lesson.subtype ? `${lesson.kind} / ${lesson.subtype}` : lesson.kind} />
              <Fact label="Org" value={lesson.org_id} />
              <Fact label="Project" value={lesson.project_id} />
              <Fact label="Updated" value={lesson.updated_at} />
              {isTestData(lesson) && <Fact label="Test markers" value={lesson.origin.markers.join(", ")} />}
              {duplicates.length > 0 && (
                <Fact label="Same lesson also in" value={duplicates.map((d) => d.record_id).join(", ")} />
              )}
            </div>
            {!lesson.version && <span className={meta}>Version {lesson.current_version} has no stored content.</span>}
            <Raw label="Evidence" value={lesson.version?.evidence_summary} />
            <Raw label="Applies when" value={lesson.version?.applicability} />
            <Raw label="Provenance" value={lesson.version?.provenance} />
            <Raw label="Stored content" value={lesson.version?.content} />
          </div>
        </DisclosurePanel>
      </Disclosure>
    </aside>
  );
}
