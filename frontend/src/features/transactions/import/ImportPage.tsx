import { useState } from "react";
import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { Badge } from "@/ui/primitives/Badge";
import { Button } from "@/ui/primitives/Button";
import { PageHeading, SplitRow } from "@/ui/layout/Panels";
import { BROKER_MAPS } from "./mappers";
import { cn } from "@/lib/cn";

/**
 * The import path shown instead of a blank table: broker CSV, CAS upload, or
 * manual entry (PRODUCT.md §8).
 */
export default function ImportPage() {
  const [selected, setSelected] = useState(BROKER_MAPS[0].id);
  const map = BROKER_MAPS.find((m) => m.id === selected)!;

  return (
    <>
      <PageHeading
        title="Import transactions"
        subtitle="Every broker exports the same six facts under different headings"
      />

      <SplitRow>
        <Card>
          <CardHeader
            title="Column map"
            subtitle={map.label}
            action={
              <div className="flex flex-wrap gap-1.5">
                {BROKER_MAPS.map((broker) => (
                  <Button
                    key={broker.id}
                    size="sm"
                    variant="outline"
                    onClick={() => setSelected(broker.id)}
                    className={cn(
                      "h-7",
                      selected === broker.id &&
                        "bg-accent text-accent-foreground border-primary/45",
                    )}
                  >
                    {broker.label.split(" (")[0]}
                  </Button>
                ))}
              </div>
            }
          />
          <Table caption={`Column mapping for ${map.label}`}>
            <THead>
              <tr>
                <TH>Canonical field</TH>
                <TH>Column in this export</TH>
              </tr>
            </THead>
            <TBody>
              {Object.entries(map.columns).map(([field, header]) => (
                <TR key={field}>
                  <TD>
                    <Badge variant="secondary">{field}</Badge>
                  </TD>
                  <TD mono>{header}</TD>
                </TR>
              ))}
              <TR>
                <TD>
                  <Badge variant="secondary">date format</Badge>
                </TD>
                <TD mono>{map.dateFormat}</TD>
              </TR>
              <TR>
                <TD>
                  <Badge variant="secondary">buy / sell spelt</Badge>
                </TD>
                <TD mono>{Object.keys(map.kinds).join(" · ")}</TD>
              </TR>
            </TBody>
          </Table>
          <CardFooter>{map.note}</CardFooter>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Three ways in" />
            <ul className="divide-y divide-border-soft">
              <ImportRoute
                title="Broker CSV"
                body="A contract-note or tradebook export from any broker above. Columns are mapped by the table beside this one, so nothing has to be renamed by hand."
                action="Choose a CSV"
              />
              <ImportRoute
                title="CAS upload"
                body="A consolidated account statement from CAMS or KFintech covers every mutual fund folio at both registrars in one file. It is the fastest way to seed the fund sleeve."
                action="Upload a CAS"
              />
              <ImportRoute
                title="Manual entry"
                body="For anything with no export at all — a Post Office deposit, a Dubai trade, a physical asset. One entry per movement, not a running balance."
                action="Add one by hand"
              />
            </ul>
          </Card>

          <Card>
            <CardHeader title="What import does not do" />
            <div className="px-4 py-3 flex flex-col gap-2 text-[11.5px] text-muted-foreground leading-relaxed">
              <p>
                It does not set a current value. Holdings and cost basis are derived from the rows
                you import; a `current_value` column anywhere is the spreadsheet habit returning.
              </p>
              <p>
                It does not silently merge duplicates. Where an imported row matches an existing
                one on date, instrument and quantity, it is flagged for you rather than dropped.
              </p>
            </div>
          </Card>
        </div>
      </SplitRow>
    </>
  );
}

function ImportRoute({ title, body, action }: { title: string; body: string; action: string }) {
  return (
    <li className="px-4 py-3 flex flex-col gap-1.5 items-start">
      <p className="text-[12.5px] font-medium">{title}</p>
      <p className="text-[11.5px] text-muted-foreground leading-relaxed">{body}</p>
      <Button variant="outline" size="sm">
        {action}
      </Button>
    </li>
  );
}
