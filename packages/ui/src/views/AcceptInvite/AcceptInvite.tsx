import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Button,
  Heading,
  InlineAlert,
  ProgressCircle,
  Text,
  ToastQueue,
} from "@react-spectrum/s2";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import {
  acceptInvite,
  ApiError,
  declineInvite,
  getInvitePreview,
  type InvitePreview,
} from "../../services/api";
import { useAuth } from "../../contexts/AuthContext";
import { useOrg } from "../../contexts/OrgContext";
import { env } from "../../config/env";
import {
  clearPendingInvite,
  inviteExpiryLabel,
  rememberPendingInvite,
} from "../../services/pendingInvite";

const wrapper = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "[100%]",
  gap: 16,
  padding: 24,
  boxSizing: "border-box",
});

const card = style({
  display: "flex",
  flexDirection: "column",
  gap: 12,
  padding: 24,
  borderStyle: "solid",
  borderWidth: 1,
  borderColor: "gray-200",
  borderRadius: "lg",
  width: "full",
  maxWidth: 480,
  boxSizing: "border-box",
});

const actions = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
  marginTop: 8,
});

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; invite: InvitePreview }
  | { kind: "error"; error: ApiError | Error };

const CLOSED_MESSAGES: Record<Exclude<InvitePreview["status"], "pending">, string> = {
  accepted: "You've already accepted this invite.",
  declined: "This invite was declined. Ask an org admin to invite you again.",
  expired: "This invite has expired. Ask an org admin to resend it.",
};

export function AcceptInvite() {
  const { inviteId } = useParams<{ inviteId: string }>();
  const navigate = useNavigate();
  const { user, refreshMe, signOut } = useAuth();
  const { setCurrentOrg } = useOrg();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    clearPendingInvite();
    if (!inviteId) return;
    let cancelled = false;
    setState({ kind: "loading" });
    getInvitePreview(inviteId)
      .then((invite) => {
        if (!cancelled) setState({ kind: "ready", invite });
      })
      .catch((error: Error) => {
        if (!cancelled) setState({ kind: "error", error });
      });
    return () => {
      cancelled = true;
    };
  }, [inviteId]);

  const openOrg = async (slug: string, toast?: string) => {
    setCurrentOrg(slug);
    await refreshMe();
    navigate("/", { replace: true });
    if (toast) ToastQueue.positive(toast, { timeout: 5000 });
  };

  const accept = async (invite: InvitePreview) => {
    setBusy("accept");
    setActionError(null);
    try {
      const result = await acceptInvite(invite.invite_id);
      await openOrg(result.org_slug, `Welcome to ${invite.org_name}`);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Failed to accept invite");
      setBusy(null);
    }
  };

  const decline = async (invite: InvitePreview) => {
    setBusy("decline");
    setActionError(null);
    try {
      await declineInvite(invite.invite_id);
      await refreshMe();
      navigate("/", { replace: true });
      ToastQueue.neutral(`Declined the invite to ${invite.org_name}`, { timeout: 5000 });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Failed to decline invite");
      setBusy(null);
    }
  };

  const switchAccount = () => {
    if (inviteId) rememberPendingInvite(inviteId);
    signOut();
  };

  const goHome = () => navigate("/", { replace: true });

  if (state.kind === "loading") {
    return (
      <div className={wrapper}>
        <ProgressCircle isIndeterminate aria-label="Loading invite" />
      </div>
    );
  }

  if (state.kind === "error") {
    const err = state.error;
    const code = err instanceof ApiError ? err.code : undefined;
    if (code === "email_mismatch") {
      const invitedEmail = err instanceof ApiError ? String(err.details.invited_email ?? "") : "";
      return (
        <div className={wrapper}>
          <div className={card}>
            <Heading level={2}>This invite is for another account</Heading>
            <Text>
              It was sent to {invitedEmail || "a different email address"}, but you're signed in as{" "}
              <strong>{user?.email}</strong>.
            </Text>
            <div className={actions}>
              {env.authMode === "ims" && (
                <Button variant="accent" onPress={switchAccount}>
                  Switch account
                </Button>
              )}
              <Button variant="secondary" onPress={goHome}>
                Go to Caramelo
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className={wrapper}>
        <div className={card}>
          <Heading level={2}>Invite unavailable</Heading>
          <InlineAlert variant="negative">{err.message}</InlineAlert>
          <div className={actions}>
            <Button variant="secondary" onPress={goHome}>
              Go to Caramelo
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const { invite } = state;
  const expiry = inviteExpiryLabel(invite.expires_at);

  if (invite.status !== "pending") {
    const canOpen = invite.status === "accepted" && invite.current_role !== null;
    return (
      <div className={wrapper}>
        <div className={card}>
          <Heading level={2}>{invite.org_name}</Heading>
          <Text>{CLOSED_MESSAGES[invite.status]}</Text>
          <div className={actions}>
            {canOpen ? (
              <Button variant="accent" onPress={() => openOrg(invite.org_slug)}>
                {`Open ${invite.org_name}`}
              </Button>
            ) : (
              <Button variant="secondary" onPress={goHome}>
                Go to Caramelo
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={wrapper}>
      <div className={card}>
        <Heading level={2}>Join {invite.org_name}</Heading>
        <Text>
          <strong>{invite.inviter_label}</strong> invited you to join <strong>{invite.org_name}</strong> on
          Caramelo as <strong>{invite.role}</strong>.
        </Text>
        {invite.current_role && (
          <InlineAlert variant="informative">
            You're already a member of this org as {invite.current_role}. Accepting keeps your current role.
          </InlineAlert>
        )}
        {expiry && <Text styles={style({ color: "gray-700" })}>{expiry}</Text>}
        {actionError && <InlineAlert variant="negative">{actionError}</InlineAlert>}
        <div className={actions}>
          <Button variant="accent" onPress={() => accept(invite)} isPending={busy === "accept"} isDisabled={busy !== null}>
            Accept
          </Button>
          <Button
            variant="secondary"
            onPress={() => decline(invite)}
            isPending={busy === "decline"}
            isDisabled={busy !== null}
          >
            Decline
          </Button>
        </div>
      </div>
    </div>
  );
}
