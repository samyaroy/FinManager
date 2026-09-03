import { NavLink } from "react-router-dom";
import { cn } from "@/lib/cn";
import { tabsFor, type Mode } from "@/app/mode";

/**
 * Styled as shadcn's `Tabs` (DESIGN.md §5) but built from `NavLink`s rather than
 * Radix Tabs: a tab here is a route, not local state, so the active tab has to
 * be derived from the URL and each tab has to be a real link you can open in a
 * new window. Clicking one also clears any rail selection by navigating away.
 */
export function TabStrip({ mode }: { mode: Mode }) {
  const tabs = tabsFor(mode);

  return (
    <nav
      aria-label={`${mode} sections`}
      className="inline-flex items-center gap-px rounded-lg bg-secondary border border-border-soft p-[3px] overflow-x-auto max-w-full"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.key}
          to={`/${mode}${tab.path ? `/${tab.path}` : ""}`}
          end={tab.path === ""}
          className={({ isActive }) =>
            cn(
              "rounded-md px-2.5 h-[26px] inline-flex items-center text-[12.5px] font-medium whitespace-nowrap transition-colors",
              "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1",
              isActive
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
