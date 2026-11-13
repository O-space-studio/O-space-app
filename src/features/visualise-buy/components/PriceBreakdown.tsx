import Link from "next/link";
import { Badge } from "@/lib/ui/badge";
import { Button, buttonVariants } from "@/lib/ui/button";
import { formatSgd, type PriceLine, type Quote } from "../pricing";

function Row({ line, quoted }: { line: PriceLine; quoted?: boolean }) {
  const amount = line.unit === "sqm" ? `${line.qty} sqm` : `${line.qty}`;
  return (
    <li className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span>{line.name}</span>
      {quoted ? (
        <Badge variant="outline">Quote needed</Badge>
      ) : (
        <span className="text-right tabular-nums">
          <span className="text-muted-foreground">
            {amount} × {formatSgd((line.rate ?? 0) * 100)} ={" "}
          </span>
          <span className="font-medium">
            {formatSgd(line.subtotalCents ?? 0)}
          </span>
        </span>
      )}
    </li>
  );
}

/** Your price: every part of the design, grouped the way the price list is. */
export function PriceBreakdown({
  quote,
  onContinue,
}: {
  quote: Quote;
  onContinue: () => void;
}) {
  const empty = quote.groups.every(
    (g) => g.lines.length + g.quoted.length === 0,
  );
  return (
    <section className="flex flex-col gap-6">
      <header>
        <h1 className="font-heading text-h2">Your price</h1>
        <p className="text-muted-foreground">
          Everything in your design, grouped the way the O.space price list is.
        </p>
      </header>
      <p className="font-heading text-h1 tabular-nums">
        {formatSgd(quote.totalCents)}
      </p>
      {quote.quotedCount > 0 && (
        <p className="text-sm text-muted-foreground">
          Excludes {quote.quotedCount} part{quote.quotedCount > 1 ? "s" : ""} to
          be quoted. Prices exclude GST until confirmed.
        </p>
      )}
      {empty ? (
        <p className="rounded-lg border p-4 text-sm">
          Nothing to price yet. Draw some walls in the editor, then come back.
        </p>
      ) : (
        <div className="flex flex-col divide-y rounded-xl border bg-card">
          {quote.groups.map((g) => (
            <details
              key={g.id}
              open={g.lines.length + g.quoted.length > 0}
              className="group px-4 py-3"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                <span>
                  {g.name}
                  <span className="block text-caption font-normal text-muted-foreground">
                    {g.lines.length + g.quoted.length === 0
                      ? "None yet"
                      : `${g.lines.length + g.quoted.length} item${g.lines.length + g.quoted.length > 1 ? "s" : ""}${g.quoted.length ? ` · ${g.quoted.length} to be quoted` : ""}`}
                  </span>
                </span>
                <span className="tabular-nums">{formatSgd(g.totalCents)}</span>
              </summary>
              <ul className="mt-2 divide-y">
                {g.lines.map((l) => (
                  <Row key={l.name} line={l} />
                ))}
                {g.quoted.map((l) => (
                  <Row key={l.name} line={l} quoted />
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <Link
          href="/editor?view=3d"
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          Back to 3D
        </Link>
        <Button size="lg" onClick={onContinue} disabled={empty}>
          Confirm your price
        </Button>
      </div>
    </section>
  );
}
