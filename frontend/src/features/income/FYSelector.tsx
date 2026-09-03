import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/ui/primitives/Field";
import { useFY } from "@/app/FYProvider";

/** The financial year selector: current plus prior years (PRODUCT.md §6.1). */
export function FYSelector() {
  const { fy, options, setStartYear } = useFY();

  return (
    <Select
      value={String(fy.startYear)}
      onValueChange={(value) => setStartYear(Number(value))}
    >
      <SelectTrigger className="w-[132px]" aria-label="Financial year">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.startYear} value={String(option.startYear)}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
