import { formatSgd, type Quote } from "@/lib/pricing/pricing";

/** Each group's total and the overall total, for the confirm and checkout steps. */
export function SummaryRows({
  quote,
  totalLabel,
}: {
  quote: Quote;
  totalLabel: string;
}) {
  return (
    <>
      {quote.groups.map((g) => (
        <div key={g.id} className="flex justify-between py-1">
          <span>{g.name}</span>
          <span className="font-medium">{formatSgd(g.totalCents)}</span>
        </div>
      ))}
      <div className="mt-2 flex items-baseline justify-between border-t pt-3">
        <span>{totalLabel}</span>
        <b className="font-heading text-h2 font-medium">
          {formatSgd(quote.totalCents)}
        </b>
      </div>
    </>
  );
}
