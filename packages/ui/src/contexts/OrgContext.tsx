import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { setOrgCountGetter, setOrgSlugGetter } from "../services/api";
import { useAuth, type MeOrgSummary } from "./AuthContext";

const ORG_STORAGE_KEY = "pim.currentOrgSlug";

export interface OrgContextValue {
  currentOrg: MeOrgSummary | null;
  orgs: MeOrgSummary[];
  /** Switch org. A slug not in `orgs` yet (e.g. just joined) is applied once it appears. */
  setCurrentOrg: (slug: string) => void;
  hasNoOrgs: boolean;
}

const OrgContext = createContext<OrgContextValue | undefined>(undefined);

function readStoredSlug(): string | null {
  try {
    return window.localStorage.getItem(ORG_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredSlug(slug: string | null): void {
  try {
    if (slug) window.localStorage.setItem(ORG_STORAGE_KEY, slug);
    else window.localStorage.removeItem(ORG_STORAGE_KEY);
  } catch {
    // ignore quota / private-mode failures
  }
}

export function OrgProvider({ children }: { children: ReactNode }) {
  const { orgs, isAuthenticated } = useAuth();
  const [currentSlug, setCurrentSlug] = useState<string | null>(() => readStoredSlug());
  const [requestedSlug, setRequestedSlug] = useState<string | null>(null);

  // When the org list changes (fresh login, invite accepted, etc.), reconcile
  // the stored slug: drop it if the user is no longer a member, fall back to
  // the first org if nothing is selected.
  useEffect(() => {
    if (!isAuthenticated || orgs.length === 0) {
      if (currentSlug !== null) {
        setCurrentSlug(null);
        writeStoredSlug(null);
      }
      return;
    }
    if (requestedSlug && orgs.some((o) => o.slug === requestedSlug)) {
      setRequestedSlug(null);
      if (requestedSlug !== currentSlug) {
        setCurrentSlug(requestedSlug);
        writeStoredSlug(requestedSlug);
      }
      return;
    }
    const stillMember = currentSlug && orgs.some((o) => o.slug === currentSlug);
    if (!stillMember) {
      const next = orgs[0].slug;
      setCurrentSlug(next);
      writeStoredSlug(next);
    }
  }, [isAuthenticated, orgs, currentSlug, requestedSlug]);

  const slugRef = useRef<string | null>(currentSlug);
  slugRef.current = currentSlug;
  const orgCountRef = useRef(orgs.length);
  orgCountRef.current = orgs.length;

  useEffect(() => {
    setOrgSlugGetter(() => slugRef.current);
    setOrgCountGetter(() => orgCountRef.current);
    return () => {
      setOrgSlugGetter(null);
      setOrgCountGetter(null);
    };
  }, []);

  const setCurrentOrg = useCallback(
    (slug: string) => {
      if (!orgs.some((o) => o.slug === slug)) {
        setRequestedSlug(slug);
        return;
      }
      setRequestedSlug(null);
      setCurrentSlug(slug);
      writeStoredSlug(slug);
    },
    [orgs],
  );

  const currentOrg = useMemo(
    () => orgs.find((o) => o.slug === currentSlug) ?? null,
    [orgs, currentSlug],
  );

  const value = useMemo<OrgContextValue>(
    () => ({
      currentOrg,
      orgs,
      setCurrentOrg,
      hasNoOrgs: isAuthenticated && orgs.length === 0,
    }),
    [currentOrg, orgs, setCurrentOrg, isAuthenticated],
  );

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgContextValue {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error("useOrg must be used within <OrgProvider>");
  return ctx;
}
