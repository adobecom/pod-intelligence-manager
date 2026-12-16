import { useEffect, useCallback, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useParams } from "react-router-dom";
import { Heading, Provider, StatusLight } from "@react-spectrum/s2";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { useOrgStore } from "../stores/orgStore";
import { usePodStore } from "../stores/podStore";
import { useProjectStore } from "../stores/projectStore";
import { useWebSocket } from "../hooks/useWebSocket";
import { useAuth } from "../contexts/AuthContext";
import { useOrg } from "../contexts/OrgContext";
import { UserMenu } from "../components/UserMenu";
import { BrandMark } from "../components/BrandMark";
import { OrgSwitcher } from "../components/OrgSwitcher";
import { NotificationsMenu } from "../components/NotificationsMenu";
import { CreateOrgModal } from "../views/CreateOrg/CreateOrgModal";

const loadOrg = useOrgStore.getState().loadOrg;
const loadPod = usePodStore.getState().loadPod;
const loadProject = useProjectStore.getState().loadProject;

/** Events that change pod data and warrant a re-fetch. */
const POD_DATA_EVENTS = new Set([
  "context_update_added",
  "context_update_quality_revised",
  "conflict_created",
  "conflict_resolved",
  "pressure_changed",
  "tunnel_status_changed",
]);

const THROTTLE_MS = 5_000;

const topBar = style({
  display: "flex",
  alignItems: "center",
  gap: 16,
  paddingX: 32,
  paddingY: 12,
});

const appContainer = style({
  height: "[100vh]",
  display: "flex",
  flexDirection: "column",
});

const contentArea = style({
  flexGrow: 1,
  minHeight: 0,
  overflow: "auto",
});

export function AppLayout() {
  const { pathname } = useLocation();
  const onProjects = pathname === "/" || pathname.startsWith("/project/");
  const { podId, projectId } = useParams();
  const lastPodReload = useRef(0);
  const lastProjectReload = useRef(0);
  const { signOut } = useAuth();
  const { currentOrg } = useOrg();
  const [createOrgOpen, setCreateOrgOpen] = useState(false);

  /** Pod room for sprint events; `global` receives broadcastToAll (including project updates). */
  const wsRoomId = podId ?? (projectId ? "global" : undefined);

  // Re-fetch org data whenever the selected org changes (e.g. via OrgSwitcher).
  useEffect(() => {
    if (currentOrg) loadOrg();
  }, [currentOrg?.slug]);

  const handleWSEvent = useCallback(
    (event: { type: string; payload?: unknown }) => {
      if (event.type === "project_context_update_added") {
        const payload = event.payload as { projectId?: string } | undefined;
        if (projectId && payload?.projectId === projectId) {
          const now = Date.now();
          if (now - lastProjectReload.current < THROTTLE_MS) return;
          lastProjectReload.current = now;
          loadProject(projectId);
        }
        return;
      }

      if (!podId || !POD_DATA_EVENTS.has(event.type)) return;
      const now = Date.now();
      if (now - lastPodReload.current < THROTTLE_MS) return;
      lastPodReload.current = now;
      loadPod(podId);
    },
    [podId, projectId],
  );

  const wsStatus = useWebSocket(wsRoomId, handleWSEvent);
  const wsVariant = wsStatus === "connected" ? "positive" : wsStatus === "connecting" ? "notice" : "negative";
  const wsLabel = wsStatus === "connected" ? "Live" : wsStatus === "connecting" ? "Connecting" : "Disconnected";

  return (
    <div className={appContainer}>
      <Provider colorScheme="dark">
      <div className={`${topBar} caramelo-topbar`}>
        <Heading level={3} styles={style({ marginY: 0, whiteSpace: "nowrap", flexShrink: 0 })}>
          <Link to="/" className="brand-home" aria-label="Caramelo home">
            <BrandMark />
          </Link>
        </Heading>

        <nav aria-label="Main" className={style({ display: "flex", gap: 4, alignItems: "center" })}>
          <NavLink to="/" className="top-nav-link" data-active={onProjects}>
            Projects
          </NavLink>
          <NavLink to="/org/members" className="top-nav-link" data-active={pathname === "/org/members"}>
            Members
          </NavLink>
        </nav>

        {podId && <StatusLight variant={wsVariant}>{wsLabel}</StatusLight>}

        <div className={style({ flexGrow: 1, display: "flex", justifyContent: "end", gap: 8, alignItems: "center" })}>
          <NotificationsMenu />
          <OrgSwitcher onCreateOrg={() => setCreateOrgOpen(true)} />
          <UserMenu onSignOut={signOut} />
        </div>
      </div>
      </Provider>
      <div className="caramelo-hairline" />

      <div className={`${contentArea} caramelo-canvas`}>
        <Outlet />
      </div>

      <CreateOrgModal isOpen={createOrgOpen} onOpenChange={setCreateOrgOpen} />
    </div>
  );
}
