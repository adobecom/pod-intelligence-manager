import { useEffect } from "react";
import { Link, Outlet, useParams } from "react-router-dom";
import { Button, Content, Heading, IllustratedMessage, ProgressCircle } from "@react-spectrum/s2";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { useProjectStore } from "../stores/projectStore";
import { useOrgStore } from "../stores/orgStore";

const loadProject = useProjectStore.getState().loadProject;
const loadOrgConfig = useOrgStore.getState().loadOrgConfig;

const mainContent = style({
  height: "full",
  minHeight: 0,
  paddingX: 32,
  paddingY: 24,
  overflow: "auto",
  display: "flex",
  flexDirection: "column",
  gap: 12,
});

const breadcrumb = style({ font: "body-sm", color: "neutral-subdued", display: "flex", gap: 8 });

const loadingContainer = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  height: "full",
});

const errorColumn = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 16,
});

export function ProjectLayout() {
  const { projectId } = useParams<{ projectId: string }>();
  const loading = useProjectStore((s) => s.loading);
  const project = useProjectStore((s) => s.project);
  const error = useProjectStore((s) => s.error);

  useEffect(() => {
    void loadOrgConfig();
  }, []);

  useEffect(() => {
    if (projectId) loadProject(projectId);
  }, [projectId]);

  if (error && !loading) {
    return (
      <div className={loadingContainer}>
        <div className={errorColumn}>
          <IllustratedMessage>
            <Heading>Failed to load project</Heading>
            <Content>{error}</Content>
          </IllustratedMessage>
          <Button variant="primary" onPress={() => projectId && loadProject(projectId)}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (loading || !project) {
    return (
      <div className={loadingContainer}>
        <ProgressCircle aria-label="Loading project..." isIndeterminate />
      </div>
    );
  }

  return (
    <div className={mainContent}>
      <nav aria-label="Breadcrumb" className={breadcrumb}>
        <Link to="/" className="breadcrumb-link">Projects</Link>
        <span aria-hidden>/</span>
        <span aria-current="page">{project.name}</span>
      </nav>
      <Outlet />
    </div>
  );
}
