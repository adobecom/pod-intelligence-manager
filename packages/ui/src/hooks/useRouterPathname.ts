import { useSyncExternalStore } from "react";
import { router } from "../router";

/** Current router pathname for components rendered outside <RouterProvider>. */
export function useRouterPathname(): string {
  return useSyncExternalStore(
    (onChange) => router.subscribe(onChange),
    () => router.state.location.pathname,
  );
}
