import { Card, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Sparkline } from "@/ui/charts/Sparkline";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { isBelowFloor, type Account } from "@/api/queries/accounts";
import type { BalancePoint } from "@/api/queries/balances";
import { subtract, toNumber } from "@/money/Money";

/**
 * A sparkline per account, the balance a year ago and now, the change, the
 * floor or target, and a status (PRODUCT.md §5.6).
 *
 * Status is where the model matters: a floor breach is a problem; being below an
 * accumulation target is normal.
 */
export function AccountSparklines({
  accounts,
  history,
  isLoading,
}: {
  accounts: readonly Account[];
  history: readonly BalancePoint[];
  isLoading: boolean;
}) {
  return (
    <Card>
      <CardHeader title="By account" subtitle={`${accounts.length} accounts`} />
      {isLoading ? (
        <TableSkeleton rows={4} columns={7} />
      ) : (
        <Table caption="Account balances over twelve months with floor or target status">
          <THead>
            <tr>
              <TH>Account</TH>
              <TH>Twelve months</TH>
              <TH align="right">A year ago</TH>
              <TH align="right">Now</TH>
              <TH align="right">Change</TH>
              <TH align="right" className="hidden md:table-cell">Floor / target</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {accounts.map((account) => {
              const series = history
                .filter((point) => point.accountId === account.id)
                .sort((a, b) => a.month.localeCompare(b.month));
              const values = series.map((point) => toNumber(point.balance));
              const first = series[0]?.balance;
              const breach = isBelowFloor(account);

              return (
                <TR key={account.id}>
                  <TD>
                    <span className="font-medium">{account.nickname}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {account.institution}
                    </span>
                  </TD>
                  <TD>
                    <Sparkline
                      values={values}
                      accent="cat-savings"
                      label={`${account.nickname} balance`}
                    />
                  </TD>
                  <TD align="right" mono>
                    {first ? <Amount value={first} compact /> : "—"}
                  </TD>
                  <TD align="right" mono>
                    <Amount value={account.balance} />
                  </TD>
                  <TD align="right" mono>
                    {first ? <Delta value={subtract(account.balance, first)} compact /> : "—"}
                  </TD>
                  <TD align="right" mono className="hidden md:table-cell">
                    {account.threshold ? (
                      <span className="inline-flex items-center gap-1.5 justify-end">
                        <Amount value={account.threshold} compact />
                        <Badge variant="outline">
                          {account.thresholdMode === "floor" ? "Floor" : "Target"}
                        </Badge>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TD>
                  <TD>
                    {account.status === "dormant" ? (
                      <Badge variant="brass">Dormant</Badge>
                    ) : breach ? (
                      <Badge variant="loss">Below floor</Badge>
                    ) : account.thresholdMode === "target" ? (
                      <Badge variant="secondary">Accumulating</Badge>
                    ) : (
                      <Badge variant="gain">Above floor</Badge>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
