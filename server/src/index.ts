/**
 * BodyVerse AI proxy.
 *
 * Keeps the AI credentials on the server so they never ship inside the
 * mobile app. Every endpoint returns JSON; on failure it returns a non-2xx
 * status and the app falls back to its offline estimates.
 *
 * Photo scanning (food photos, screen-time screenshots) uses Gemini.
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

const gemini = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;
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
  /** Gemini model to try first. */
  model?: string;
}

/** Thrown when the upstream AI provider fails, so the route answers 502. */
class UpstreamError extends Error {}

/** One Gemini call; with a schema the reply is constrained to that JSON shape. */
async function askGemini({ system, text, image, schema, maxTokens = 4000, model: preferred }: AskOptions): Promise<string> {
  if (!gemini) throw new Error("GEMINI_API_KEY is not set in server/.env");
  const parts = [
    ...(image ? [{ inlineData: { mimeType: image.mediaType, data: image.base64 } }] : []),
    { text },
  ];
  let response;
  let lastError = "";
  // Busy models (503/429) are common: try the chosen model, then fall back to others.
  for (const model of preferred ? [...new Set([preferred, ...GEMINI_MODELS])] : GEMINI_MODELS) {
    try {
      response = await withTimeout(gemini.models.generateContent({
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
      console.warn(`[gemini] ${model} failed${busy ? " (busy), trying next model" : ""}: ${lastError.slice(0, 120)}`);
      if (!busy) break;
    }
  }
  if (!response) throw new UpstreamError(`Gemini: ${lastError}`);
  const out = response.text?.trim();
  if (!out) {
    throw new UpstreamError(`Gemini returned no text (${response.candidates?.[0]?.finishReason ?? "unknown reason"})`);
  }
  return out;
}

/** One Claude call with server-side refusal fallback; returns the reply text. */
async function askClaude({ system, text, schema, effort = "low", maxTokens = 4000 }: AskOptions): Promise<string> {
  if (!claude) throw new Error("ANTHROPIC_API_KEY is not set");
  const response = await claude.beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    system,
    output_config: schema ? { effort, format: { type: "json_schema", schema } } : { effort },
    messages: [{ role: "user", content: [{ type: "text", text }] }],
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

function handler(fn: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      res.json(await fn(req));
    } catch (err) {
      const status = err instanceof Anthropic.APIError || err instanceof UpstreamError ? 502 : 500;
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
  return { base64: image, mediaType: typeof req.body?.mediaType === "string" ? req.body.mediaType : "image/jpeg" };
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

const FORM_COACH_SUMMARY_SCHEMA = obj({
    headline: str,
    day_summary: str,
    what_went_well: { type: "array", items: str },
    what_to_improve: { type: "array", maxItems: 3, items: obj({ issue: str, why_it_matters: str, fix: str }) },
    next_workout: obj({ exercise: str, sets: { type: "integer" }, reps: { type: "integer" }, focus: str }),
    recovery_tip: str,
    motivation: str,
});

// Form Coach: the camera checked the user's form live; write the workout summary from its stats.
app.post(
  "/api/form-coach-summary",
  handler(async (req) => {
    const data = JSON.stringify(req.body ?? {}).slice(0, 8000);
    const opts: AskOptions = {
      system:
        "You are the Form Coach inside BodyVerse, a wellness app. The phone camera tracked one workout, " +
        "recognised the exercises by itself (`workout.exercises` lists each one) and checked the user's form " +
        "live; you get only the numbers. Write a short, specific, encouraging review. " +
        "Rules: use the user's actual numbers (reps, good vs bad reps, form score, mistake counts, tempo, " +
        "duration, the last 7 days); never invent numbers; at most 3 items in `what_to_improve`, taken from the " +
        "most frequent mistakes, each with why it matters and one concrete fix; `what_went_well` has 2-3 short " +
        "items; `next_workout` gives realistic sets and reps (for a plank hold, `reps` is seconds); keep every " +
        "field to 1-2 sentences; plain friendly language; no medical claims or diagnoses.",
      text: `Workout data: ${data}`,
      schema: FORM_COACH_SUMMARY_SCHEMA,
      model: "gemini-3.8-flash",
      maxTokens: 2000,
    };
    // Gemini as specified for Form Coach; another configured provider only if Gemini isn't set up.
    const text = gemini ? await askGemini(opts) : await ask(opts);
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

app.listen(PORT, "0.0.0.0", () => {
  console.log(`BodyVerse AI server on http://0.0.0.0:${PORT}`);
  console.log(`  photo scanning: ${gemini ? GEMINI_MODEL : "OFF (set GEMINI_API_KEY in .env)"}`);
  console.log(`  story + chat:   ${claude ? CLAUDE_MODEL : gemini ? GEMINI_MODEL : "OFF"}`);
});
