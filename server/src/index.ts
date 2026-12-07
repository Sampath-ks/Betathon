/**
 * BodyVerse AI proxy.
 *
 * Keeps the Claude credentials on the server so they never ship inside the
 * mobile app. Every endpoint returns JSON; on failure it returns a non-2xx
 * status and the app falls back to its offline estimates.
 */
import Anthropic from "@anthropic-ai/sdk";
import express from "express";
import type { Request, Response } from "express";

const MODEL = "claude-opus-5-5";
const PORT = Number(process.env.PORT ?? 8787);
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

const client = new Anthropic();
const app = express();
app.use(express.json({ limit: "12mb" }));

type JsonSchema = Record<string, unknown>;
type Effort = "low" | "medium" | "high";

interface AskOptions {
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  schema?: JsonSchema;
  effort?: Effort;
  maxTokens?: number;
}

/** One Claude call with server-side refusal fallback; returns the reply text. */
async function ask({ system, content, schema, effort = "low", maxTokens = 4000 }: AskOptions): Promise<string> {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    system,
    output_config: schema
      ? { effort, format: { type: "json_schema", schema } }
      : { effort },
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") {
    throw new Error("Claude declined this request");
  }
  return response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

function imageBlock(base64: string, mediaType = "image/jpeg"): Anthropic.Beta.BetaImageBlockParam {
  return {
    type: "image",
    source: { type: "base64", media_type: mediaType as "image/jpeg", data: base64 },
  };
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
      const status = err instanceof Anthropic.APIError ? 502 : 500;
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[${req.path}]`, message);
      res.status(status).json({ error: message });
    }
  };
}

function requireImage(req: Request): { image: string; mediaType: string } {
  const image = req.body?.image;
  if (typeof image !== "string" || image.length < 100) {
    throw new Error("Missing base64 image");
  }
  return { image, mediaType: typeof req.body?.mediaType === "string" ? req.body.mediaType : "image/jpeg" };
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, model: MODEL });
});

app.post(
  "/api/food",
  handler(async (req) => {
    const { image, mediaType } = requireImage(req);
    const text = await ask({
      system:
        "You are a nutrition analyst for a wellness app used mostly in India. " +
        "Identify every distinct food or drink on the plate, including home-cooked Indian dishes. " +
        "Estimate a realistic portion and grams for each, then its nutrients for that portion. " +
        "Units: calories kcal; protein, carbs, fat, fiber, sugar in g; sodium, iron, calcium, potassium, vitC in mg; " +
        "vitA and vitB12 in mcg; vitD in mcg. score is a 0-100 meal quality score. " +
        "impact is one short sentence on how this meal will affect energy over the next 3 hours. " +
        "tips are up to 2 short, practical suggestions. If no food is visible, return an empty items list.",
      content: [imageBlock(image, mediaType), { type: "text", text: "Analyse this meal." }],
      schema: FOOD_SCHEMA,
      effort: "medium",
    });
    return JSON.parse(text);
  }),
);

app.post(
  "/api/screentime",
  handler(async (req) => {
    const { image, mediaType } = requireImage(req);
    const text = await ask({
      system:
        "Read a phone Screen Time / Digital Wellbeing screenshot. Extract total screen minutes for the day, " +
        "per-app minutes, and a category for each app. Estimate lateNightMinutes (use after 11pm) from any hourly " +
        "chart if visible, otherwise 0. Only report what the screenshot shows.",
      content: [imageBlock(image, mediaType), { type: "text", text: "Extract the screen time." }],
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
      content: [{ type: "text", text: `Day data: ${day}\nSystem scores (0-100): ${systems}` }],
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
      content: [{ type: "text", text: `Today's data: ${context}\n\nUser asks: ${question}` }],
      maxTokens: 1500,
    });
    return { reply };
  }),
);

app.listen(PORT, "0.0.0.0", () => {
  console.log(`BodyVerse AI server on http://0.0.0.0:${PORT} (model ${MODEL})`);
});
