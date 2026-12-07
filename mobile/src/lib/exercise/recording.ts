/**
 * Dev aid: raw motion recordings of tracking sessions, sent to the local server so rep detection can
 * be tuned on real movement. Each one is kept on the phone until the server has it, so a dropped
 * connection doesn't lose it; pending ones are retried the next time tracking opens.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "bodyverse.motion-recordings.pending";
/** Keep at most this many unsent recordings. */
const MAX_PENDING = 5;

export interface Recording {
  trackId: string;
  bouts: { exercise: string; reps: number }[];
  /** [t, ax, ay, az, gx, gy, gz] per sample. */
  samples: number[][];
}

async function readPending(): Promise<Recording[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Recording[]) : [];
  } catch {
    return [];
  }
}

async function send(serverUrl: string, r: Recording): Promise<boolean> {
  try {
    const res = await fetch(`${serverUrl}/api/debug-motion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(r),
    });
    return res.ok;
  } catch (e) {
    console.log(`[recording] send failed: ${String(e)}`);
    return false;
  }
}

/** Sends every recording still on the phone; keeps the ones that fail. */
export async function flushRecordings(serverUrl: string): Promise<void> {
  const pending = await readPending();
  if (!pending.length) return;
  const left: Recording[] = [];
  for (const r of pending) if (!(await send(serverUrl, r))) left.push(r);
  console.log(`[recording] ${pending.length} pending, ${pending.length - left.length} sent to ${serverUrl}`);
  await AsyncStorage.setItem(KEY, JSON.stringify(left)).catch(() => undefined);
}

/** Stores a recording on the phone, then tries to send everything pending. */
export async function saveRecording(serverUrl: string, r: Recording): Promise<void> {
  const pending = (await readPending()).concat([r]).slice(-MAX_PENDING);
  await AsyncStorage.setItem(KEY, JSON.stringify(pending)).catch(() => undefined);
  await flushRecordings(serverUrl);
}
