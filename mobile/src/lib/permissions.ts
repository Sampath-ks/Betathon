/**
 * One place for every runtime permission.
 *
 * Fixes three problems the old flow had:
 *  1. Buttons showed "Allow" even when access was already granted (state was never read on start).
 *  2. After "Don't ask again" the request returns instantly without a dialog, so the button did nothing.
 *     A blocked permission now opens the system settings instead.
 *  3. Background code asked for permission every 10 minutes. Background code now only *checks*.
 */
import { Camera } from "expo-camera";
import * as Location from "expo-location";
import { Pedometer } from "expo-sensors";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import { hasUsageAccess, openUsageAccessSettings, usageAvailable } from "../../modules/usage-stats";

export type PermKey = "camera" | "motion" | "location" | "usage";
/** blocked = denied with "don't ask again": only the settings screen can change it. */
export type PermState = "granted" | "undetermined" | "denied" | "blocked" | "unavailable";

interface Response {
  granted: boolean;
  canAskAgain: boolean;
  status: string;
}

function toState(r: Response): PermState {
  if (r.granted) return "granted";
  if (r.status === "undetermined") return "undetermined";
  return r.canAskAgain ? "denied" : "blocked";
}

const API: Record<PermKey, { get: () => Promise<Response>; request: () => Promise<Response>; available?: () => Promise<boolean> }> = {
  camera: { get: Camera.getCameraPermissionsAsync, request: Camera.requestCameraPermissionsAsync },
  motion: { get: Pedometer.getPermissionsAsync, request: Pedometer.requestPermissionsAsync, available: Pedometer.isAvailableAsync },
  location: { get: Location.getForegroundPermissionsAsync, request: Location.requestForegroundPermissionsAsync },
  // Usage access is a special permission: no dialog, only a settings switch. Re-checked when the app returns.
  usage: {
    get: async () => ({ granted: hasUsageAccess(), canAskAgain: true, status: hasUsageAccess() ? "granted" : "undetermined" }),
    request: async () => {
      openUsageAccessSettings();
      return { granted: hasUsageAccess(), canAskAgain: true, status: "undetermined" };
    },
    available: async () => usageAvailable,
  },
};

/** Reads the current state without ever showing a dialog. */
export async function checkPermission(key: PermKey): Promise<PermState> {
  try {
    const api = API[key];
    if (api.available && !(await api.available())) return "unavailable";
    return toState(await api.get());
  } catch {
    return "unavailable";
  }
}

/** Asks for access. If the user blocked it earlier, opens the app's settings page instead. */
export async function requestPermission(key: PermKey): Promise<PermState> {
  const current = await checkPermission(key);
  if (current === "granted" || current === "unavailable") return current;
  if (current === "blocked") {
    await Linking.openSettings();
    return current;
  }
  try {
    return toState(await API[key].request());
  } catch {
    return "unavailable";
  }
}

const KEYS: PermKey[] = ["camera", "motion", "location", "usage"];

/** Live permission states; refreshes when the user comes back from the settings screen. */
export function usePermissions() {
  const [states, setStates] = useState<Record<PermKey, PermState>>({
    camera: "undetermined", motion: "undetermined", location: "undetermined", usage: "undetermined",
  });

  const refresh = useCallback(async () => {
    const entries = await Promise.all(KEYS.map(async (k) => [k, await checkPermission(k)] as const));
    setStates(Object.fromEntries(entries) as Record<PermKey, PermState>);
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const request = useCallback(async (key: PermKey) => {
    const next = await requestPermission(key);
    setStates((s) => ({ ...s, [key]: next }));
    return next;
  }, []);

  return { states, request, refresh };
}

export const PERM_ACTION: Record<PermState, string> = {
  granted: "Allowed",
  undetermined: "Allow",
  denied: "Allow",
  blocked: "Open settings",
  unavailable: "Not on this phone",
};
