/**
 * BodyVerse AI proxy.
 *
 * Keeps the AI credentials on the server so they never ship inside the
 * mobile app. Every endpoint returns JSON; on failure it returns a non-2xx
 * status and the app falls back to its offline estimates.
 *
 * Photo scanning (food photos, screen-time screenshots) uses Gemini.
 * Face and medical-report scans use Gemini and fall back to Claude vision.
 * Text features (day story, organ chat) use Claude when ANTHROPIC_API_KEY is
 * set, otherwise Gemini.
 */
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import express from "express";
import type { Request, Response } from "express";

const CLAUDE_MODEL = "claude-opus-5-5";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
/** Tried in order when a model is busy or too slow. */
const GEMINI_MODELS = [...new Set([GEMINI_MODEL, "gemini-3.8-flash", "gemini-3.5-flash-lite"])];
/** Per-attempt limit, so a stuck model can't hang the phone. */
const GEMINI_TIMEOUT_MS = 30_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${ms / 1000}s`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
const PORT = Number(process.env.PORT ?? 8787);
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** Primary key first, then the backup: if every model fails on one key, the next key is tried. */
const geminiClients = [
  { name: "primary", key: process.env.GEMINI_API_KEY },
  { name: "backup", key: process.env.GEMINI_API_KEY_BACKUP },
].filter((k): k is { name: string; key: string } => !!k.key)
  .map((k) => ({ name: k.name, client: new GoogleGenAI({ apiKey: k.key }) }));
const gemini = geminiClients[0]?.client ?? null;
const claude = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;

const app = express();
app.use(express.json({ limit: "12mb" }));

type JsonSchema = Record<string, unknown>;
type Effort = "low" | "medium" | "high";

interface ImageInput {
  base64: string;
  mediaType: string;
}

interface AskOptions {
  system: string;
  text: string;
  image?: ImageInput;
  schema?: JsonSchema;
  effort?: Effort;
  maxTokens?: number;
}

/** Thrown when the upstream AI provider fails, so the route answers 502. */
class UpstreamError extends Error {}

/** Thrown for a request the route rejects on purpose (e.g. 422 "No face found"). */
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** One Gemini call; with a schema the reply is constrained to that JSON shape. */
async function askGemini({ system, text, image, schema, maxTokens = 4000 }: AskOptions): Promise<string> {
  if (!gemini) throw new Error("GEMINI_API_KEY is not set in server/.env");
  const parts = [
    ...(image ? [{ inlineData: { mimeType: image.mediaType, data: image.base64 } }] : []),
    { text },
  ];
  let response;
  let lastError = "";
  for (const [k, { name, client }] of geminiClients.entries()) {
  if (k > 0) console.warn(`[gemini] switching to the ${name} key`);
  // Busy models (503/429) are common: try the chosen model, then fall back to others.
  for (const model of GEMINI_MODELS) {
    try {
      response = await withTimeout(client.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: system,
          maxOutputTokens: maxTokens,
          ...(schema ? { responseMimeType: "application/json", responseJsonSchema: schema } : {}),
        },
      }), GEMINI_TIMEOUT_MS);
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      const busy = /\b(503|429|500)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|high demand|timed out|no longer available|NOT_FOUND/i.test(lastError);
      console.warn(`[gemini:${name}] ${model} failed${busy ? " (busy), trying next model" : ""}: ${lastError.slice(0, 120)}`);
      if (!busy) break;
    }
  }
  if (response) break;
  }
  if (!response) throw new UpstreamError(`Gemini: ${lastError}`);
  const out = response.text?.trim();
  if (!out) {
    throw new UpstreamError(`Gemini returned no text (${response.candidates?.[0]?.finishReason ?? "unknown reason"})`);
  }
  return out;
}

/** One Claude call with server-side refusal fallback; returns the reply text. */
async function askClaude({ system, text, image, schema, effort = "low", maxTokens = 4000 }: AskOptions): Promise<string> {
  if (!claude) throw new Error("ANTHROPIC_API_KEY is not set");
  const response = await claude.beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    system,
    output_config: schema ? { effort, format: { type: "json_schema", schema } } : { effort },
    messages: [{
      role: "user",
      content: [
        ...(image
          ? [{
              type: "image" as const,
              source: {
                type: "base64" as const,
                media_type: image.mediaType as "image/jpeg" | "image/png" | "image/gif" | "image/webp",
                data: image.base64,
              },
            }]
          : []),
        { type: "text" as const, text },
      ],
    }],
  });
  if (response.stop_reason === "refusal") {
    throw new UpstreamError("Claude declined this request");
  }
  return response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

/** Photo features always go to Gemini; text features prefer Claude when its key is set. */
function ask(opts: AskOptions): Promise<string> {
  return opts.image || !claude ? askGemini(opts) : askClaude(opts);
}

/** Vision with a second opinion: Gemini first, Claude vision if Gemini is off or fails. */
async function askVision(opts: AskOptions): Promise<string> {
  if (!gemini) return askClaude(opts);
  try {
    return await askGemini(opts);
  } catch (err) {
    if (!claude) throw err;
    console.warn(`[vision] Gemini failed, falling back to Claude: ${err instanceof Error ? err.message.slice(0, 120) : err}`);
    return askClaude(opts);
  }
}

const num = { type: "number" };
const str = { type: "string" };
const obj = (properties: Record<string, unknown>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const NUTRIENTS = {
  calories: num, protein: num, carbs: num, fat: num, fiber: num, sugar: num,
  sodium: num, iron: num, calcium: num, potassium: num,
  vitA: num, vitC: num, vitD: num, vitB12: num,
};

const FOOD_SCHEMA = obj({
  mealName: str,
  items: {
    type: "array",
    items: obj({ name: str, portion: str, grams: num, ...NUTRIENTS }),
  },
  score: num,
  glycemic: { type: "string", enum: ["spike", "steady", "low"] },
  impact: str,
  tips: { type: "array", items: str },
});

const SCREEN_SCHEMA = obj({
  totalMinutes: num,
  lateNightMinutes: num,
  apps: {
    type: "array",
    items: obj({
      name: str,
      minutes: num,
      category: { type: "string", enum: ["social", "video", "work", "games", "other"] },
    }),
  },
});

const STORY_SCHEMA = obj({ story: str, insight: str });

const int = { type: "integer" };
const strList = { type: "array", items: str };
const enumOf = (values: string[]) => ({ type: "string", enum: values });

const FACE_CONCERNS = [
  "acne", "dark_circles", "puffiness", "redness", "pigmentation", "dullness", "oiliness", "dryness", "fine_lines",
];

const FACE_SCHEMA = obj({
  faceFound: { type: "boolean" },
  skinType: enumOf(["oily", "dry", "combination", "normal"]),
  hydration: enumOf(["low", "ok", "good"]),
  concerns: { type: "array", items: obj({ key: enumOf(FACE_CONCERNS), severity: int, note: str }) },
  fatigue: int,
  summary: str,
  tips: strList,
  habits: { type: "array", items: obj({ habit: str, seen: str, fix: str }) },
});

const MEDICAL_CONDITIONS = [
  "diabetes_t1", "diabetes_t2", "prediabetes", "hypertension", "high_cholesterol", "hypothyroid",
  "hyperthyroid", "pcos", "asthma", "heart_disease", "kidney_disease", "fatty_liver", "anemia",
  "low_vitamin_d", "low_b12", "arthritis", "other",
];

const MEDICAL_SCHEMA = obj({
  isMedicalDocument: { type: "boolean" },
  conditions: { type: "array", items: obj({ key: enumOf(MEDICAL_CONDITIONS), label: str, evidence: str }) },
  labs: { type: "array", items: obj({ name: str, value: str, unit: str, flag: enumOf(["high", "low", "normal"]) }) },
  medications: strList,
  allergies: strList,
  restrictions: strList,
  summary: str,
});

const clamp = (n: unknown, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Math.round(Number.isFinite(Number(n)) ? Number(n) : lo)));

function handler(fn: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      res.json(await fn(req));
    } catch (err) {
      const status =
        err instanceof HttpError ? err.status
        : err instanceof Anthropic.APIError || err instanceof UpstreamError ? 502
        : 500;
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[${req.path}]`, message);
      res.status(status).json({ error: message });
    }
  };
}

function requireImage(req: Request): ImageInput {
  const image = req.body?.image;
  if (typeof image !== "string" || image.length < 100) {
    throw new Error("Missing base64 image");
  }
  const mediaType = req.body?.mediaType ?? req.body?.mime;
  return { base64: image, mediaType: typeof mediaType === "string" ? mediaType : "image/jpeg" };
}

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    vision: gemini ? GEMINI_MODEL : null,
    text: claude ? CLAUDE_MODEL : gemini ? GEMINI_MODEL : null,
  });
});

app.post(
  "/api/food",
  handler(async (req) => {
    const text = await ask({
      system:
        "You are a nutrition analyst for a wellness app used mostly in India. " +
        "Identify every distinct food or drink on the plate, including home-cooked Indian dishes. " +
        "Estimate a realistic portion and grams for each, then its nutrients for that portion. " +
        "Units: calories kcal; protein, carbs, fat, fiber, sugar in g; sodium, iron, calcium, potassium, vitC in mg; " +
        "vitA and vitB12 in mcg; vitD in mcg. score is a 0-100 meal quality score. " +
        "impact is one short sentence on how this meal will affect energy over the next 3 hours. " +
        "tips are up to 2 short, practical suggestions. If no food is visible, return an empty items list.",
      image: requireImage(req),
      text: "Analyse this meal.",
      schema: FOOD_SCHEMA,
      effort: "medium",
    });
    return JSON.parse(text);
  }),
);

app.post(
  "/api/screentime",
  handler(async (req) => {
    const text = await ask({
      system:
        "Read a phone Screen Time / Digital Wellbeing screenshot. Extract total screen minutes for the day, " +
        "per-app minutes, and a category for each app. Estimate lateNightMinutes (use after 11pm) from any hourly " +
        "chart if visible, otherwise 0. Only report what the screenshot shows.",
      image: requireImage(req),
      text: "Extract the screen time.",
      schema: SCREEN_SCHEMA,
    });
    return JSON.parse(text);
  }),
);

app.post(
  "/api/story",
  handler(async (req) => {
    const day = JSON.stringify(req.body?.day ?? {});
    const systems = JSON.stringify(req.body?.systems ?? {});
    const text = await ask({
      system:
        "You are the narrator of a person's digital body twin. Given their day data and body-system scores, " +
        "write `story`: 3-4 warm, plain-English sentences in second person describing the day and how it " +
        "affected their body, naming the cause-and-effect links. Then `insight`: one sentence with the single " +
        "most useful change for tomorrow. Wellness guidance only, never medical diagnosis.",
      text: `Day data: ${day}\nSystem scores (0-100): ${systems}`,
      schema: STORY_SCHEMA,
    });
    return JSON.parse(text);
  }),
);

const ORGANS: Record<string, string> = {
  mind: "the brain (focus, mood, alertness)",
  heart: "the heart (heart rate, stress, cardio fitness)",
  energy: "the body's energy system",
  metabolism: "the metabolism and gut (digestion, blood sugar)",
  muscles: "the muscles and posture",
  recovery: "the recovery and sleep system",
};

app.post(
  "/api/chat",
  handler(async (req) => {
    const organ = String(req.body?.organ ?? "heart");
    const question = String(req.body?.question ?? "").slice(0, 500);
    const context = JSON.stringify(req.body?.context ?? {});
    if (!question) throw new Error("Missing question");
    const reply = await ask({
      system:
        `You are ${ORGANS[organ] ?? ORGANS.heart} of the user, speaking in first person inside their body-twin app. ` +
        "Be warm, a little playful, and specific: cite their actual numbers from the context. " +
        "Answer in at most 3 short sentences and end with one concrete thing they can do. " +
        "Wellness guidance only; if they describe worrying symptoms, tell them to see a doctor.",
      text: `Today's data: ${context}\n\nUser asks: ${question}`,
      maxTokens: 1500,
    });
    return { reply };
  }),
);

app.post(
  "/api/face",
  handler(async (req) => {
    const text = await askVision({
      system:
        "You run a friendly wellness skin check from a selfie for a body-twin app. This is not a medical diagnosis. " +
        "Set faceFound to false if no human face is clearly visible (then fill the other fields with neutral defaults). " +
        "Judge only visible skin and tiredness: skinType, hydration, and concerns from this list only: " +
        `${FACE_CONCERNS.join(", ")}. severity is 1 (mild), 2 (moderate) or 3 (strong); note is a few words on where/what. ` +
        "Only list concerns you can actually see. fatigue is 0-100 for how tired the face looks (eyes, puffiness, dark circles). " +
        "Never comment on age, attractiveness, weight, gender, race or ethnicity. " +
        "summary is 1-2 kind, non-judgemental sentences in second person. " +
        "tips are 3-5 short, actionable habits (sleep, water, sunscreen, cleanser type, moisturiser...), no product brands, no medication. " +
        "habits: 2-4 entries linking what you SEE on the face to the person's habits in the context JSON (sleep hours, late-night screen minutes, " +
        "screen time, water glasses, sugar grams, steps). habit is a short name (e.g. \"Sleep 5.8 h\"), seen is the visible sign it explains " +
        "(e.g. \"dark circles and puffy lower lids\"), fix is one concrete change with a number (e.g. \"in bed by 11:30 pm for the next 7 nights\"). " +
        "Only use habits that are actually off in the context; if the context is empty, base them on common causes of what you see.",
      image: requireImage(req),
      text: `Do a wellness skin check on this selfie. Habit context: ${JSON.stringify(req.body?.context ?? {})}`,
      schema: FACE_SCHEMA,
      effort: "medium",
    });
    const { faceFound, ...result } = JSON.parse(text);
    if (!faceFound) throw new HttpError(422, "No face found");
    result.fatigue = clamp(result.fatigue, 0, 100);
    result.concerns = (result.concerns ?? [])
      .filter((c: { key: string }) => FACE_CONCERNS.includes(c.key))
      .map((c: { severity: unknown }) => ({ ...c, severity: clamp(c.severity, 1, 3) }));
    result.tips = (result.tips ?? []).slice(0, 5);
    result.habits = (result.habits ?? []).slice(0, 4);
    return result;
  }),
);

const EXERCISE_INSIGHT_SCHEMA = obj({
  headline: str,
  benefits: { type: "array", items: str },
  impact: str,
  muscles: { type: "array", items: str },
  tip: str,
});

const ACTIVITY_INSIGHT_SCHEMA = obj({
  headline: str,
  summary: str,
  benefits: { type: "array", items: str },
  today: str,
  week: str,
  tip: str,
});

const COACH =
  "You are the movement coach inside BodyVerse, a body-twin wellness app. The phone's motion sensors " +
  "detected the exercise automatically. Be warm, specific and brief; cite the user's real numbers. " +
  "Explain what the movement does for the body in plain words (muscles, joints, posture, heart, blood sugar, " +
  "mood) and how it moves their twin's systems (Muscles, Heart, Energy, Metabolism, Mind, Recovery). " +
  "Wellness guidance only, never medical diagnosis. Do not invent numbers that are not given.";

app.post(
  "/api/exercise-insight",
  handler(async (req) => {
    const data = JSON.stringify(req.body ?? {});
    const text = await ask({
      system:
        COACH +
        " For one exercise bout, write: `headline` (max 12 words, celebrates what they did), `benefits` (2-3 short " +
        "sentences, each one concrete benefit of this exercise), `impact` (one sentence on how this bout affects " +
        "their body right now and their twin), `muscles` (2-4 muscle names worked), `tip` (one short form tip based " +
        "on their flagged reps, or a progression idea if the form was clean).",
      text: `Exercise bout: ${data}`,
      schema: EXERCISE_INSIGHT_SCHEMA,
    });
    return JSON.parse(text);
  }),
);

app.post(
  "/api/medical",
  handler(async (req) => {
    const text = await askVision({
      system:
        "Read a photo of a medical report, prescription or lab result for a wellness app. " +
        "Set isMedicalDocument to false if the image is not a medical document (then return empty lists and an empty summary). " +
        "Only report what the document actually shows; never guess or add conditions that are not supported by it. " +
        `conditions: key from ${MEDICAL_CONDITIONS.join(", ")}; label is a plain-English name; ` +
        "evidence quotes the exact line or value from the document. Rules: a written diagnosis counts as-is; " +
        "HbA1c >= 6.5% means diabetes_t2 unless type 1 is stated; HbA1c 5.7-6.4% means prediabetes; " +
        "BP >= 140/90 means hypertension; LDL > 160 mg/dL or total cholesterol > 240 mg/dL means high_cholesterol; " +
        "TSH > 4.5 means hypothyroid; low TSH with high T3/T4 means hyperthyroid; haemoglobin below the reference range means anemia; " +
        "vitamin D < 20 ng/mL means low_vitamin_d; B12 < 200 pg/mL means low_b12. Use other for anything outside the list. " +
        "labs: every test result with name, value, unit and flag (high/low/normal against the document's reference range). " +
        "medications: drug names with dose/frequency as written. allergies: as written. " +
        "restrictions: doctor's instructions found in the document (e.g. avoid heavy lifting, low-salt diet). " +
        "summary: 1-2 plain sentences on what the document shows. Wellness guidance only, not medical advice.",
      image: requireImage(req),
      text: "Extract the health information from this document.",
      schema: MEDICAL_SCHEMA,
      effort: "medium",
      maxTokens: 6000,
    });
    const { isMedicalDocument, ...result } = JSON.parse(text);
    if (!isMedicalDocument) throw new HttpError(422, "Not a medical document");
    return result;
  }),
);

app.post(
  "/api/activity-insight",
  handler(async (req) => {
    const data = JSON.stringify(req.body ?? {});
    const text = await ask({
      system:
        COACH +
        " For a whole tracking session (possibly several exercises), write: `headline` (max 12 words), `summary` " +
        "(2-3 sentences on what this session did for their body as a whole), `benefits` (3 short sentences, the " +
        "combined benefits), `today` (one sentence recapping today's total movement, including earlier sessions), " +
        "`week` (one sentence on the trend across the last 7 days, day by day where it helps), `tip` (one concrete " +
        "suggestion for next time, such as a missing muscle group or a better day to train).",
      text: `Tracking session and history: ${data}`,
      schema: ACTIVITY_INSIGHT_SCHEMA,
    });
    return JSON.parse(text);
  }),
);

// Dev aid: the app posts raw motion recordings here so rep detection can be tuned offline.
app.post(
  "/api/debug-motion",
  handler(async (req) => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const dir = new URL("../debug/", import.meta.url);
    await mkdir(dir, { recursive: true });
    const name = `motion-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    await writeFile(new URL(name, dir), JSON.stringify(req.body ?? {}));
    console.log(`[debug-motion] saved ${name} (${req.body?.samples?.length ?? 0} samples)`);
    return { ok: true };
  }),
);

const TODAY_PLAN_SCHEMA = obj({
  status: enumOf(["on_track", "slipping", "off_track"]),
  headline: str,
  why: str,
  actions: {
    type: "array",
    items: obj({ slot: str, time: { type: "number" }, kind: enumOf(["eat", "move", "sleep", "mind", "skin"]), title: str, detail: str }),
  },
  foods: { type: "array", items: obj({ name: str, why: str }) },
  products: { type: "array", items: obj({ id: str, why: str }) },
  encouragement: str,
});

// The Future page's daily brief: every scan, habit and workout in, one honest plan for the rest of today out.
app.post(
  "/api/today-plan",
  handler(async (req) => {
    const data = JSON.stringify(req.body ?? {});
    const text = await ask({
      system:
        "You are the daily coach inside BodyVerse, a body-twin wellness app. You get everything the app knows: profile, " +
        "today and yesterday, the body scan (shape, posture, waist), the face scan (skin, tiredness), medical conditions, " +
        "workouts this week (GPS walks/runs and arm sessions), habit problems, the user's own preferred times, and product " +
        "candidates. Judge honestly whether today is on_track, slipping or off_track and say why in one sentence with their " +
        "real numbers. Then plan the REST of today (only times after nowHour, before bedtime): 3-6 actions. Each action has " +
        "a slot (breakfast, lunch, snack, dinner, walk, walk2, workout, breathe, caffeine, screens, bed, skin), a clock-hour " +
        "time (decimal, e.g. 19.5), a kind, a short title and a one-sentence detail. RESPECT userTimes: when a slot has a " +
        "user time, use exactly that time. Suggest 2-4 specific foods (Indian staples welcome) that fix today's gaps, " +
        "respecting conditions and allergies (diabetes: low-GI, no sweets). Pick 0-3 products ONLY by id from productCandidates " +
        "when they genuinely help today. Never prescribe medicine. encouragement is one warm, specific line. Be brief.",
      text: `Everything about today: ${data}`,
      schema: TODAY_PLAN_SCHEMA,
      maxTokens: 2500,
    });
    const plan = JSON.parse(text);
    const ids = new Set(((req.body?.productCandidates ?? []) as { id: string }[]).map((p) => p.id));
    plan.products = (plan.products ?? []).filter((p: { id: string }) => ids.has(p.id)).slice(0, 3);
    plan.actions = (plan.actions ?? []).slice(0, 6);
    return plan;
  }),
);

app.listen(PORT, "0.0.0.0", () => {
  console.log(`BodyVerse AI server on http://0.0.0.0:${PORT}`);
  console.log(`  photo scanning: ${gemini ? GEMINI_MODEL : "OFF (set GEMINI_API_KEY in .env)"}`);
  console.log(`  gemini keys:    ${geminiClients.map((c) => c.name).join(" -> ") || "none"}`);
  console.log(`  story + chat:   ${claude ? CLAUDE_MODEL : gemini ? GEMINI_MODEL : "OFF"}`);
});
