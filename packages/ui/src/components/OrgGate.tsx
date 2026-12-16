import { useEffect, useState, type ReactNode } from "react";
import { Heading, Text } from "@react-spectrum/s2";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { useAuth } from "../contexts/AuthContext";
import { useOrg } from "../contexts/OrgContext";
import { CreateOrgModal } from "../views/CreateOrg/CreateOrgModal";
import { PendingInvitesBanner } from "./PendingInvitesBanner";
import { BrandMark } from "./BrandMark";
import { router } from "../router";
import { useRouterPathname } from "../hooks/useRouterPathname";
import { invitePath, peekPendingInvite, takePendingInvite } from "../services/pendingInvite";

const wrapper = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  height: "[100vh]",
  gap: 16,
  padding: 24,
});

export function OrgGate({ children }: { children: ReactNode }) {
  const { hasNoOrgs, currentOrg } = useOrg();
  const { pendingInvites } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const pathname = useRouterPathname();
  const onAcceptRoute = pathname.startsWith("/accept/");
  // IMS can return to a different URL after sign-in; resume the invite the user opened.
  const resumeInviteId = onAcceptRoute ? null : peekPendingInvite();

  useEffect(() => {
    if (!resumeInviteId) return;
    const id = takePendingInvite();
    if (id) void router.navigate(invitePath(id), { replace: true });
  }, [resumeInviteId]);

  // Only open the "Create first org" modal when there are zero orgs AND zero
  // pending invites — otherwise the PendingInvitesBanner takes precedence.
  useEffect(() => {
    if (hasNoOrgs && pendingInvites.length === 0 && !onAcceptRoute && !resumeInviteId) setModalOpen(true);
    else setModalOpen(false);
  }, [hasNoOrgs, pendingInvites.length, onAcceptRoute, resumeInviteId]);

  // Let the /accept/:inviteId route render directly — it handles its own state.
  // This must come after all hooks to avoid a Rules of Hooks violation.
  if (onAcceptRoute) return <>{children}</>;

  if (resumeInviteId) {
    return (
      <div className={wrapper}>
        <Text>Opening your invite…</Text>
      </div>
    );
  }

  if (hasNoOrgs && pendingInvites.length > 0) {
    return <PendingInvitesBanner />;
  }

  if (hasNoOrgs) {
    return (
      <>
        <div className={wrapper}>
          <Heading level={2}>
            <BrandMark />
          </Heading>
          <Text>You're not a member of any org yet. Create one to get started.</Text>
        </div>
        <CreateOrgModal isOpen={modalOpen} onOpenChange={setModalOpen} required />
      </>
    );
  }

  // Wait for the OrgProvider to finish reconciling the stored slug with the
  // /api/me org list before rendering the app (prevents a flash of "no org").
  if (!currentOrg) {
    return (
      <div className={wrapper}>
        <Text>Loading org…</Text>
      </div>
    );
  }

  return <>{children}</>;
}
