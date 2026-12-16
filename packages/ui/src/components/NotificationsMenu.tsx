import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  ActionButton,
  DialogTrigger,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  NotificationBadge,
  Popover,
  Text,
  ToastQueue,
} from "@react-spectrum/s2";
import Bell from "@react-spectrum/s2/icons/Bell";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { useAuth } from "../contexts/AuthContext";
import { inviteExpiryLabel, invitePath } from "../services/pendingInvite";

const emptyState = style({
  display: "flex",
  flexDirection: "column",
  gap: 4,
  padding: 16,
  minWidth: 240,
});

/** Top-bar notifications bell. Pending org invites are currently its only source. */
export function NotificationsMenu() {
  const { pendingInvites } = useAuth();
  const navigate = useNavigate();
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const ids = new Set(pendingInvites.map((i) => i.invite_id));
    // The first list is what the user already had at sign-in; only toast later arrivals.
    if (seen.current) {
      for (const invite of pendingInvites) {
        if (seen.current.has(invite.invite_id)) continue;
        ToastQueue.info(`${invite.inviter_label} invited you to join ${invite.org_name}`, {
          actionLabel: "Review",
          onAction: () => navigate(invitePath(invite.invite_id)),
          shouldCloseOnAction: true,
          timeout: 8000,
        });
      }
    }
    seen.current = ids;
  }, [pendingInvites, navigate]);

  const count = pendingInvites.length;
  const label = count === 0 ? "Notifications" : `Notifications, ${count} new`;

  const bell = (
    <ActionButton isQuiet aria-label={label}>
      <Bell />
      {count > 0 && <NotificationBadge value={count} />}
    </ActionButton>
  );

  if (count === 0) {
    return (
      <DialogTrigger>
        {bell}
        <Popover hideArrow placement="bottom end" aria-label="Notifications">
          <div className={emptyState}>
            <Text styles={style({ font: "title-sm" })}>You're all caught up</Text>
            <Text styles={style({ font: "body-sm", color: "neutral-subdued" })}>
              New notifications will appear here.
            </Text>
          </div>
        </Popover>
      </DialogTrigger>
    );
  }

  return (
    <MenuTrigger>
      {bell}
      <Menu onAction={(key) => navigate(invitePath(String(key)))} UNSAFE_style={{ minWidth: 280 }}>
        <MenuSection aria-label="Notifications">
          {pendingInvites.map((invite) => {
            const expiry = inviteExpiryLabel(invite.expires_at);
            return (
              <MenuItem key={invite.invite_id} id={invite.invite_id} textValue={`Join ${invite.org_name}`}>
                <Text slot="label">Join {invite.org_name}</Text>
                <Text slot="description">
                  {invite.inviter_label} · {invite.role}
                  {expiry ? ` · ${expiry}` : ""}
                </Text>
              </MenuItem>
            );
          })}
        </MenuSection>
      </Menu>
    </MenuTrigger>
  );
}
