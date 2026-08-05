import type { GooglePlayCredentials } from "./types";
import { apiPath } from "@/lib/api-path";

const STORAGE_KEY = "play_credentials";

export function getGooglePlaySettings(): GooglePlayCredentials | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GooglePlayCredentials;
    if (!parsed.serviceAccountJson?.trim()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveGooglePlaySettings(settings: GooglePlayCredentials): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function clearGooglePlaySettings(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function hasGooglePlaySettings(): boolean {
  const settings = getGooglePlaySettings();
  return Boolean(settings?.serviceAccountJson && settings?.verified);
}

export async function verifyGooglePlayConnection(
  serviceAccountJson: string
): Promise<{ verified: true; appCount: number }> {
  const response = await fetch(apiPath("/api/google-play/test"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ serviceAccountJson }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error ?? "Verification failed.");
  }

  return data as { verified: true; appCount: number };
}
