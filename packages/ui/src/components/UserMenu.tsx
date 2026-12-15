import { useNavigate } from "react-router-dom";
import { ActionButton, MenuTrigger, Menu, MenuItem, MenuSection, Text } from "@react-spectrum/s2";
import Leave from "@react-spectrum/s2/icons/Leave";
import Contrast from "@react-spectrum/s2/icons/Contrast";
import ViewGrid from "@react-spectrum/s2/icons/ViewGrid";
import { useAuth } from "../contexts/AuthContext";
import { useColorScheme } from "../contexts/ColorSchemeContext";

interface UserMenuProps {
  onSignOut: () => void;
}

export function UserMenu({ onSignOut }: UserMenuProps) {
  const { user } = useAuth();
  const { scheme, toggle: toggleScheme } = useColorScheme();
  const navigate = useNavigate();

  const displayName = user?.display_name ?? user?.email ?? "";

  const handleAction = (key: React.Key) => {
    const k = String(key);
    if (k === "signout") {
      onSignOut();
    } else if (k === "scheme") {
      toggleScheme();
    } else if (k === "classic") {
      navigate("/org");
    }
  };

  return (
    <MenuTrigger>
      <ActionButton isQuiet aria-label="User menu">
        <Text>{displayName}</Text>
      </ActionButton>

      <Menu onAction={handleAction} UNSAFE_style={{ minWidth: 220 }}>
        <MenuSection aria-label="Actions">
          <MenuItem id="scheme" textValue={scheme === "light" ? "Dark theme" : "Light theme"}>
            <Contrast />
            <Text slot="label">{scheme === "light" ? "Dark theme" : "Light theme"}</Text>
          </MenuItem>
          <MenuItem id="classic" textValue="Classic dashboard">
            <ViewGrid />
            <Text slot="label">Classic dashboard</Text>
            <Text slot="description">Pods, knowledge graph and org settings</Text>
          </MenuItem>
          <MenuItem id="signout" textValue="Sign out">
            <Leave />
            <Text slot="label">Sign out</Text>
          </MenuItem>
        </MenuSection>
      </Menu>
    </MenuTrigger>
  );
}
