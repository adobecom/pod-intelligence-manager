import { useNavigate } from "react-router-dom";
import { Picker, PickerItem, PickerSection } from "@react-spectrum/s2";
import { useOrg } from "../contexts/OrgContext";

const NEW_ORG = "__new_org__";

export function OrgSwitcher({ onCreateOrg }: { onCreateOrg: () => void }) {
  const { orgs, currentOrg, setCurrentOrg } = useOrg();
  const navigate = useNavigate();
  if (orgs.length === 0) return null;
  return (
    <Picker
      label="Organization"
      labelPosition="side"
      isQuiet
      selectedKey={currentOrg?.slug ?? null}
      onSelectionChange={(key) => {
        const slug = String(key);
        if (slug === NEW_ORG) {
          onCreateOrg();
        } else if (slug !== currentOrg?.slug) {
          setCurrentOrg(slug);
          navigate("/");
        }
      }}
    >
      <PickerSection aria-label="Your organizations">
        {orgs.map((o) => (
          <PickerItem key={o.slug} id={o.slug} textValue={o.name}>
            {o.name}
          </PickerItem>
        ))}
      </PickerSection>
      <PickerSection aria-label="Actions">
        <PickerItem id={NEW_ORG} textValue="New organization">
          New organization…
        </PickerItem>
      </PickerSection>
    </Picker>
  );
}
