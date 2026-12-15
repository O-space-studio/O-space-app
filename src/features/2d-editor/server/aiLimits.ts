import "server-only";
import { headers } from "next/headers";

// ================================================================================================
// TUNING: how much each visitor, and the whole app, may use the AI. Every AI call costs us money,
// so these stop one person spamming a button and cap what a day can cost.
//
// Three kinds of limit, all optional per feature:
// - burst: at most `max` uses per visitor in any `minutes`-long stretch (a rolling window).
// - visitorPerDay: at most this many per visitor per day.
// - everyonePerDay: at most this many for all visitors together per day.
// A "day" runs from midnight to midnight in TIME_ZONE, so "resets at midnight" is easy to say.
//
// A visitor is their IP address (see visitorId below). People on one network (a school, an
// office) share an IP and so share a visitor's allowance; set the per-visitor numbers with that in
// mind. Someone switching IPs gets a fresh allowance, which is what everyonePerDay is for.
//
// The counts live in memory, so each Cloud Run instance keeps its own and they reset when an
// instance stops (Cloud Run stops idle ones). With --max-instances 3, a busy day can reach up to
// 3x these numbers. The hard ceiling on spending is the quota on the Gemini API in Google Cloud,
// not this file.
//
// Uses that fail (the AI errors) are given back, so they don't count. Repeat style requests that
// are answered from the cache don't count either.
// ================================================================================================

/** Which day a use counts towards. Singapore, where the studio and most visitors are. */
export const TIME_ZONE = "Asia/Singapore";

/** Making a walk-through photo realistic: one 2K image each, the AI's most expensive call. */
export const PHOTO_LIMITS: Limits = {
  burst: { max: 5, minutes: 10 },
  visitorPerDay: 20,
  everyonePerDay: 100,
};

/**
 * Styling the rooms: a cheap text call, but one "ideas" run makes one call per look it suggests,
 * so a few runs add up.
 */
export const STYLE_LIMITS: Limits = {
  burst: { max: 20, minutes: 10 },
  visitorPerDay: 150,
};

// ================================================================================================

export interface Limits {
  burst?: { max: number; minutes: number };
  visitorPerDay?: number;
  everyonePerDay?: number;
}

export type Take =
  { ok: true; giveBack: () => void } | { ok: false; error: string };

/** "2026-12-15": the calendar day `ms` falls on in TIME_ZONE. */
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });

/**
 * Counts uses of one AI feature against `limits`. `what` names the uses in the messages, e.g.
 * "realistic photos". `now` is only replaced in tests.
 */
export function createLimiter(
  limits: Limits,
  what: string,
  now: () => number = Date.now,
) {
  let day = "";
  let everyoneToday = 0;
  const visitors = new Map<string, { today: number; recent: number[] }>();

  /** Starts a new day's counts at midnight. */
  function rollDay(at: number) {
    const today = dayFormat.format(at);
    if (today === day) return;
    day = today;
    everyoneToday = 0;
    for (const [id, v] of visitors) {
      v.today = 0;
      if (v.recent.length === 0) visitors.delete(id);
    }
  }

  /** Counts one use for `visitor`, or says why they can't have one. */
  function take(visitor: string): Take {
    const at = now();
    rollDay(at);
    const v = visitors.get(visitor) ?? { today: 0, recent: [] };
    const { burst } = limits;
    if (burst) {
      const since = at - burst.minutes * 60_000;
      v.recent = v.recent.filter((t) => t > since);
    }

    if (
      limits.everyonePerDay !== undefined &&
      everyoneToday >= limits.everyonePerDay
    ) {
      return {
        ok: false,
        error: `We've made as many ${what} as we can for today. Try again tomorrow.`,
      };
    }
    if (limits.visitorPerDay !== undefined && v.today >= limits.visitorPerDay) {
      return {
        ok: false,
        error: `You've reached today's limit of ${limits.visitorPerDay} ${what}. It resets at midnight (Singapore time).`,
      };
    }
    if (burst && v.recent.length >= burst.max) {
      const freeAt = v.recent[0] + burst.minutes * 60_000;
      const minutes = Math.max(1, Math.ceil((freeAt - at) / 60_000));
      return {
        ok: false,
        error: `You've made a lot of ${what} in a short time. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      };
    }

    everyoneToday++;
    v.today++;
    v.recent.push(at);
    visitors.set(visitor, v);

    const countedOn = day;
    let given = false;
    return {
      ok: true,
      /** Call when the AI failed, so the use doesn't count. */
      giveBack: () => {
        if (given || countedOn !== day) return;
        given = true;
        everyoneToday--;
        v.today--;
        const i = v.recent.indexOf(at);
        if (i !== -1) v.recent.splice(i, 1);
      },
    };
  }

  return { take };
}

export const photoLimit = createLimiter(PHOTO_LIMITS, "realistic photos");
export const styleLimit = createLimiter(STYLE_LIMITS, "room styles");

/**
 * Who is asking: their IP address. Cloud Run's front end adds the address it saw to the end of
 * X-Forwarded-For; anything before it came from the visitor and could be made up, so only the last
 * entry is used. Locally there's no such header, and everyone is "local".
 */
export async function visitorId(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  const last = forwarded?.split(",").at(-1)?.trim();
  return last || "local";
}
