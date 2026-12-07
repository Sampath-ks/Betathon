# BodyVerse

**Your Life. Your Body. Your Digital Twin.**

Hackathon project for the **Fitness track**.

BodyVerse is a mobile app that builds a living digital twin of you. It scans your body with the phone camera, turns it into a pixel-art avatar, fills in your day automatically from your phone, and shows how your meals, workouts, sleep, screen time and focus affect your body as one connected system.

> Fitness apps tell you what you did. BodyVerse shows you what it's doing to you, and who you'll become.

---

## The problem

Every meal, workout, hour of sleep, screen session and burst of focus shapes how the body works. Yet this data is scattered across separate apps, so nobody sees how their habits **together** change their well-being.

## Our solution

| Problem statement asks for | How BodyVerse covers it |
|---|---|
| Track meals, workouts, sleep, screen time, focus | An agent collects all five automatically, with at most one tap |
| A living digital reflection | A pixel twin that reacts to how you live |
| Internal physiological systems | X-ray mode with 6 body systems, scored 0–100 |
| External physical evolution | Camera body scans, posture tracking, Future Self projection |
| Go beyond recording | Cause-and-effect chains, forecasts, talk to your body |
| One interconnected system | Ripple View and body connection map |

---

## Features

Priority: 🔴 must have · 🟠 differentiator · 🟡 extra · ⚪ trust and polish

### A. Onboarding and body scan
- 🔴 **Profile setup:** age, height, weight and goal
- 🔴 **Permissions screen:** camera, steps, location, screen time and notifications, each with a reason
- 🔴 **Full-body camera scan:** front and side capture with a guide outline, countdown and scan animation
- 🟠 **Live skeleton overlay** while scanning
- 🔴 **Body report:** proportions, shoulder-to-hip ratio, waist-to-height ratio, body shape and symmetry
- 🟠 **Posture analysis:** head pushed forward, shoulder tilt and slouch, with a score and fix exercises
- 🟠 **Weekly re-scan** to track visible change
- ⚪ **Scan quality coach:** distance, lighting and background tips

### B. Pixel twin
- 🔴 **Pixel avatar generated from your own scan**
- 🔴 **Living reactions:** sleepy, stressed, energised, post-workout, too much screen time
- 🔴 **X-ray mode:** pixel organs glowing green, amber or red
- 🔴 **Six systems:** 🧠 Mind · ❤️ Heart · ⚡ Energy · 🔥 Metabolism · 💪 Muscles · 😴 Recovery
- 🔴 **Tap a system to see why** its score is what it is
- 🟡 **Evolution timeline** of weekly pixel twins
- 🟡 **Body Age** score

### C. Auto-tracking agent
- 🔴 **Steps and distance** from the phone's step counter (Health Connect / Apple Health)
- 🔴 **Place detection:** gym, restaurant, office, home or park, using geofences, place type and how long you stayed
- 🔴 **Workout detection:** gym stay plus phone motion
- 🔴 **Sleep detection:** from phone inactivity at night and motion
- 🔴 **Screen time per app:** Android usage stats, or a screenshot read by AI on iPhone
- 🟠 **Focus sessions:** focus timer that counts distraction app opens
- 🟡 **Food orders** read from order emails and notifications
- 🔴 **One-tap questions only when the agent is unsure**
- 🟠 **Confidence badges:** 🟢 measured · 🟡 inferred · 🔴 asked
- 🔴 **Agent Timeline:** the day, written by the agent

### D. Food and nutrition
- 🔴 **Food photo scan:** detects each dish, including home-cooked Indian food
- 🔴 **Full nutrition card:** calories, protein, carbs, fat, fibre, sugar, sodium, iron, calcium, potassium, and vitamins A, C, D and B12
- 🔴 **Portion picker** with editable values
- 🟠 **Barcode scan** for packaged food (Open Food Facts)
- 🟠 **Meal quality score** and **blood sugar impact**
- 🟠 **Meal Impact Prediction:** "Energy crash around 3:30pm. A 10-minute walk will soften it."
- 🔴 **Daily nutrition rings** and nutrient gap alerts
- 🟡 **Learns your usual meals** for one-tap logging
- ⚪ **Water tracker**

### E. Body check-ins (phone sensors)
- 🟠 **Fingertip heart rate:** camera and flash, about 30 seconds
- 🟠 **Reaction-time test** for alertness
- 🔴 **Mood check** with one emoji tap
- 🟠 **Morning Body Scan:** heart rate, reaction test and mood in 60 seconds
- 🟡 **Breathing exercise** with heart rate before and after

### F. Intelligence
- 🔴 **Ripple View:** animated chains like `late reels → 5h sleep → stress ↑ → sugar craving → skipped gym`
- 🟠 **Body connection map** of how habits and systems link
- 🟠 **Talk to Your Body:** organs answer in first person
- 🟠 **Body Forecast:** tomorrow's energy and sleep, shown like a weather report
- 🟡 **Body Clock:** your day plotted against your natural 24-hour rhythm
- 🟡 **Habit Cost Receipt:** what one habit cost each body system
- 🔴 **Morning Brief:** three small actions for today
- 🟡 **Weekly Body Story:** a shareable recap card

### G. Future Self
- 🔴 **What-if sliders:** sleep, steps, sugar, screen time and workouts
- 🔴 **Pixel twin changes live** as you move the sliders
- 🔴 **Today vs 30 days, 90 days or 1 year**
- 🟠 **Current path vs better path** comparison
- 🟡 **7-Day Body Experiment** with before and after results

### H. Motivation
- 🟠 Twin Health Score and streaks
- 🟡 Smart nudges based on the forecast
- 🟡 Pixel twin achievements and unlockable outfits

### I. Trust and demo
- 🔴 **On-device body scan:** photos never leave the phone
- ⚪ **Privacy panel:** see what's collected and turn off any data source
- ⚪ **Wellness, not medical advice**
- 🔴 **Demo Mode:** a two-week story (bad week, then good week) for live demos

---

## What the phone can and cannot capture

| Captured automatically | Needs one tap or photo | Not captured |
|---|---|---|
| Steps, distance, places, gym visits, sleep window, Android screen time, focus sessions | Food (photo), mood (emoji), portion size, iPhone screen time (screenshot) | Body fat %, blood sugar, alcohol or smoking (unless logged) |

---

## App screens

```
🧍 Twin     → pixel twin, X-ray mode, system scores, Morning Brief
📅 Day      → agent timeline, one-tap questions, Ripple View
🍽 Food     → camera scan, nutrition card, daily rings
🔮 Future   → what-if sliders, today vs future twin
👤 Me       → body scan, check-ins, weekly story, privacy, Demo Mode
```

## Tech stack

| Layer | Tool |
|---|---|
| Mobile app | React Native, Expo SDK 58, Expo Router, TypeScript |
| Body scan (on-device) | MediaPipe Pose Landmarker (33 points + body outline) running in a hidden WebView |
| Pixel twin | Body outline → 24×48 sprite, drawn with `react-native-svg` |
| Fingertip heart rate | Camera + flash, red-channel PPG, heart rate + HRV (RMSSD) |
| Steps | Phone step counter (`expo-sensors` Pedometer), no watch needed |
| Places / gym detection | `expo-location` + OpenStreetMap Overpass place types |
| AI photo scanning (food, screen-time screenshots) | Gemini (`gemini-3.5-flash`, falls back to other Gemini models when busy) through `/server`, so the key never ships in the app |
| AI story + organ chat | Claude (`claude-opus-5-5`) if `ANTHROPIC_API_KEY` is set, otherwise Gemini |
| Nutrition | Claude vision estimates, built-in Indian food table (offline), Open Food Facts (barcodes) |
| Storage | AsyncStorage, all on the phone |

---

## Run it

### Quick start (phone on USB)

```bash
cp server/.env.example server/.env   # add GEMINI_API_KEY
npm run dev                          # from the repo root
```

This forwards the ports over USB, starts the AI server and opens the app on the phone. Both reload by themselves when code changes. Press Ctrl+C to stop.

### 1. AI server (laptop)

```bash
cd server
npm install
cp .env.example .env        # add GEMINI_API_KEY (ANTHROPIC_API_KEY optional)
npm start                   # http://0.0.0.0:8787
```

### 2. Mobile app

```bash
cd mobile
npm install
npx expo start              # scan the QR code with Expo Go on your phone
```

The phone and laptop must be on the **same Wi-Fi**. The app finds the server automatically on port 8787. To change it, go to **Me → AI server**.

**No server? The app still works.** Food falls back to the built-in food list, organ chat and stories use local logic, and the body scan always runs on the phone.

**Presenting?** Go to **Me → Load demo story**. It plays two weeks: a rough exam week, then a reset week.

### Project structure

```
mobile/src/app/        screens (Expo Router)
  (tabs)/index.tsx     Twin: pixel twin, X-ray, systems, morning brief, story
  (tabs)/day.tsx       agent timeline, ripple view, body clock, habit receipt, screen time
  (tabs)/food.tsx      photo/barcode/list food scan, full nutrition, water, gaps
  (tabs)/future.tsx    what-if sliders, today vs future twin, 7-day experiment
  (tabs)/me.tsx        scans + evolution, privacy, server, demo
  scan.tsx             full-body camera scan
  checkin.tsx          fingertip pulse, reaction test, mood
  chat.tsx             talk to your body
  story.tsx            weekly body story
  focus.tsx            focus timer
mobile/src/lib/
  engine.ts            twin engine: system scores with reasons, ripple, forecast, future projection
  sensors.ts           auto-tracking agent: steps, places, workouts, sleep inference
  scanner-html.ts      on-device MediaPipe body scan + heart-rate pages
  nutrition.ts         nutrient maths, targets, offline food table, Open Food Facts
  demo.ts              two-week demo story
server/src/index.ts    Claude proxy: /api/food, /api/screentime, /api/story, /api/chat
```

### Build status

✅ Built: everything 🔴, plus posture analysis, fingertip heart rate, reaction test, Talk to Your Body, Body Forecast, Meal Impact Prediction, barcode scan, Body Clock, Habit Cost Receipt, Weekly Body Story, Body Age, scan evolution timeline, 7-day experiment, privacy panel, water tracker, focus sessions.

🚧 Needs a development build (not Expo Go): background geofencing, Health Connect / HealthKit step history on Android, per-app screen time on Android. Until then, the app counts steps while it's open, checks location when it's opened, and reads screen time from a screenshot.

⏭ Not built yet: food orders from email, learned usual meals, smart push nudges, twin outfits/achievements.

---

*BodyVerse is a wellness tool. It does not provide medical diagnosis.*
