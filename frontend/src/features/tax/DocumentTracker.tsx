import { Card, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { useTaxDocuments } from "@/api/queries/tax";
import { useFY } from "@/app/FYProvider";

const TONE = {
  available: "gain",
  pending: "secondary",
  filed: "gain",
  overdue: "loss",
} as const;

/** Each document with period, source, availability, status, and what it's for. */
export function DocumentTracker() {
  const { fy } = useFY();
  const query = useTaxDocuments(fy.label);

  return (
    <Card>
      <CardHeader title="Document calendar" subtitle="What arrives when, and what each is for" />
      {query.isLoading ? (
        <TableSkeleton rows={8} columns={6} />
      ) : (
        <Table caption="Tax documents with their sources and availability">
          <THead>
            <tr>
              <TH>Document</TH>
              <TH>Period</TH>
              <TH className="hidden md:table-cell">Source</TH>
              <TH className="hidden md:table-cell">Available</TH>
              <TH>Status</TH>
              <TH className="hidden lg:table-cell">What it's for</TH>
            </tr>
          </THead>
          <TBody>
            {query.data?.map((doc) => (
              <TR key={doc.id}>
                <TD className="font-medium">{doc.document}</TD>
                <TD mono>{doc.period}</TD>
                <TD className="hidden md:table-cell text-muted-foreground">{doc.source}</TD>
                <TD className="hidden md:table-cell text-muted-foreground">{doc.availability}</TD>
                <TD>
                  <Badge variant={TONE[doc.status]}>{doc.status}</Badge>
                </TD>
                <TD className="hidden lg:table-cell text-[11.5px] text-muted-foreground">
                  {doc.purpose}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
