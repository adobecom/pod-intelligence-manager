import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Provider } from "@react-spectrum/s2";

export type ColorScheme = "light" | "dark";

const STORAGE_KEY = "caramelo.colorScheme";

interface ColorSchemeValue {
  scheme: ColorScheme;
  toggle: () => void;
}

const ColorSchemeContext = createContext<ColorSchemeValue>({ scheme: "light", toggle: () => {} });

function storedScheme(): ColorScheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/** Light by default; the choice persists per browser. */
export function ColorSchemeProvider({ children }: { children: ReactNode }) {
  const [scheme, setScheme] = useState<ColorScheme>(storedScheme);

  useEffect(() => {
    // page.css reads this attribute, so the document background and light-dark() tokens follow the choice.
    document.documentElement.dataset.colorScheme = scheme;
    try {
      localStorage.setItem(STORAGE_KEY, scheme);
    } catch {
      // Storage can be unavailable (private mode); the choice then lasts for the session.
    }
  }, [scheme]);

  const toggle = () => setScheme((s) => (s === "light" ? "dark" : "light"));

  return (
    <ColorSchemeContext.Provider value={{ scheme, toggle }}>
      <Provider colorScheme={scheme} background="base">
        {children}
      </Provider>
    </ColorSchemeContext.Provider>
  );
}

export function useColorScheme(): ColorSchemeValue {
  return useContext(ColorSchemeContext);
}
