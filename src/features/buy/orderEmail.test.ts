// Run from the repo root: npm test -- orderEmail
import assert from "node:assert/strict";
import { escapeHtml, fill, orderEmail, type Order } from "./orderEmail";
import { PRICE_LIST } from "@/lib/pricing/priceList";
import { priceDesign } from "@/lib/pricing/pricing";
import { CheckoutInput, DesignInput, OrderRequest } from "./schema";

const design = {
  panels: { 900: 4, 600: 1 },
  starters: 0,
  heightM: 2.4,
  doors: 1,
  glass: 2,
  adaptors: 1,
  tJoints: 0,
  crosses: 0,
  caps: 0,
  finishes: [],
  tracks: 0,
  outlets: { threePin: 0, usb: 0 },
};

const order: Order = {
  reference: "OS-1234ABCD",
  placedAt: new Date("2026-12-01T07:05:00Z"),
  designName: "Calm study",
  contact: {
    name: "Ann <b>Tan</b>",
    email: "ann@example.com",
    phone: "81234567",
    postal: "123456",
    street: "Blk 1 Example Ave",
    unit: "#05-123",
    pdpa: true,
    terms: true,
    marketing: false,
  },
  quote: priceDesign(DesignInput.parse(design), PRICE_LIST),
};

// Placeholders fill in; unknown ones are left so a typo shows.
assert.equal(fill("{{a}} and {{b}}", { a: "x" }), "x and {{b}}");
assert.equal(
  escapeHtml(`<a href="x">'&'</a>`),
  "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
);

// The buyer's email: subject, escaped name, parts, total, Singapore time.
const buyer = orderEmail(order, "buyer");
assert.equal(buyer.subject, "Your O.space order OS-1234ABCD");
assert.ok(buyer.html.includes("Ann &lt;b&gt;Tan&lt;/b&gt;"));
assert.ok(!buyer.html.includes("<b>Tan</b>"));
assert.ok(buyer.html.includes("900mm core panel (2400mm high)"));
assert.ok(buyer.html.includes("Quote needed")); // the glazed panels
assert.ok(buyer.text.includes(`Estimated total: SGD 4,775.00`));
assert.ok(buyer.text.includes("1 December 2026"));
assert.ok(!buyer.text.includes("Tips and offers"));

// O.space's email says who ordered and whether they want offers.
const client = orderEmail(order, "client");
assert.equal(client.subject, "New order OS-1234ABCD from Ann <b>Tan</b>");
assert.ok(client.text.includes("Tips and offers: No"));
assert.ok(client.text.includes("Mobile: +65 8123 4567"));

// What the browser sends survives the trip: panel widths arrive as string keys.
const sent = JSON.parse(
  JSON.stringify({ contact: order.contact, design, designName: "Calm study" }),
);
assert.ok(OrderRequest.safeParse(sent).success);
// Starters, end caps and cladding reach the server's price, not just the page's.
const fuller = JSON.parse(
  JSON.stringify({
    ...sent,
    design: { ...design, starters: 1, caps: 1, cladding: { 900: 2 } },
  }),
);
const received = OrderRequest.parse(fuller).design;
assert.deepEqual(
  [received.starters, received.caps, received.cladding],
  [1, 1, { 900: 2 }],
);
// A tampered request with absurd counts is refused.
assert.ok(
  !OrderRequest.safeParse({ ...sent, design: { ...design, doors: 1e9 } })
    .success,
);

// Checkout details: Singapore phone and postal code, both agreements required.
const ok = {
  name: "Tan Mei Ling",
  email: "mei@example.com",
  phone: "9123 4567",
  postal: "560123",
  street: "Blk 123 Ang Mo Kio Ave 3",
  unit: "#05-123",
  pdpa: true,
  terms: true,
};
assert.equal(CheckoutInput.parse(ok).phone, "91234567");
assert.equal(CheckoutInput.parse(ok).marketing, false);
for (const bad of [
  { phone: "1234 5678" },
  { phone: "9123456" },
  { postal: "56012" },
  { email: "nope" },
  { pdpa: false },
  { terms: false },
]) {
  assert.equal(CheckoutInput.safeParse({ ...ok, ...bad }).success, false);
}

console.log("orderEmail: all checks passed");
