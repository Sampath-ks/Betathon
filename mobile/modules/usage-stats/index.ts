import { requireOptionalNativeModule } from "expo";

export interface UsageEvent {
  t: number; // epoch ms
  type: "on" | "off" | "app" | "away";
  pkg: string;
  label: string;
}

interface UsageStatsNative {
  hasPermission(): boolean;
  openSettings(): void;
  getEvents(start: number, end: number): Promise<UsageEvent[]>;
}

/** Null inside Expo Go (no custom native code); present in the BodyVerse development build. */
const native = requireOptionalNativeModule<UsageStatsNative>("UsageStats");

export const usageAvailable = native != null;

export function hasUsageAccess(): boolean {
  try {
    return native?.hasPermission() ?? false;
  } catch {
    return false;
  }
}

export function openUsageAccessSettings(): void {
  native?.openSettings();
}

export async function getUsageEvents(start: number, end: number): Promise<UsageEvent[]> {
  if (!native) return [];
  try {
    return await native.getEvents(start, end);
  } catch {
    return [];
  }
}
