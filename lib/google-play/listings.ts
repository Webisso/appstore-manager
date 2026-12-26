import { publisherFetch } from "./publisher";
import type {
  GooglePlayCredentials,
  PlayStoreDetail,
  PlayStoreListing,
  PlayStoreListingSavePayload,
} from "./types";

interface AppEdit {
  id?: string;
}

interface AppDetails {
  defaultLanguage?: string;
  contactEmail?: string;
  contactWebsite?: string;
  contactPhone?: string;
}

interface ListingResponse {
  language?: string;
  title?: string;
  shortDescription?: string;
  fullDescription?: string;
  video?: string;
}

interface ListingsListResponse {
  listings?: ListingResponse[];
}

export function mapListing(raw: ListingResponse): PlayStoreListing | null {
  if (!raw.language) return null;
  return {
    language: raw.language,
    title: raw.title ?? "",
    shortDescription: raw.shortDescription ?? "",
    fullDescription: raw.fullDescription ?? "",
    video: raw.video ?? undefined,
  };
}

export async function insertEdit(
  credentials: GooglePlayCredentials,
  packageName: string
): Promise<string> {
  const edit = await publisherFetch<AppEdit>(
    credentials,
    `/applications/${packageName}/edits`,
    { method: "POST", body: {} }
  );

  if (!edit.id) {
    throw new Error("Failed to create a Google Play edit.");
  }

  return edit.id;
}

export async function deleteEdit(
  credentials: GooglePlayCredentials,
  packageName: string,
  editId: string
): Promise<void> {
  await publisherFetch(
    credentials,
    `/applications/${packageName}/edits/${editId}`,
    { method: "DELETE" }
  );
}

export async function commitEdit(
  credentials: GooglePlayCredentials,
  packageName: string,
  editId: string,
  searchParams?: Record<string, string>
): Promise<void> {
  await publisherFetch(
    credentials,
    `/applications/${packageName}/edits/${editId}:commit`,
    { method: "POST", body: {}, searchParams }
  );
}

export async function withReadEdit<T>(
  credentials: GooglePlayCredentials,
  packageName: string,
  fn: (editId: string) => Promise<T>
): Promise<T> {
  const editId = await insertEdit(credentials, packageName);
  try {
    return await fn(editId);
  } finally {
    await deleteEdit(credentials, packageName, editId).catch(() => undefined);
  }
}

async function withWriteEdit<T>(
  credentials: GooglePlayCredentials,
  packageName: string,
  fn: (editId: string) => Promise<T>
): Promise<T> {
  const editId = await insertEdit(credentials, packageName);
  try {
    const result = await fn(editId);
    await commitEdit(credentials, packageName, editId);
    return result;
  } catch (error) {
    await deleteEdit(credentials, packageName, editId).catch(() => undefined);
    throw error;
  }
}

function sortListings(
  listings: PlayStoreListing[],
  defaultLanguage: string
): PlayStoreListing[] {
  return [...listings].sort((a, b) => {
    const aDefault = a.language.toLowerCase() === defaultLanguage.toLowerCase();
    const bDefault = b.language.toLowerCase() === defaultLanguage.toLowerCase();
    if (aDefault && !bDefault) return -1;
    if (!aDefault && bDefault) return 1;
    return a.language.localeCompare(b.language);
  });
}

export async function fetchPlayStoreDetail(
  credentials: GooglePlayCredentials,
  packageName: string
): Promise<PlayStoreDetail> {
  return withReadEdit(credentials, packageName, async (editId) => {
    const [details, listingsResponse] = await Promise.all([
      publisherFetch<AppDetails>(
        credentials,
        `/applications/${packageName}/edits/${editId}/details`
      ),
      publisherFetch<ListingsListResponse>(
        credentials,
        `/applications/${packageName}/edits/${editId}/listings`
      ),
    ]);

    const defaultLanguage = details.defaultLanguage ?? "en-US";
    const listings =
      listingsResponse.listings
        ?.map(mapListing)
        .filter((item): item is PlayStoreListing => item !== null) ?? [];

    return {
      packageName,
      defaultLanguage,
      contactEmail: details.contactEmail ?? undefined,
      contactWebsite: details.contactWebsite ?? undefined,
      contactPhone: details.contactPhone ?? undefined,
      listings: sortListings(listings, defaultLanguage),
    };
  });
}

export async function savePlayStoreListing(
  credentials: GooglePlayCredentials,
  packageName: string,
  payload: PlayStoreListingSavePayload
): Promise<PlayStoreListing> {
  return withWriteEdit(credentials, packageName, async (editId) => {
    const updated = await publisherFetch<ListingResponse>(
      credentials,
      `/applications/${packageName}/edits/${editId}/listings/${encodeURIComponent(payload.language)}`,
      {
        method: "PUT",
        body: {
          language: payload.language,
          title: payload.title,
          shortDescription: payload.shortDescription,
          fullDescription: payload.fullDescription,
          video: payload.video ?? undefined,
        },
      }
    );

    const mapped = mapListing(updated);
    if (!mapped) {
      throw new Error("Listing was saved but the response was invalid.");
    }

    return mapped;
  });
}
