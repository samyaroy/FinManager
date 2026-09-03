import { useEffect } from "react";
import { Outlet, useLocation, useParams } from "react-router-dom";
import { Eye, EyeOff, Menu, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/ui/primitives/Button";
import { Sheet, SheetContent, SheetTrigger } from "@/ui/primitives/Sheet";
import { ModeSwitch } from "./ModeSwitch";
import { TabStrip } from "./TabStrip";
import { Rail } from "./Rail";
import { useAllocation } from "@/api/queries/networth";
import { useIncomeSummary } from "@/api/queries/income";
import { useModeStore, type Mode } from "@/app/mode";
import { usePrivacyStore } from "@/app/privacy";
import { applyTheme, useThemeStore } from "@/app/theme";
import { useFY } from "@/app/FYProvider";
import { useLivePrices } from "@/api/stream";

/**
 * The persistent chrome (PRODUCT.md §4).
 *
 * Grid is `212px 1fr`; below `lg` it collapses to one column and the rail moves
 * into a sheet (DESIGN.md §7).
 */
export function AppShell({ mode }: { mode: Mode }) {
  const location = useLocation();
  const params = useParams();
  const rememberPath = useModeStore((s) => s.rememberPath);
  const { blurred, toggle, applyModeDefault } = usePrivacyStore();
  const { choice, cycle } = useThemeStore();
  const { fy } = useFY();

  const allocation = useAllocation();
  const income = useIncomeSummary(fy.label);
  useLivePrices(true);

  // Income mode defaults the blur on until the user says otherwise.
  useEffect(() => applyModeDefault(mode), [mode, applyModeDefault]);

  useEffect(() => {
    document.body.dataset.blur = blurred ? "on" : "off";
  }, [blurred]);

  useEffect(() => {
    applyTheme(choice);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme(choice);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [choice]);

  // Remember where each mode was, so switching back returns you there.
  useEffect(() => {
    const tail = location.pathname.replace(`/${mode}`, "").replace(/^\//, "");
    rememberPath(mode, tail);
  }, [location.pathname, mode, rememberPath]);

  const railProps = {
    mode,
    allocation: allocation.data,
    income: income.data,
    isLoading: mode === "income" ? income.isLoading : allocation.isLoading,
  };

  const ThemeIcon = choice === "system" ? Monitor : choice === "dark" ? Moon : Sun;

  return (
    <div className="grid lg:grid-cols-[212px_1fr] min-h-screen">
      <aside className="hidden lg:block border-r border-border bg-card/40 sticky top-0 h-screen overflow-y-auto">
        <div className="px-3 pt-4">
          <p className="font-display font-bold text-[15px] tracking-tight">Super Money</p>
          <p className="text-[11px] text-muted-foreground">Net worth and income</p>
        </div>
        <Rail {...railProps} />
      </aside>

      <div className="min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-2.5 px-4 lg:px-6 py-2.5 border-b border-border bg-background/95 backdrop-blur">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="lg:hidden" aria-label="Open categories">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent title="Categories">
              <div className="px-3 pt-4">
                <p className="font-display font-bold text-[15px] tracking-tight">Super Money</p>
              </div>
              <Rail {...railProps} />
            </SheetContent>
          </Sheet>

          <TabStrip mode={mode} />

          <div className="ml-auto flex items-center gap-2">
            <ModeSwitch mode={mode} />
            <Button
              variant="outline"
              size="sm"
              onClick={toggle}
              aria-pressed={blurred}
              className={blurred ? "bg-accent text-accent-foreground" : undefined}
            >
              {blurred ? <EyeOff /> : <Eye />}
              <span className="hidden sm:inline">{blurred ? "Blurred" : "Blur"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={cycle}
              aria-label={`Theme: ${choice}. Click to change.`}
            >
              <ThemeIcon />
              <span className="hidden sm:inline capitalize">{choice}</span>
            </Button>
          </div>
        </header>

        <main className="w-full max-w-[1240px] px-4 lg:px-6 pt-6 pb-16 flex flex-col gap-4">
          <Outlet key={params.categoryKey ?? location.pathname} />
        </main>
      </div>
    </div>
  );
}
