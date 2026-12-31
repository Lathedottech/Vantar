import { useCallback, useEffect, useState } from "react";

/**
 * Minimal client-side navigation (B-016). The paths passed to navigate come from our own route table,
 * never from user input. Amplify Hosting rewrites unknown paths to index.html, so deep links load.
 */
export function useBrowserPath(): [string, (path: string, options?: { replace?: boolean }) => void] {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    if (options?.replace === true) window.history.replaceState(null, "", to);
    else window.history.pushState(null, "", to);
    setPath(to);
  }, []);

  return [path, navigate];
}
