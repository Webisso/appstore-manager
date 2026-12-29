/** App Store Connect metadata character limits. */
export const METADATA_FIELD_LIMITS = {
  name: 30,
  subtitle: 30,
  description: 4000,
  keywords: 100,
  whatsNew: 4000,
} as const;

export type MetadataTranslatableField = keyof typeof METADATA_FIELD_LIMITS;

/** Drops trailing keywords until the comma-separated list fits the limit. */
export function fitKeywords(
  keywords: string,
  limit: number = METADATA_FIELD_LIMITS.keywords
): string {
  const terms = keywords
    .split(/[,،、，]/)
    .map((term) => term.trim())
    .filter(Boolean);

  while (terms.length > 1 && terms.join(",").length > limit) {
    terms.pop();
  }

  return terms.join(",");
}
