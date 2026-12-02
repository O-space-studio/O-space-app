import templates from "./email.json";
import { formatSgd, type PriceLine, type Quote } from "@/lib/pricing/pricing";
import type { CheckoutInput } from "./schema";

/**
 * Builds the order emails: one for the buyer, one for O.space. Pure, so it
 * can be tested without sending anything. The wording lives in `email.json`;
 * the parts table is built here.
 *
 * Email apps ignore stylesheets and the site's theme, so the HTML uses inline
 * styles and fixed colours on purpose.
 */

export interface Order {
  reference: string;
  placedAt: Date;
  designName: string;
  contact: CheckoutInput;
  quote: Quote;
}

export type Audience = "buyer" | "client";

export interface OrderEmail {
  subject: string;
  html: string;
  text: string;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Makes text safe to put in HTML, so a name like `<b>` shows as typed. */
export function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/** "1 December 2026 at 3:05 pm", in Singapore time. */
export function formatPlacedAt(date: Date) {
  return new Intl.DateTimeFormat("en-SG", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Singapore",
  }).format(date);
}

/** Fills `{{key}}` placeholders. An unknown key is left as it is, so a typo shows up in the email. */
export function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    key in values ? values[key] : match,
  );
}

function qty(line: PriceLine) {
  return line.unit === "sqm" ? `${line.qty.toFixed(1)} sqm` : String(line.qty);
}

function rate(line: PriceLine) {
  if (line.rate === null) return "";
  const each = formatSgd(Math.round(line.rate * 100));
  return line.unit === "sqm" ? `${each}/sqm` : `${each} each`;
}

function subtotal(line: PriceLine) {
  return line.subtotalCents === null
    ? "Quote needed"
    : formatSgd(line.subtotalCents);
}

/** The groups that have something in them, with their lines in one list. */
function usedGroups(quote: Quote) {
  return quote.groups
    .map((g) => ({ ...g, all: [...g.lines, ...g.quoted] }))
    .filter((g) => g.all.length > 0);
}

/** The buyer's details, as label and value pairs. */
function details(order: Order, audience: Audience): [string, string][] {
  const c = order.contact;
  return [
    ["Reference", order.reference],
    ["Placed", formatPlacedAt(order.placedAt)],
    ["Design", order.designName],
    ["Name", c.name],
    ["Email", c.email],
    ["Mobile", `+65 ${c.phone.slice(0, 4)} ${c.phone.slice(4)}`],
    ["Delivery address", `${c.street}, ${c.unit}, Singapore ${c.postal}`],
    // Only O.space needs to know whether they may send offers.
    ...(audience === "client"
      ? [["Tips and offers", c.marketing ? "Yes" : "No"] as [string, string]]
      : []),
  ];
}

const FONT = "font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;";
const CELL = "padding:6px 8px;border-bottom:1px solid #e5e5e5;";
const RIGHT = `${CELL}text-align:right;white-space:nowrap;`;

function htmlBody(
  order: Order,
  audience: Audience,
  values: Record<string, string>,
) {
  const t = templates[audience];
  const text = (s: string) => escapeHtml(fill(s, values));

  const rows = details(order, audience)
    .map(
      ([label, value]) =>
        `<tr><td style="${CELL}color:#666;">${escapeHtml(label)}</td><td style="${CELL}">${escapeHtml(value)}</td></tr>`,
    )
    .join("");

  const parts = usedGroups(order.quote)
    .map((g) => {
      const lines = g.all
        .map(
          (l) =>
            `<tr><td style="${CELL}">${escapeHtml(l.name)}</td><td style="${RIGHT}">${qty(l)}</td><td style="${RIGHT}">${rate(l)}</td><td style="${RIGHT}">${subtotal(l)}</td></tr>`,
        )
        .join("");
      return `<tr><td colspan="4" style="padding:14px 8px 6px;font-weight:bold;">${escapeHtml(g.name)}</td></tr>${lines}`;
    })
    .join("");

  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#ffffff;${FONT}">
<div style="max-width:640px;margin:0 auto;">
<h1 style="font-size:22px;margin:0 0 12px;">${text(t.heading)}</h1>
<p style="line-height:1.5;">${text(t.intro)}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0;">${rows}</table>
<h2 style="font-size:17px;margin:24px 0 4px;">Parts</h2>
<table style="width:100%;border-collapse:collapse;font-size:14px;">
<tr style="color:#666;"><th style="${CELL}text-align:left;">Item</th><th style="${RIGHT}">Qty</th><th style="${RIGHT}">Rate</th><th style="${RIGHT}">Subtotal</th></tr>
${parts}
<tr><td colspan="3" style="padding:12px 8px;font-weight:bold;">Estimated total</td><td style="padding:12px 8px;font-weight:bold;text-align:right;white-space:nowrap;">${formatSgd(order.quote.totalCents)}</td></tr>
</table>
<p style="font-size:13px;color:#666;line-height:1.5;">${escapeHtml(templates.estimateNote)}</p>
<p style="line-height:1.5;">${text(t.outro)}</p>
</div>
</body></html>`;
}

function textBody(
  order: Order,
  audience: Audience,
  values: Record<string, string>,
) {
  const t = templates[audience];
  const parts = usedGroups(order.quote).flatMap((g) => [
    "",
    g.name,
    ...g.all.map((l) =>
      [`- ${l.name}`, qty(l), rate(l), subtotal(l)].filter(Boolean).join(" | "),
    ),
  ]);
  return [
    fill(t.heading, values),
    "",
    fill(t.intro, values),
    "",
    ...details(order, audience).map(([label, value]) => `${label}: ${value}`),
    "",
    "PARTS",
    ...parts,
    "",
    `Estimated total: ${formatSgd(order.quote.totalCents)}`,
    templates.estimateNote,
    "",
    fill(t.outro, values),
  ].join("\n");
}

/** The email for the buyer or for O.space. */
export function orderEmail(order: Order, audience: Audience): OrderEmail {
  const values = {
    reference: order.reference,
    name: order.contact.name,
    designName: order.designName,
    date: formatPlacedAt(order.placedAt),
  };
  return {
    // Subjects are plain text, so they aren't escaped.
    subject: fill(templates[audience].subject, values),
    html: htmlBody(order, audience, values),
    text: textBody(order, audience, values),
  };
}

/** The sender name shown in the inbox. */
export const FROM_NAME = templates.fromName;
