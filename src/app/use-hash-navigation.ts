import { useEffect, useState } from "react";
import type { Page } from "../shared/types";
import { NAV } from "./navigation";

/** Keep route and mobile navigation state in the shell; support existing deep links and browser history. */
export function useHashNavigation() {
  const [page, setPage] = useState<Page>(() =>
    NAV.some((n) => n.id === location.hash.slice(1))
      ? (location.hash.slice(1) as Page)
      : "overview",
  );
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    /** Ignore unknown hashes and close navigation after a valid history transition. */
    const changed = () => {
      const next = location.hash.slice(1);
      if (NAV.some((n) => n.id === next)) {
        setPage(next as Page);
        setMenuOpen(false);
      }
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  /** Route changes retain vehicle identity and close only navigation presentation state. */
  function go(next: Page) {
    location.hash = next;
    setPage(next);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  return { page, go, menuOpen, setMenuOpen };
}
/** Explicit shell contract keeps navigation separate from account state. */
export type HashNavigation = ReturnType<typeof useHashNavigation>;
