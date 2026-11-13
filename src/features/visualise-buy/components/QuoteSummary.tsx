import { formatSgd, type Quote } from "../pricing";

/** One row per group and the total. Shared by the confirm and checkout steps. */
export function QuoteSummary({ quote }: { quote: Quote }) {
  const left = quote.groups
    .filter((g) => g.quoted.length > 0)
    .map((g) => `${g.name} (${g.quoted.length})`);
  return (
    <div className="flex flex-col gap-2 text-sm">
      {quote.groups.map((g) => (
        <div key={g.id} className="flex justify-between gap-4">
          <span>{g.name}</span>
          <span className="font-medium tabular-nums">
            {formatSgd(g.totalCents)}
          </span>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t pt-2 text-base font-medium">
        <span>Total</span>
        <span className="tabular-nums">{formatSgd(quote.totalCents)}</span>
      </div>
      {left.length > 0 && (
        <p className="text-muted-foreground">
          Not included, quote needed: {left.join(", ")}. The O.space team will
          send these separately. Prices exclude GST until confirmed.
        </p>
      )}
    </div>
  );
}
