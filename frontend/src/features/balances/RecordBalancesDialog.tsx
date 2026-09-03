import { useState } from "react";
import { Button } from "@/ui/primitives/Button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
} from "@/ui/primitives/Dialog";
import { Field, Input } from "@/ui/primitives/Field";
import { useRecordBalances } from "@/api/queries/balances";
import type { Account } from "@/api/queries/accounts";
import { toDecimalString } from "@/money/Money";

/**
 * Appends a new snapshot per account rather than overwriting a cell — which is
 * the whole reason balances can be plotted (PRODUCT.md §5.6).
 */
export function RecordBalancesDialog({ accounts }: { accounts: readonly Account[] }) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const record = useRecordBalances();

  const initial = (account: Account) =>
    values[account.id] ?? toDecimalString(account.balance).replace(/\.0+$/, "");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Record today's balances</Button>
      </DialogTrigger>
      <DialogContent
        title="Record today's balances"
        description="Appends one snapshot per account. Previous readings are kept."
      >
        <DialogBody>
          {accounts.map((account) => (
            <Field
              key={account.id}
              label={`${account.nickname} · ${account.institution}`}
              hint={
                account.threshold
                  ? `${account.thresholdMode === "floor" ? "Floor" : "Target"} ${toDecimalString(account.threshold).replace(/\.0+$/, "")}`
                  : undefined
              }
            >
              <Input
                inputMode="decimal"
                value={initial(account)}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [account.id]: event.target.value }))
                }
              />
            </Field>
          ))}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <Button
            size="sm"
            disabled={record.isPending}
            onClick={() =>
              record.mutate(
                {
                  balances: accounts.map((account) => ({
                    accountId: account.id,
                    amount: initial(account),
                  })),
                },
                { onSuccess: () => setOpen(false) },
              )
            }
          >
            {record.isPending ? "Recording…" : "Record"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
