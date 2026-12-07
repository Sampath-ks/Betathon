/** The user's learned curl and raise (see arms.ts), kept on the phone so teaching happens once. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ArmProfile } from "./auto";

const KEY = "bodyverse.arm-profile";

export async function loadArmProfile(): Promise<ArmProfile | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ArmProfile) : null;
  } catch {
    return null;
  }
}

export async function saveArmProfile(p: ArmProfile): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(p)).catch(() => undefined);
}

export async function clearArmProfile(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}
