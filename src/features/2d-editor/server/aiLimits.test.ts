// Run with: npm test -- aiLimits
import assert from "node:assert/strict";
import { createLimiter } from "./aiLimits";

const MINUTE = 60_000;
// 10:00 on 15 Dec 2026 in Singapore (UTC+8).
let clock = Date.UTC(2026, 11, 15, 2, 0);
const now = () => clock;

// Burst: 2 in any 10 minutes, then the oldest one's minutes count down.
{
  const limit = createLimiter(
    { burst: { max: 2, minutes: 10 } },
    "photos",
    now,
  );
  assert.equal(limit.take("a").ok, true);
  clock += 3 * MINUTE;
  assert.equal(limit.take("a").ok, true);
  const third = limit.take("a");
  assert.equal(third.ok, false);
  assert.match(!third.ok ? third.error : "", /in 7 minutes/);
  assert.equal(
    limit.take("b").ok,
    true,
    "another visitor has their own allowance",
  );
  clock += 7 * MINUTE;
  assert.equal(limit.take("a").ok, true, "the first use has left the window");
}

// A failed use given back doesn't count, and giving back twice changes nothing.
{
  const limit = createLimiter(
    { visitorPerDay: 1, everyonePerDay: 5 },
    "photos",
    now,
  );
  const first = limit.take("a");
  assert.ok(first.ok);
  first.giveBack();
  first.giveBack();
  assert.equal(limit.take("a").ok, true);
  assert.equal(limit.take("a").ok, false);
}

// The whole app's daily cap, which resets at midnight in Singapore, not UTC.
{
  clock = Date.UTC(2026, 11, 15, 15, 30); // 23:30 in Singapore
  const limit = createLimiter({ everyonePerDay: 2 }, "photos", now);
  assert.equal(limit.take("a").ok, true);
  assert.equal(limit.take("b").ok, true);
  const third = limit.take("c");
  assert.equal(third.ok, false);
  assert.match(!third.ok ? third.error : "", /tomorrow/);
  clock = Date.UTC(2026, 11, 15, 16, 1); // 00:01 the next day in Singapore
  assert.equal(limit.take("c").ok, true);
}

// Per-visitor daily limit, with the reset time in the message.
{
  const limit = createLimiter({ visitorPerDay: 1 }, "photos", now);
  assert.equal(limit.take("a").ok, true);
  const again = limit.take("a");
  assert.equal(again.ok, false);
  assert.match(!again.ok ? again.error : "", /limit of 1 photos.*midnight/);
}

console.log("aiLimits: all checks passed.");
