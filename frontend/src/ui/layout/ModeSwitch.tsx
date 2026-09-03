import { useNavigate } from "react-router-dom";
import { ToggleGroup, ToggleGroupItem } from "@/ui/primitives/Toggle";
import { MODE_LABEL, useModeStore, type Mode } from "@/app/mode";

/**
 * Switching mode swaps the tab strip and the rail, and returns to that mode's
 * last tab (PRODUCT.md §9). The mode itself is the first URL segment.
 */
export function ModeSwitch({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const lastPath = useModeStore((s) => s.lastPath);

  return (
    <ToggleGroup
      type="single"
      value={mode}
      onValueChange={(next) => {
        if (!next || next === mode) return;
        const target = next as Mode;
        navigate(`/${target}${lastPath[target] ? `/${lastPath[target]}` : ""}`);
      }}
      aria-label="Switch between net worth and income"
    >
      {(Object.keys(MODE_LABEL) as Mode[]).map((value) => (
        <ToggleGroupItem key={value} value={value}>
          {MODE_LABEL[value]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
