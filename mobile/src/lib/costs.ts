/**
 * "What your habits are costing you": each habit that's off, what it does to the body
 * (from sleep, nutrition and activity research, stated plainly), and the one change that
 * fixes it. Sleep uses last night; the rest use yesterday's full day, so a morning with
 * zero steps so far isn't treated as a bad day.
 */
import type { IconKey } from "@/components/Icon";
import { dayNutrients } from "./engine";
import type { DayLog } from "./types";

export interface HabitCost {
  key: string;
  icon: IconKey;
  /** What happened, with the number: "You slept 6.2 h". */
  habit: string;
  /** 1 = worth fixing, 2 = hurting you, 3 = hurting you a lot. */
  severity: 1 | 2 | 3;
  effects: string[];
  fix: string;
}

const h1 = (n: number) => n.toFixed(1).replace(/\.0$/, "");

export function habitCosts(today: DayLog, history: DayLog[]): { costs: HabitCost[]; basis: string } {
  const past = history.filter((d) => d.date < today.date);
  const yesterday = past.length ? past[past.length - 1] : null;
  const ref = yesterday ?? today;
  const basis = yesterday ? "Sleep is last night; the rest is yesterday's full day." : "Based on today so far.";
  const costs: HabitCost[] = [];

  // ---- Sleep (last night)
  const sleep = today.sleepHours;
  const week = past.slice(-6).map((d) => d.sleepHours).filter((x) => x > 0);
  const shortNights = [...week, sleep].filter((x) => x > 0 && x < 7).length;
  if (sleep > 0 && sleep < 7) {
    const effects = [
      "Hunger hormones shift: ghrelin up, leptin down. People eat about 300 kcal more the next day, mostly sweets and fried food.",
      "Insulin works less well, so the same meal raises blood sugar higher.",
      "Reaction time and focus drop. You feel fine, but tests say otherwise.",
      "Dark circles, puffier eyes and duller skin. People rate faces as more tired after one short night.",
      "A shorter fuse: the emotional centre of the brain reacts about 60% more strongly.",
    ];
    if (sleep < 6) effects.unshift("Under 6 h your odds of catching a cold are about 4× higher than at 7 h or more.");
    if (shortNights >= 4)
      effects.unshift(`${shortNights} short nights this week. Two weeks of 6 h nights impairs attention as much as one whole night without sleep.`);
    costs.push({
      key: "sleep",
      icon: "sleep",
      habit: `You slept ${h1(sleep)} h`,
      severity: sleep < 6 ? 3 : 2,
      effects,
      fix: `Get ${h1(Math.max(0.5, 7.5 - sleep))} h more: lights out 1 h earlier tonight, phone charging outside the bedroom.`,
    });
  }

  // ---- Late-night screen
  if ((today.lateScreenMin ?? 0) >= 30) {
    costs.push({
      key: "late",
      icon: "night",
      habit: `${today.lateScreenMin} min on your phone after bedtime`,
      severity: (today.lateScreenMin ?? 0) >= 60 ? 3 : 2,
      effects: [
        "Bright screens and scrolling delay melatonin, pushing real sleep later even after you put the phone down.",
        "Deep sleep shrinks, so the hours you do sleep repair less.",
        "Next-day cravings and low mood, the same chain as short sleep.",
      ],
      fix: "Phone down 1 h before bed. Turn on grayscale or bedtime mode at the same time every night.",
    });
  }

  // ---- Screen time (full day)
  const screenH = ref.screenMin / 60;
  if (screenH >= 4) {
    costs.push({
      key: "screen",
      icon: "phone",
      habit: `${h1(screenH)} h of screen time${yesterday ? " yesterday" : ""}`,
      severity: screenH >= 6 ? 3 : screenH >= 5 ? 2 : 1,
      effects: [
        "Looking down at a phone loads the neck with 15–25 kg, the main cause of forward head posture.",
        "Eye strain and dry eyes: blinking drops by about half while staring at screens.",
        "Short-video apps train the brain for constant novelty, making study and work feel harder to start.",
        "Time sitting still: every hour on the phone is usually an hour not moving.",
      ],
      fix: `Cut ${Math.round((screenH - 3) * 60)} min: set a 30-minute daily limit on your top social app and keep it off the home screen.`,
    });
  }

  // ---- Steps
  if (ref.steps > 0 && ref.steps < 6000) {
    costs.push({
      key: "steps",
      icon: "steps",
      habit: `${ref.steps.toLocaleString()} steps${yesterday ? " yesterday" : ""}`,
      severity: ref.steps < 3000 ? 3 : 2,
      effects: [
        "Muscles that don't contract don't pull sugar out of the blood, so it stays high longer after meals.",
        "Under about 5,000 steps a day, blood fats and waist size start to creep up within weeks.",
        "Less movement means stiffer hips and lower back, especially if you sit most of the day.",
        "Walking is one of the strongest mood lifters there is; skipping it shows up as low energy.",
      ],
      fix: `Add ${Math.round((8000 - ref.steps) / 100) * 100} steps: a 10-minute walk after each meal covers most of it.`,
    });
  }

  // ---- Sugar and water (full day)
  if (ref.meals.length) {
    const n = dayNutrients(ref);
    if (n.sugar > 36) {
      costs.push({
        key: "sugar",
        icon: "sugar",
        habit: `${Math.round(n.sugar)} g of sugar${yesterday ? " yesterday" : ""}`,
        severity: n.sugar > 60 ? 3 : 2,
        effects: [
          "A fast spike then a crash about 2 hours later: the slump and the next craving.",
          "Extra sugar is stored around the belly first, the riskiest place for fat.",
          "Sugar spikes are linked to breakouts and to skin ageing faster (glycation stiffens collagen).",
        ],
        fix: "Swap sweet drinks and desserts for fruit, curd or nuts. Have sweets right after a meal, never on an empty stomach.",
      });
    }
    if (n.protein < 50) {
      costs.push({
        key: "protein",
        icon: "meal",
        habit: `Only ${Math.round(n.protein)} g protein${yesterday ? " yesterday" : ""}`,
        severity: 1,
        effects: ["Low protein means more hunger between meals and slower muscle repair after exercise.", "Hair, nails and skin all rebuild from protein."],
        fix: "Add one protein to every meal: eggs, paneer, dal, curd, chicken or soya.",
      });
    }
  }
  if (ref.water > 0 && ref.water < 6) {
    costs.push({
      key: "water",
      icon: "water",
      habit: `${ref.water} glasses of water${yesterday ? " yesterday" : ""}`,
      severity: ref.water < 4 ? 2 : 1,
      effects: [
        "Even mild dehydration (1–2%) brings headaches, tiredness and worse concentration.",
        "Skin looks duller and fine lines show more.",
        "Thirst is often mistaken for hunger.",
      ],
      fix: "A glass when you wake, one with every meal, and a bottle on your desk: that's 8 without thinking.",
    });
  }

  // ---- No exercise in a week
  const weekWorkout = [...past.slice(-6), today].reduce((a, d) => a + (d.workoutMin ?? 0), 0);
  if (past.length >= 3 && weekWorkout < 30) {
    costs.push({
      key: "workout",
      icon: "workout",
      habit: `${weekWorkout} min of exercise this week`,
      severity: 2,
      effects: [
        "After 25, untrained muscle shrinks about 1% a year, and metabolism slows with it.",
        "Strength training is one of the best treatments for low mood and poor sleep.",
      ],
      fix: "Three 20-minute sessions this week: squats, push-ups, rows and a plank. Your plan has the exact moves.",
    });
  }

  costs.sort((a, b) => b.severity - a.severity);
  return { costs, basis };
}
