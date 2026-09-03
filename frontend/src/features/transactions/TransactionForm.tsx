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
import { useAddTransaction } from "@/api/queries/transactions";
import { CATEGORY_KEYS, REGISTRY } from "@/domain/categories/registry";

const schema = z.object({
  date: z.string().min(1, "Pick a date"),
  kind: z.enum(["buy", "sell", "dividend", "interest", "deposit", "withdrawal", "fee"]),
  categoryKey: z.string().min(1, "Pick a category"),
  instrument: z.string(),
  broker: z.string().min(1, "Name the broker or institution"),
  quantity: z.string(),
  // Amounts stay strings all the way to the API. Parsing to a float here is
  // exactly the mistake the Money type exists to prevent.
  amount: z.string().regex(/^-?\d*\.?\d+$/, "Enter an amount, e.g. -25000"),
  note: z.string(),
});

type FormValues = z.infer<typeof schema>;

export function TransactionForm() {
  const [open, setOpen] = useState(false);
  const add = useAddTransaction();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      date: new Date().toISOString().slice(0, 10),
      kind: "buy",
      categoryKey: "equity-indian",
      instrument: "",
      broker: "",
      quantity: "",
      amount: "",
      note: "",
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">+ Add transaction</Button>
      </DialogTrigger>
      <DialogContent
        title="Add a transaction"
        description="Holdings and cost basis recompute from this entry."
      >
        <form
          onSubmit={form.handleSubmit((values) =>
            add.mutate(
              {
                ...values,
                instrument: values.instrument || null,
                quantity: values.quantity || null,
              },
              { onSuccess: () => (setOpen(false), form.reset()) },
            ),
          )}
        >
          <DialogBody>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" error={form.formState.errors.date?.message}>
                <Input type="date" {...form.register("date")} />
              </Field>

              <Field label="Kind">
                <Select
                  value={form.watch("kind")}
                  onValueChange={(value) => form.setValue("kind", value as FormValues["kind"])}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["buy", "sell", "dividend", "interest", "deposit", "withdrawal", "fee"].map(
                      (kind) => (
                        <SelectItem key={kind} value={kind}>
                          {kind}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field label="Category">
              <Select
                value={form.watch("categoryKey")}
                onValueChange={(value) => form.setValue("categoryKey", value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_KEYS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {REGISTRY[key].title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Instrument" hint="Leave blank for a cash movement">
                <Input placeholder="RELIANCE" {...form.register("instrument")} />
              </Field>
              <Field label="Broker" error={form.formState.errors.broker?.message}>
                <Input placeholder="Zerodha" {...form.register("broker")} />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity" hint="Up to eight decimal places">
                <Input inputMode="decimal" placeholder="20" {...form.register("quantity")} />
              </Field>
              <Field
                label="Amount"
                hint="Negative for money out"
                error={form.formState.errors.amount?.message}
              >
                <Input inputMode="decimal" placeholder="-57728" {...form.register("amount")} />
              </Field>
            </div>

            <Field label="Note">
              <Textarea placeholder="SIP top-up" {...form.register("note")} />
            </Field>
          </DialogBody>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" size="sm" disabled={add.isPending}>
              {add.isPending ? "Recording…" : "Record"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
