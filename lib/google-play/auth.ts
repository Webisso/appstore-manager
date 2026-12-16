import { createHash } from "node:crypto";
import { SignJWT, importPKCS8 } from "jose";
import type { GooglePlayServiceAccount } from "./types";

const TOKEN_URI = "https://oauth2.googleapis.com/token";

function normalizePrivateKey(privateKey: string): string {
  const trimmed = privateKey.trim();
  if (trimmed.includes("BEGIN PRIVATE KEY")) {
    return trimmed;
  }
  const body = trimmed.replace(/\s/g, "");
  const lines = body.match(/.{1,64}/g) ?? [body];
  return ["-----BEGIN PRIVATE KEY-----", ...lines, "-----END PRIVATE KEY-----"].join(
    "\n"
  );
}

export function parseServiceAccountJson(json: string): GooglePlayServiceAccount {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json.trim());
  } catch {
    throw new Error("Service account JSON is invalid.");
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("client_email" in parsed) ||
    !("private_key" in parsed)
  ) {
    throw new Error("Service account JSON must include client_email and private_key.");
  }

  const account = parsed as GooglePlayServiceAccount;
  if (!account.client_email?.trim() || !account.private_key?.trim()) {
    throw new Error("Service account JSON must include client_email and private_key.");
  }

  return account;
}

/** Tokens live for an hour; a store transfer makes hundreds of calls in a row. */
const TOKEN_REUSE_MS = 45 * 60 * 1000;
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

export async function getGoogleAccessToken(
  serviceAccount: GooglePlayServiceAccount,
  scopes: string[]
): Promise<string> {
  // Keyed by the private key itself, so only its holder can reuse a token.
  const cacheKey = createHash("sha256")
    .update(
      JSON.stringify([
        serviceAccount.client_email,
        serviceAccount.private_key,
        scopes,
      ])
    )
    .digest("hex");
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  const normalizedKey = normalizePrivateKey(serviceAccount.private_key);
  const cryptoKey = await importPKCS8(normalizedKey, "RS256");
  const now = Math.floor(Date.now() / 1000);

  const assertion = await new SignJWT({ scope: scopes.join(" ") })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(serviceAccount.client_email)
    .setSubject(serviceAccount.client_email)
    .setAudience(TOKEN_URI)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(cryptoKey);

  const response = await fetch(TOKEN_URI, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    cache: "no-store",
  });

  const data = (await response.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !data.access_token) {
    throw new Error(
      data.error_description ?? data.error ?? "Failed to obtain Google access token."
    );
  }

  tokenCache.set(cacheKey, {
    token: data.access_token,
    expiresAt: Date.now() + TOKEN_REUSE_MS,
  });
  return data.access_token;
}

export const PLAY_REPORTING_SCOPE =
  "https://www.googleapis.com/auth/playdeveloperreporting";

export const PLAY_PUBLISHER_SCOPE =
  "https://www.googleapis.com/auth/androidpublisher";
