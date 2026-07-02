const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Prefixes API paths with the GitHub Pages basePath when configured. */
export function apiPath(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${basePath}${normalized}`;
}
