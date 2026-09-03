import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useCreateSavingsAccount } from "@/api/queries/accounts";
import type { NewSavingsAccountInput } from "@/api/schema";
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

const decimal = /^\d+(?:\.\d+)?$/;
const schema = z
  .object({
    institution: z.string().trim().min(1, "Enter the bank name"),
    nickname: z.string().trim().min(1, "Give this account a name"),
    accountNumber: z
      .string()
      .trim()
      .refine((value) => value === "" || /^[0-9]{4,34}$/.test(value), "Use 4–34 digits"),
    ifsc: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(value.toUpperCase()),
        "Enter a valid IFSC",
      ),
    branch: z.string(),
    holder: z.enum(["first", "second", "joint"]),
    purpose: z.string(),
    thresholdMode: z.enum(["none", "floor", "target"]),
    threshold: z
      .string()
      .trim()
      .refine((value) => value === "" || decimal.test(value), "Enter an amount"),
    openingBalance: z.string().trim().regex(decimal, "Enter the current balance"),
    openedOn: z.string(),
    balanceAsOf: z.string().min(1, "Pick the balance date"),
  })
  .superRefine((values, context) => {
    if (values.thresholdMode !== "none" && !values.threshold) {
      context.addIssue({
        code: "custom",
        path: ["threshold"],
        message: "Enter the floor or target amount",
      });
    }
  });

type FormValues = z.infer<typeof schema>;

export function AddSavingsAccountDialog() {
  const [open, setOpen] = useState(false);
  const create = useCreateSavingsAccount();
  const today = new Date().toISOString().slice(0, 10);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      institution: "",
      nickname: "",
      accountNumber: "",
      ifsc: "",
      branch: "",
      holder: "first",
      purpose: "",
      thresholdMode: "none",
      threshold: "",
      openingBalance: "0",
      openedOn: "",
      balanceAsOf: today,
    },
  });
  const thresholdMode = form.watch("thresholdMode");

  const submit = (values: FormValues) => {
    const payload: NewSavingsAccountInput = {
      ...values,
      accountNumber: values.accountNumber || null,
      ifsc: values.ifsc ? values.ifsc.toUpperCase() : null,
      threshold: values.thresholdMode === "none" ? null : values.threshold,
      openedOn: values.openedOn || null,
    };
    create.mutate(payload, {
      onSuccess: () => {
        setOpen(false);
        form.reset({ ...form.formState.defaultValues, balanceAsOf: today });
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          + Add savings account
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Add savings account"
        description="Account number and IFSC are encrypted before they are stored. Only the last four digits are displayed."
      >
        <form onSubmit={form.handleSubmit(submit)}>
          <DialogBody>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Bank" error={form.formState.errors.institution?.message}>
                <Input placeholder="HDFC Bank" {...form.register("institution")} />
              </Field>
              <Field label="Account name" error={form.formState.errors.nickname?.message}>
                <Input placeholder="Emergency fund" {...form.register("nickname")} />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Account number"
                hint="Optional; stored encrypted"
                error={form.formState.errors.accountNumber?.message}
              >
                <Input inputMode="numeric" autoComplete="off" {...form.register("accountNumber")} />
              </Field>
              <Field label="IFSC" error={form.formState.errors.ifsc?.message}>
                <Input
                  autoCapitalize="characters"
                  placeholder="HDFC0001234"
                  {...form.register("ifsc")}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Branch">
                <Input placeholder="Salt Lake" {...form.register("branch")} />
              </Field>
              <Field label="Holder">
                <Select
                  value={form.watch("holder")}
                  onValueChange={(value) =>
                    form.setValue("holder", value as FormValues["holder"])
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="first">Self</SelectItem>
                    <SelectItem value="second">Second holder</SelectItem>
                    <SelectItem value="joint">Joint</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field label="Purpose">
              <Textarea placeholder="Emergency fund, household bills, salary…" {...form.register("purpose")} />
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Balance rule">
                <Select
                  value={thresholdMode}
                  onValueChange={(value) => {
                    const mode = value as FormValues["thresholdMode"];
                    form.setValue("thresholdMode", mode);
                    if (mode === "none") form.setValue("threshold", "");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No threshold</SelectItem>
                    <SelectItem value="floor">Minimum floor</SelectItem>
                    <SelectItem value="target">Savings target</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label={thresholdMode === "target" ? "Target amount" : "Floor amount"}
                error={form.formState.errors.threshold?.message}
              >
                <Input
                  inputMode="decimal"
                  placeholder={thresholdMode === "none" ? "Not used" : "100000"}
                  disabled={thresholdMode === "none"}
                  {...form.register("threshold")}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Current balance"
                error={form.formState.errors.openingBalance?.message}
              >
                <Input inputMode="decimal" {...form.register("openingBalance")} />
              </Field>
              <Field label="Balance as at" error={form.formState.errors.balanceAsOf?.message}>
                <Input type="date" {...form.register("balanceAsOf")} />
              </Field>
            </div>

            <Field label="Account opened" hint="Optional">
              <Input type="date" {...form.register("openedOn")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" size="sm" disabled={create.isPending}>
              {create.isPending ? "Adding…" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
