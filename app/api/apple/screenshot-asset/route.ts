import { NextResponse } from "next/server";
import { fetchWithTimeout } from "@/lib/async-timeout";

/** Apple serves App Store Connect image assets from this CDN only. */
const ALLOWED_HOST_SUFFIX = ".mzstatic.com";
const DOWNLOAD_TIMEOUT_MS = 60_000;

/**
 * Downloads one screenshot asset for the backup export. The browser cannot
 * read these bytes itself (no CORS), so the server fetches them; the host is
 * pinned to Apple's CDN so this cannot be used to fetch arbitrary URLs.
 */
export async function POST(request: Request) {
  try {
    const { url } = (await request.json()) as { url?: string };

    let parsed: URL;
    try {
      parsed = new URL(url ?? "");
    } catch {
      return NextResponse.json({ error: "Invalid image URL." }, { status: 400 });
    }

    if (
      parsed.protocol !== "https:" ||
      !parsed.hostname.endsWith(ALLOWED_HOST_SUFFIX)
    ) {
      return NextResponse.json(
        { error: "Only App Store Connect image assets can be downloaded." },
        { status: 400 }
      );
    }

    const response = await fetchWithTimeout(
      parsed.toString(),
      { cache: "no-store", redirect: "error" },
      DOWNLOAD_TIMEOUT_MS
    );
    if (!response.ok) {
      return NextResponse.json(
        { error: `Apple returned ${response.status} for this image.` },
        { status: 502 }
      );
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/")) {
      return NextResponse.json(
        { error: "Apple did not return an image." },
        { status: 502 }
      );
    }

    return new NextResponse(await response.arrayBuffer(), {
      headers: { "Content-Type": contentType, "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to download image.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
