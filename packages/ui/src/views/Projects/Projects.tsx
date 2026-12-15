import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  ButtonGroup,
  Content,
  Dialog,
  DialogTrigger,
  Heading,
  IllustratedMessage,
  InlineAlert,
  ProgressCircle,
  Text,
  TextField,
} from "@react-spectrum/s2";
import FolderOpen from "@react-spectrum/s2/illustrations/gradient/generic1/FolderOpen";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import type { Project } from "@pim/shared";
import { useOrgStore } from "../../stores/orgStore";
import { useOrg } from "../../contexts/OrgContext";
import { getProjectMemoryLessons } from "../../services/api";
import "./Projects.css";

const page = style({ display: "flex", flexDirection: "column", gap: 24, paddingX: 32, paddingY: 24 });
const headerRow = style({ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 16 });
const meta = style({ font: "detail", color: "neutral-subdued" });

interface ProjectSummary {
  activeLessons: number;
  repositories: string[];
}

function useProjectSummary(projectId: string): ProjectSummary | null | "error" {
  const [summary, setSummary] = useState<ProjectSummary | null | "error">(null);
  useEffect(() => {
    let cancelled = false;
    getProjectMemoryLessons(projectId, { status: "active" })
      .then((list) => {
        if (cancelled) return;
        setSummary({
          activeLessons: list?.lessons.length ?? 0,
          repositories: (list?.resources ?? []).filter((r) => r.plane === "codebase").map((r) => r.label),
        });
      })
      .catch(() => {
        if (!cancelled) setSummary("error");
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  return summary;
}

function ProjectCard({ project }: { project: Project }) {
  const navigate = useNavigate();
  const summary = useProjectSummary(project.project_id);
  const open = () => navigate(`/project/${project.project_id}`);
  return (
    <article
      className="project-card"
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter") open();
      }}
      data-testid="project-card"
    >
      <span className={style({ font: "title" })}>{project.name}</span>
      {project.description && (
        <span className={`project-clamp ${style({ font: "body-sm", color: "neutral-subdued" })}`}>
          {project.description}
        </span>
      )}
      <span className={meta} style={{ marginTop: "auto" }}>
        {summary === null
          ? "Loading…"
          : summary === "error"
            ? "Lessons unavailable"
            : [
                summary.repositories.length > 0 ? summary.repositories.join(", ") : "No repository connected yet",
                `${summary.activeLessons} active ${summary.activeLessons === 1 ? "lesson" : "lessons"}`,
              ].join(" · ")}
      </span>
    </article>
  );
}

function CreateProjectDialog() {
  const createProject = useOrgStore((s) => s.createProject);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(close: () => void) {
    setPending(true);
    setError(null);
    try {
      const project = await createProject({ name: name.trim(), description: description.trim() || undefined });
      close();
      navigate(`/project/${project.project_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the project");
    } finally {
      setPending(false);
    }
  }

  return (
    <DialogTrigger>
      <Button variant="primary">New project</Button>
      <Dialog>
        {({ close }) => (
          <>
            <Heading slot="title">New project</Heading>
            <Content>
              <div className={style({ display: "flex", flexDirection: "column", gap: 16 })}>
                <Text>A project holds the lessons Piñata learns for one product or team.</Text>
                {error && (
                  <InlineAlert variant="negative">
                    <Content>{error}</Content>
                  </InlineAlert>
                )}
                <TextField label="Name" value={name} onChange={setName} isRequired autoFocus />
                <TextField label="Description" value={description} onChange={setDescription} />
              </div>
            </Content>
            <ButtonGroup>
              <Button variant="secondary" onPress={close}>Cancel</Button>
              <Button variant="primary" isPending={pending} isDisabled={!name.trim()} onPress={() => submit(close)}>
                Create
              </Button>
            </ButtonGroup>
          </>
        )}
      </Dialog>
    </DialogTrigger>
  );
}

export function Projects() {
  const projects = useOrgStore((s) => s.projects);
  const loading = useOrgStore((s) => s.loading);
  const { currentOrg } = useOrg();

  return (
    <div className={page}>
      <div className={headerRow}>
        <div>
          <Heading level={2} styles={style({ marginY: 0 })}>Projects</Heading>
          <Text styles={style({ color: "neutral-subdued", font: "body-sm" })}>
            {currentOrg ? `In ${currentOrg.name}. ` : ""}Open a project to see what Piñata has learned for it.
          </Text>
        </div>
        <CreateProjectDialog />
      </div>

      {loading && projects.length === 0 ? (
        <ProgressCircle aria-label="Loading projects..." isIndeterminate />
      ) : projects.length === 0 ? (
        <IllustratedMessage>
          <FolderOpen />
          <Heading>No projects yet</Heading>
          <Content>Create a project, then connect it to a repository so Piñata runs can share lessons.</Content>
        </IllustratedMessage>
      ) : (
        <div className="project-grid">
          {projects.map((p) => <ProjectCard key={p.project_id} project={p} />)}
        </div>
      )}
    </div>
  );
}
