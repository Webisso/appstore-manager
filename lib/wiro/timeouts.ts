/** Delay between Task/Detail polls while a Wiro task is running. */
export const WIRO_TASK_POLL_INTERVAL_MS = 2_000;

/** Max wait for a single Wiro image task to finish (server → Wiro). */
export const WIRO_TASK_TIMEOUT_MS = 180_000;

/** Max wait for client → /api/wiro/generate-screenshot round trip. */
export const WIRO_GENERATE_SCREENSHOT_API_TIMEOUT_MS = 200_000;
