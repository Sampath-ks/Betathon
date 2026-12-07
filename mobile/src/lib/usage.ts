/**
 * Sleep and screen time from Android's own usage log, so nothing is typed in by hand.
 *
 * Sleep: inside the night window around the user's planned bedtime and wake time, every
 * stretch where the screen was off counts as sleep. Each time the screen came on is a
 * "session" and gets a verdict:
 *   urgent  – a call / emergency app was used: shown with a siren icon, never penalised
 *   wasting – 5+ min in Instagram, YouTube, games…: counted as wasted sleep time
 *   awake   – screen on for 30+ min, whatever the app: not sleeping
 *   brief   – a short check (time, alarm): noted, no penalty beyond its minutes
 */
import { getUsageEvents, hasUsageAccess, usageAvailable } from "../../modules/usage-stats";
import type { UsageEvent } from "../../modules/usage-stats";
import type { AppKind, AppUsage, NightReport, NightSession, Profile, SessionApp } from "./types";

const WASTING_SOCIAL = [
  "com.instagram.android", "com.facebook.katana", "com.facebook.lite", "com.snapchat.android",
  "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.twitter.android", "com.reddit.frontpage",
  "com.pinterest", "in.mohalla.sharechat", "in.mohalla.video", "com.eterno.shortvideos", "com.threads.android",
  "com.instagram.barcelona",
];
const WASTING_VIDEO = [
  "com.google.android.youtube", "com.netflix.mediaclient", "com.amazon.avod.thirdpartyclient", "in.startv.hotstar",
  "com.jio.media.ondemand", "tv.twitch.android.app", "com.mxtech.videoplayer.ad", "com.sonyliv", "com.graymatrix.did",
];
const URGENT = [
  "com.android.dialer", "com.google.android.dialer", "com.samsung.android.dialer", "com.android.incallui",
  "com.samsung.android.incallui", "com.android.phone", "com.android.server.telecom", "com.android.emergency",
  "com.google.android.apps.safetyhub", "com.samsung.android.emergencymode.service", "com.android.contacts",
  "com.google.android.contacts", "com.samsung.android.app.contacts", "in.gov.mygov.sos", "com.google.android.apps.maps",
];
const CHAT = [
  "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "com.google.android.apps.messaging",
  "com.samsung.android.messaging", "com.android.mms", "com.discord",
];
/** System surfaces that are not "using an app". */
const IGNORE = ["launcher", "systemui", "com.android.settings", "com.betathon.bodyverse", "host.exp.exponent", "nexuslauncher", "permissioncontroller"];

export function appKind(pkg: string, label = ""): AppKind {
  if (URGENT.includes(pkg) || /dialer|incallui|emergency|\.sos\b/.test(pkg)) return "urgent";
  if (WASTING_SOCIAL.includes(pkg) || WASTING_VIDEO.includes(pkg)) return "wasting";
  if (/game|supercell|pubg|freefire|\.king\.|activision|miniclip|ludo/i.test(pkg + " " + label)) return "wasting";
  if (CHAT.includes(pkg)) return "chat";
  return "neutral";
}

function category(pkg: string, label: string): AppUsage["category"] {
  if (WASTING_SOCIAL.includes(pkg)) return "social";
  if (WASTING_VIDEO.includes(pkg)) return "video";
  if (/game|supercell|pubg|freefire|ludo/i.test(pkg + " " + label)) return "games";
  if (/docs|sheets|slides|office|teams|slack|gmail|outlook|notion|zoom|meet/i.test(pkg)) return "work";
  return "other";
}

const ignored = (pkg: string) => !pkg || IGNORE.some((k) => pkg.includes(k));

interface Span {
  start: number;
  end: number;
  apps: Map<string, { label: string; ms: number }>;
}

/** Turns the raw log into screen-on spans, each with time spent per app. */
function screenSpans(events: UsageEvent[], from: number, to: number): Span[] {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  const spans: Span[] = [];
  // Screen state at `from`: the last screen event before the window decides it. With no
  // earlier event, fall back to the first one inside: an "off" first means it was on.
  const isScreen = (e: UsageEvent) => e.type === "on" || e.type === "off";
  const before = sorted.filter((e) => e.t < from && isScreen(e)).pop();
  const firstIn = sorted.find((e) => e.t >= from && e.t <= to && isScreen(e));
  const onAtStart = before ? before.type === "on" : firstIn?.type === "off";
  let cur: Span | null = onAtStart ? { start: from, end: from, apps: new Map() } : null;
  let fg: { pkg: string; label: string; since: number } | null = null;

  const credit = (until: number) => {
    if (cur && fg && !ignored(fg.pkg)) {
      const a = cur.apps.get(fg.pkg) ?? { label: fg.label, ms: 0 };
      a.ms += Math.max(0, until - Math.max(fg.since, cur.start));
      cur.apps.set(fg.pkg, a);
    }
  };

  for (const e of sorted) {
    if (e.t < from || e.t > to) continue;
    if (e.type === "on") {
      if (!cur) cur = { start: e.t, end: e.t, apps: new Map() };
      if (fg) fg.since = e.t;
    } else if (e.type === "off") {
      if (cur) {
        credit(e.t);
        cur.end = e.t;
        spans.push(cur);
        cur = null;
      }
      if (fg) fg.since = e.t;
    } else if (e.type === "app") {
      credit(e.t);
      fg = { pkg: e.pkg, label: e.label, since: e.t };
    } else if (e.type === "away" && fg?.pkg === e.pkg) {
      credit(e.t);
      fg = null;
    }
  }
  if (cur) {
    const end = Math.min(to, Date.now());
    credit(end);
    cur.end = end;
    spans.push(cur);
  }
  return spans.filter((s) => s.end > s.start);
}

function toSession(s: Span): NightSession {
  const minutes = Math.round((s.end - s.start) / 60000);
  const apps: SessionApp[] = [...s.apps.entries()]
    .map(([pkg, a]) => ({ pkg, label: a.label, minutes: Math.round(a.ms / 60000), kind: appKind(pkg, a.label) }))
    .filter((a) => a.minutes >= 1 || a.kind === "urgent")
    .sort((a, b) => b.minutes - a.minutes);
  const wasted = apps.filter((a) => a.kind === "wasting").reduce((n, a) => n + a.minutes, 0);
  const verdict: NightSession["verdict"] = apps.some((a) => a.kind === "urgent")
    ? "urgent"
    : wasted >= 5
      ? "wasting"
      : minutes >= 30
        ? "awake"
        : "brief";
  return { start: new Date(s.start).toISOString(), minutes, apps, verdict };
}

/** Planned schedule as absolute times for the night that ended this morning. */
export function nightWindow(profile: Profile, now = new Date()) {
  const bed = profile.bedtime ?? 23;
  const wake = profile.wakeTime ?? 7;
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const bedAbs = midnight.getTime() + ((bed < 12 ? bed : bed - 24) * 3600000); // 23 -> yesterday 23:00
  const wakeAbs = midnight.getTime() + wake * 3600000;
  return { from: bedAbs - 3 * 3600000, to: wakeAbs + 3 * 3600000, bedAbs, wakeAbs };
}

/** Last night's sleep from screen on/off. Null if the log has no clear sleep block. */
export function analyzeNight(events: UsageEvent[], profile: Profile, now = new Date()): NightReport | null {
  const { from, to, bedAbs, wakeAbs } = nightWindow(profile, now);
  const end = Math.min(to, now.getTime());
  const spans = screenSpans(events, from, end);

  // Screen-off gaps between spans (and the window edges).
  // Only gaps that ended with the screen coming on again: we know when they finished.
  const gaps: { start: number; end: number }[] = [];
  let cursor = from;
  for (const s of spans) {
    if (s.start > cursor) gaps.push({ start: cursor, end: s.start });
    cursor = Math.max(cursor, s.end);
  }
  // An open gap that began before the planned wake time means he may still be asleep: wait.
  if (end - cursor >= 60 * 60000 && cursor < wakeAbs - 3600000 && end < to) return null;

  // Sleep starts with the first 30+ min screen-off stretch near the planned bedtime (not the idle evening),
  // and ends with the last 30+ min stretch before he started using the phone for the day.
  const long = gaps.filter((g) => g.end - g.start >= 30 * 60000 && g.start >= bedAbs - 90 * 60000);
  if (!long.length || !long.some((g) => g.end - g.start >= 60 * 60000)) return null;
  const firstLong = long[0];
  const lastLong = long[long.length - 1];

  const asleep = firstLong.start;
  const woke = lastLong.end;
  const asleepMs = gaps.filter((g) => g.start >= asleep && g.end <= woke).reduce((n, g) => n + (g.end - g.start), 0);
  const inside = spans.filter((s) => s.start >= asleep && s.end <= woke).map(toSession);
  // The scrolling right before falling asleep matters too.
  const before = spans.filter((s) => s.end <= asleep && s.end >= asleep - 2 * 3600000).map(toSession);
  const sessions = [...before, ...inside];
  const wastedMin = sessions.reduce((n, s) => n + s.apps.filter((a) => a.kind === "wasting").reduce((m, a) => m + a.minutes, 0), 0);

  return {
    asleep: new Date(asleep).toISOString(),
    woke: new Date(woke).toISOString(),
    asleepMin: Math.round(asleepMs / 60000),
    sessions,
    wastedMin,
    urgent: sessions.some((s) => s.verdict === "urgent"),
  };
}

const clockHour = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() + d.getMinutes() / 60;
};

/** Today's screen time per app, from midnight until now. */
export function dayScreenTime(events: UsageEvent[], now = new Date()) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const spans = screenSpans(events, midnight.getTime(), now.getTime());
  const screenMin = Math.round(spans.reduce((n, s) => n + (s.end - s.start), 0) / 60000);
  const per = new Map<string, { label: string; ms: number }>();
  for (const s of spans)
    for (const [pkg, a] of s.apps) {
      const p = per.get(pkg) ?? { label: a.label, ms: 0 };
      p.ms += a.ms;
      per.set(pkg, p);
    }
  const apps: AppUsage[] = [...per.entries()]
    .map(([pkg, a]) => ({ name: a.label, minutes: Math.round(a.ms / 60000), category: category(pkg, a.label) }))
    .filter((a) => a.minutes >= 1)
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 12);
  return { screenMin, apps };
}

export interface UsageSync {
  night: NightReport | null;
  sleepHours: number;
  bedtime: number;
  wakeTime: number;
  lateScreenMin: number;
  screenMin: number;
  apps: AppUsage[];
}

/** Reads the phone log once: last night + today. Null when the log isn't readable. */
export async function syncUsage(profile: Profile, now = new Date()): Promise<UsageSync | null> {
  if (!usageAvailable || !hasUsageAccess()) return null;
  const { from } = nightWindow(profile, now);
  const events = await getUsageEvents(from, now.getTime());
  const night = analyzeNight(events, profile, now);
  const { screenMin, apps } = dayScreenTime(events, now);
  const late = night
    ? night.sessions.filter((s) => clockHour(s.start) >= 23 || clockHour(s.start) < 5).reduce((n, s) => n + s.minutes, 0)
    : 0;
  const bed = night ? clockHour(night.asleep) : 0;
  return {
    night,
    sleepHours: night ? +(night.asleepMin / 60).toFixed(1) : 0,
    bedtime: bed < 12 ? +(bed + 24).toFixed(2) : +bed.toFixed(2),
    wakeTime: night ? +clockHour(night.woke).toFixed(2) : 0,
    lateScreenMin: late,
    screenMin,
    apps,
  };
}

export { hasUsageAccess, openUsageAccessSettings, usageAvailable } from "../../modules/usage-stats";
