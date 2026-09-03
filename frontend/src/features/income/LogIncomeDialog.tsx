import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/ui/primitives/Button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
} from "@/ui/primitives/Dialog";
import {
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@/ui/primitives/Field";
import { INCOME_KIND_LABEL, useLogIncome } from "@/api/queries/income";
import type { IncomeKind } from "@/api/schema";

const schema = z.object({
  date: z.string().min(1, "Pick a date"),
  kind: z.enum([
    "salary",
    "professional",
    "interest",
    "coupon",
    "dividend",
    "capital_gain",
    "reimbursement",
    "other",
  ]),
  payer: z.string().min(1, "Who paid this?"),
  gross: z.string().regex(/^\d*\.?\d+$/, "Enter an amount"),
  tds: z.string().regex(/^\d*\.?\d*$/, "Enter an amount or leave blank"),
  tdsSection: z.string(),
  taxable: z.boolean(),
  note: z.string(),
});

type FormValues = z.infer<typeof schema>;

/** Kind, payer, gross, TDS section and amount, date, taxable flag, note. */
export function LogIncomeDialog() {
  const [open, setOpen] = useState(false);
  const log = useLogIncome();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      date: new Date().toISOString().slice(0, 10),
      kind: "salary",
      payer: "",
      gross: "",
      tds: "0",
      tdsSection: "",
      taxable: true,
      note: "",
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">+ Log income</Button>
      </DialogTrigger>
      <DialogContent
        title="Log income"
        description="Entries logged here are tagged manual. Interest, coupons and dividends post themselves."
      >
        <form
          onSubmit={form.handleSubmit((values) =>
            log.mutate(
              { ...values, tds: values.tds || "0", tdsSection: values.tdsSection || null },
              { onSuccess: () => (setOpen(false), form.reset()) },
            ),
          )}
        >
          <DialogBody>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kind">
                <Select
                  value={form.watch("kind")}
                  onValueChange={(value) => form.setValue("kind", value as IncomeKind)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(INCOME_KIND_LABEL) as IncomeKind[]).map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {INCOME_KIND_LABEL[kind]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Date" error={form.formState.errors.date?.message}>
                <Input type="date" {...form.register("date")} />
              </Field>
            </div>

            <Field label="Payer" error={form.formState.errors.payer?.message}>
              <Input placeholder="Employer or client name" {...form.register("payer")} />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Gross" error={form.formState.errors.gross?.message}>
                <Input inputMode="decimal" placeholder="246000" {...form.register("gross")} />
              </Field>
              <Field label="TDS deducted">
                <Input inputMode="decimal" placeholder="0" {...form.register("tds")} />
              </Field>
            </div>

            <Field
              label="TDS section"
              hint="192 salary · 194J professional · 194A interest · 193 coupons"
            >
              <Input placeholder="192" {...form.register("tdsSection")} />
            </Field>

            <Field label="Taxable" hint="Reimbursements are logged but not taxed">
              <label className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="size-3.5 accent-[var(--primary)]"
                  {...form.register("taxable")}
                />
                Counts towards taxable income
              </label>
            </Field>

            <Field label="Note">
              <Textarea placeholder="Net credited to the salary account" {...form.register("note")} />
            </Field>
          </DialogBody>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" size="sm" disabled={log.isPending}>
              {log.isPending ? "Logging…" : "Log income"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
