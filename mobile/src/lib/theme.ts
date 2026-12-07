import { Platform } from "react-native";

export const colors = {
  bg: "#070A14",
  bgSoft: "#0D1222",
  card: "#121A2E",
  cardHi: "#18223B",
  border: "#22304F",
  text: "#E8EEFF",
  textDim: "#8E9BC0",
  textFaint: "#56627F",
  accent: "#7C5CFF",
  accent2: "#2EE6D6",
  good: "#3BE38A",
  warn: "#FFC145",
  bad: "#FF5C7A",
  blue: "#4DA3FF",
  pink: "#FF7AD9",
};

export const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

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
  mind: { label: "Mind", emoji: "🧠", color: "#B28CFF" },
  heart: { label: "Heart", emoji: "❤️", color: "#FF5C7A" },
  energy: { label: "Energy", emoji: "⚡", color: "#FFC145" },
  metabolism: { label: "Metabolism", emoji: "🔥", color: "#FF8A4C" },
  muscles: { label: "Muscles", emoji: "💪", color: "#4DA3FF" },
  recovery: { label: "Recovery", emoji: "😴", color: "#2EE6D6" },
} as const;
