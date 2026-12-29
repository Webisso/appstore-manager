import { apiPath } from "@/lib/api-path";
import type { AppScreenshotSetDetail } from "@/lib/apple/types";

export const BACKUP_MANIFEST_FILE = "manifest.json";
const RESTORE_PROGRESS_FILE = "restore-progress.json";

export interface BackupScreenshot {
  /** Path inside the backup folder, e.g. `en-US/APP_IPHONE_65/01.png`. */
  file: string;
  fileName?: string;
  width?: number;
  height?: number;
  /** Where the image was downloaded from; informational only. */
  sourceUrl: string;
}

export interface BackupSet {
  displayType: string;
  displayLabel: string;
  screenshots: BackupScreenshot[];
}

export interface BackupLocale {
  locale: string;
  sets: BackupSet[];
}

export interface BackupManifest {
  version: 1;
  appId: string;
  exportedAt: string;
  locales: BackupLocale[];
}

interface RestoreProgress {
  /** Ties the progress to one export, so a re-export starts clean. */
  exportedAt: string;
  restoredLocales: string[];
}

type DirectoryPicker = (options?: {
  mode?: "read" | "readwrite";
}) => Promise<FileSystemDirectoryHandle>;

function getDirectoryPicker(): DirectoryPicker | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { showDirectoryPicker?: DirectoryPicker })
    .showDirectoryPicker;
}

/** Folder access needs the File System Access API (Chrome and Edge). */
export function supportsBackupFolders(): boolean {
  return Boolean(getDirectoryPicker());
}

/** Opens the folder picker. Returns `null` when the user cancels. */
export async function pickBackupFolder(): Promise<FileSystemDirectoryHandle | null> {
  const picker = getDirectoryPicker();
  if (!picker) {
    throw new Error("This browser cannot open folders. Use Chrome or Edge.");
  }

  try {
    return await picker.call(window, { mode: "readwrite" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return null;
    }
    throw error;
  }
}

async function resolveParent(
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean
): Promise<{ directory: FileSystemDirectoryHandle; name: string }> {
  const segments = path.split("/").filter(Boolean);
  const name = segments.pop();
  if (!name) throw new Error(`Invalid backup path "${path}".`);

  let directory = root;
  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment, { create });
  }
  return { directory, name };
}

async function readBackupFile(
  root: FileSystemDirectoryHandle,
  path: string
): Promise<File | null> {
  try {
    const { directory, name } = await resolveParent(root, path, false);
    return await (await directory.getFileHandle(name)).getFile();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") {
      return null;
    }
    throw error;
  }
}

async function writeBackupFile(
  root: FileSystemDirectoryHandle,
  path: string,
  data: Blob | string
): Promise<void> {
  const { directory, name } = await resolveParent(root, path, true);
  const handle = await directory.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(data);
  await writable.close();
}

/** Display types and file names come from Apple; keep them path-safe anyway. */
function safeSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "_") || "_";
}

async function downloadAsset(url: string): Promise<Blob> {
  const response = await fetch(apiPath("/api/apple/screenshot-asset"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(data?.error ?? `Image download failed (${response.status}).`);
  }
  return response.blob();
}

/**
 * Saves one locale's screenshots into the backup folder, in App Store order.
 * Files already on disk are kept, so an interrupted export can be re-run.
 */
export async function exportLocaleScreenshots(
  root: FileSystemDirectoryHandle,
  locale: string,
  sets: AppScreenshotSetDetail[]
): Promise<{ entry: BackupLocale; downloaded: number; reused: number }> {
  const entry: BackupLocale = { locale, sets: [] };
  let downloaded = 0;
  let reused = 0;

  for (const set of sets) {
    if (set.screenshots.length === 0) continue;

    const screenshots: BackupScreenshot[] = [];
    for (const [index, shot] of set.screenshots.entries()) {
      if (!shot.imageUrl) {
        throw new Error(
          `${set.displayLabel} #${index + 1} has no downloadable image yet.`
        );
      }

      const file = [
        safeSegment(locale),
        safeSegment(set.displayType),
        `${String(index + 1).padStart(2, "0")}.png`,
      ].join("/");

      const existing = await readBackupFile(root, file);
      if (existing && existing.size > 0) {
        reused++;
      } else {
        await writeBackupFile(root, file, await downloadAsset(shot.imageUrl));
        downloaded++;
      }

      screenshots.push({
        file,
        fileName: shot.fileName,
        width: shot.width,
        height: shot.height,
        sourceUrl: shot.imageUrl,
      });
    }

    entry.sets.push({
      displayType: set.displayType,
      displayLabel: set.displayLabel,
      screenshots,
    });
  }

  return { entry, downloaded, reused };
}

export async function writeBackupManifest(
  root: FileSystemDirectoryHandle,
  manifest: BackupManifest
): Promise<void> {
  await writeBackupFile(
    root,
    BACKUP_MANIFEST_FILE,
    JSON.stringify(manifest, null, 2)
  );
}

export async function readBackupManifest(
  root: FileSystemDirectoryHandle
): Promise<BackupManifest> {
  const file = await readBackupFile(root, BACKUP_MANIFEST_FILE);
  if (!file) {
    throw new Error(
      `No ${BACKUP_MANIFEST_FILE} in this folder. Pick the folder you exported to.`
    );
  }

  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(await file.text()) as BackupManifest;
  } catch {
    throw new Error(`${BACKUP_MANIFEST_FILE} is not valid JSON.`);
  }

  if (manifest.version !== 1 || !Array.isArray(manifest.locales)) {
    throw new Error(`${BACKUP_MANIFEST_FILE} is not a screenshot backup.`);
  }
  return manifest;
}

export function countBackupScreenshots(locales: BackupLocale[]): number {
  return locales.reduce(
    (total, locale) =>
      total +
      locale.sets.reduce((count, set) => count + set.screenshots.length, 0),
    0
  );
}

export interface LoadedBackupScreenshot extends BackupScreenshot {
  displayType: string;
  imageBase64: string;
  mimeType: string;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Reads every image of one locale up front, so a missing file is caught
 * before anything on App Store Connect is touched.
 */
export async function loadLocaleBackup(
  root: FileSystemDirectoryHandle,
  entry: BackupLocale
): Promise<LoadedBackupScreenshot[]> {
  const loaded: LoadedBackupScreenshot[] = [];

  for (const set of entry.sets) {
    for (const shot of set.screenshots) {
      const file = await readBackupFile(root, shot.file);
      if (!file || file.size === 0) {
        throw new Error(`Backup file is missing: ${shot.file}`);
      }
      loaded.push({
        ...shot,
        displayType: set.displayType,
        imageBase64: await fileToBase64(file),
        mimeType: file.type || "image/png",
      });
    }
  }

  return loaded;
}

export async function readRestoredLocales(
  root: FileSystemDirectoryHandle,
  manifest: BackupManifest
): Promise<string[]> {
  const file = await readBackupFile(root, RESTORE_PROGRESS_FILE);
  if (!file) return [];

  try {
    const progress = JSON.parse(await file.text()) as RestoreProgress;
    return progress.exportedAt === manifest.exportedAt
      ? progress.restoredLocales ?? []
      : [];
  } catch {
    return [];
  }
}

export async function writeRestoredLocales(
  root: FileSystemDirectoryHandle,
  manifest: BackupManifest,
  restoredLocales: string[]
): Promise<void> {
  const progress: RestoreProgress = {
    exportedAt: manifest.exportedAt,
    restoredLocales,
  };
  await writeBackupFile(
    root,
    RESTORE_PROGRESS_FILE,
    JSON.stringify(progress, null, 2)
  );
}
