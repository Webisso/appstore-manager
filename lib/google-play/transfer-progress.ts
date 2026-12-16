import type { PhoneFit, TransferItem } from "./transfer";

const STORAGE_KEY = "play_transfer_progress";

/** Package name → language → fingerprint of what was saved on Google Play. */
type Progress = Record<string, Record<string, string>>;

function readProgress(): Progress {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Progress;
  } catch {
    return {};
  }
}

/** Changes whenever the texts, images or fit change, so edits are re-sent. */
function fingerprint(item: TransferItem, phoneFit: PhoneFit): string {
  const content = JSON.stringify([
    item.listing?.title,
    item.listing?.shortDescription,
    item.listing?.fullDescription,
    item.phoneUrls,
    item.tabletUrls,
    item.iconUrl,
    phoneFit,
  ]);
  let hash = 5381;
  for (let i = 0; i < content.length; i++) {
    hash = ((hash * 33) ^ content.charCodeAt(i)) >>> 0;
  }
  return `${content.length}-${hash.toString(36)}`;
}

export function getTransferredLanguages(
  packageName: string,
  items: TransferItem[],
  phoneFit: PhoneFit
): Set<string> {
  const saved = readProgress()[packageName] ?? {};
  return new Set(
    items
      .filter(
        (item) =>
          !item.blocked && saved[item.language] === fingerprint(item, phoneFit)
      )
      .map((item) => item.language)
  );
}

export function markTransferred(
  packageName: string,
  item: TransferItem,
  phoneFit: PhoneFit
): void {
  const progress = readProgress();
  progress[packageName] = {
    ...progress[packageName],
    [item.language]: fingerprint(item, phoneFit),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Only the resume shortcut is lost; the language itself is saved.
  }
}
