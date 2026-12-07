/**
 * BodyVerse visual language: an anatomy atlas, not a neon dashboard.
 * Warm paper, soft ink, one oxblood accent taken from the muscle plate.
 * The background matches the body illustrations exactly, so the figure
 * sits on the page with no visible edge.
 */
export const colors = {
  bg: "#F2ECE7", // paper — identical to the body plates' background
  bgSoft: "#ECE5DE", // slightly deeper paper for inputs
  card: "#F7F3EF", // raised sheet
  cardHi: "#E6DED5", // pressed / soft button
  border: "#D9CFC4", // hairline
  text: "#1C1B19", // soft ink
  textDim: "#6F685F", // warm grey
  textFaint: "#A39A8F",
  accent: "#8E2F28", // oxblood
  accent2: "#5B6B5A", // deep sage, secondary
  good: "#5F7A5C", // sage
  warn: "#B0822F", // ochre
  bad: "#9C3A2E", // brick
  blue: "#4F6478", // slate
  pink: "#A0566B", // dusty rose
  onAccent: "#F7F3EF",
};

/** Font families, loaded in the root layout. */
export const fonts = {
  serif: "InstrumentSerif_400Regular",
  serifItalic: "InstrumentSerif_400Regular_Italic",
  sans: "InstrumentSans_400Regular",
  sansMedium: "InstrumentSans_500Medium",
  sansBold: "InstrumentSans_600SemiBold",
  mono: "JetBrainsMono_400Regular",
  monoMedium: "JetBrainsMono_500Medium",
};

export const mono = fonts.mono;

export function scoreColor(score: number): string {
  if (score >= 70) return colors.good;
  if (score >= 45) return colors.warn;
  return colors.bad;
}

export function scoreLabel(score: number): string {
  if (score >= 80) return "Thriving";
  if (score >= 70) return "Good";
  if (score >= 55) return "Okay";
  if (score >= 45) return "Strained";
  return "Struggling";
}

export const SYSTEM_META = {
  mind: { label: "Mind", emoji: "🧠", color: "#6E5A7E" },
  heart: { label: "Heart", emoji: "❤️", color: "#8E2F28" },
  energy: { label: "Energy", emoji: "⚡", color: "#B0822F" },
  metabolism: { label: "Metabolism", emoji: "🔥", color: "#A65A32" },
  muscles: { label: "Muscles", emoji: "💪", color: "#4F6478" },
  recovery: { label: "Recovery", emoji: "😴", color: "#5F7A5C" },
} as const;
