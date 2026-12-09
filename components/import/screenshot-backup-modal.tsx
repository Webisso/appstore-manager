"use client";

import { useState } from "react";
import {
  IconArchive,
  IconFolderDown,
  IconFolderUp,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  ImportProgressPanel,
  type ImportProgressItem,
} from "@/components/import/import-progress-panel";
import {
  deleteScreenshotsFromApi,
  fetchLocalizationScreenshotsFromApi,
  getStoredCredentials,
  uploadScreenshotFromApi,
} from "@/lib/credentials";
import { localeEquals } from "@/lib/localization-match";
import {
  countBackupScreenshots,
  exportLocaleScreenshots,
  loadLocaleBackup,
  pickBackupFolder,
  readBackupManifest,
  readRestoredLocales,
  supportsBackupFolders,
  writeBackupManifest,
  writeRestoredLocales,
  type BackupLocale,
  type BackupManifest,
} from "@/lib/screenshots/backup";
import type { LocalizationDetail } from "@/lib/apple/types";

type LocaleTarget = Pick<LocalizationDetail, "locale" | "versionLocalizationId">;

interface ScreenshotBackupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: string;
  localizations: LocaleTarget[];
  onRestored?: () => void;
}

type Phase = "choose" | "confirm-restore" | "running" | "done";

interface RestorePlan {
  folder: FileSystemDirectoryHandle;
  manifest: BackupManifest;
  /** Backup locales that exist in this app, paired with their localization. */
  matched: Array<{ entry: BackupLocale; versionLocalizationId: string }>;
  /** Backup locales the app no longer has; they cannot be restored. */
  unmatched: string[];
  alreadyRestored: string[];
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function ScreenshotBackupModal({
  open,
  onOpenChange,
  appId,
  localizations,
  onRestored,
}: ScreenshotBackupModalProps) {
  const [phase, setPhase] = useState<Phase>("choose");
  const [mode, setMode] = useState<"export" | "restore">("export");
  const [items, setItems] = useState<ImportProgressItem[]>([]);
  const [batchStartedAt, setBatchStartedAt] = useState<number | undefined>();
  const [batchElapsedMs, setBatchElapsedMs] = useState<number | undefined>();
  const [restorePlan, setRestorePlan] = useState<RestorePlan | null>(null);
  const [skipRestored, setSkipRestored] = useState(true);
  const [summary, setSummary] = useState("");

  const supported = open && supportsBackupFolders();
  const targets = localizations.filter((loc) => loc.versionLocalizationId);

  function updateItem(id: string, patch: Partial<ImportProgressItem>) {
    setItems((prev) =>
      prev.map((item) => (item.locale === id ? { ...item, ...patch } : item))
    );
  }

  function resetModal() {
    setPhase("choose");
    setItems([]);
    setBatchStartedAt(undefined);
    setBatchElapsedMs(undefined);
    setRestorePlan(null);
    setSkipRestored(true);
    setSummary("");
  }

  function handleOpenChange(next: boolean) {
    if (!next && phase === "running") return;
    onOpenChange(next);
    if (!next) resetModal();
  }

  async function handleExport() {
    const credentials = getStoredCredentials();
    if (!credentials) {
      toast.error("Apple credentials not found.");
      return;
    }

    let folder: FileSystemDirectoryHandle | null;
    try {
      folder = await pickBackupFolder();
    } catch (error) {
      toast.error(errorMessage(error, "Could not open the folder."));
      return;
    }
    if (!folder) return;

    setMode("export");
    setItems(
      targets.map((loc) => ({
        locale: loc.locale,
        status: "pending" as const,
        detail: "Waiting",
      }))
    );
    const startedAt = Date.now();
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("running");

    const exported: BackupLocale[] = [];
    let failCount = 0;

    for (const loc of targets) {
      const taskStartedAt = Date.now();
      updateItem(loc.locale, {
        status: "saving",
        startedAt: taskStartedAt,
        detail: "Downloading…",
      });

      try {
        const current = await fetchLocalizationScreenshotsFromApi(
          credentials,
          appId,
          loc.versionLocalizationId!
        );
        const result = await exportLocaleScreenshots(
          folder,
          loc.locale,
          current.screenshots.sets
        );
        exported.push(result.entry);

        const total = result.downloaded + result.reused;
        updateItem(loc.locale, {
          status: "done",
          elapsedMs: Date.now() - taskStartedAt,
          detail:
            total === 0
              ? "No screenshots"
              : result.reused > 0
                ? `${total} image(s) · ${result.reused} already in folder`
                : `${total} image(s)`,
        });
      } catch (error) {
        failCount++;
        updateItem(loc.locale, {
          status: "error",
          elapsedMs: Date.now() - taskStartedAt,
          error: errorMessage(error, "Export failed"),
        });
      }
    }

    const imageCount = countBackupScreenshots(exported);
    try {
      await writeBackupManifest(folder, {
        version: 1,
        appId,
        exportedAt: new Date().toISOString(),
        locales: exported,
      });
    } catch (error) {
      toast.error(errorMessage(error, "Could not write manifest.json."));
      failCount++;
    }

    setBatchElapsedMs(Date.now() - startedAt);
    setPhase("done");

    if (failCount === 0) {
      setSummary(
        `${imageCount} screenshot(s) from ${exported.length} locale(s) saved to "${folder.name}".`
      );
      toast.success("Screenshot backup complete.");
    } else {
      setSummary(
        `Backup is incomplete: ${failCount} locale(s) failed. Export again to the same folder — images already saved are not downloaded twice.`
      );
      toast.warning("Backup finished with errors.");
    }
  }

  async function handlePickRestoreFolder() {
    let folder: FileSystemDirectoryHandle | null;
    try {
      folder = await pickBackupFolder();
    } catch (error) {
      toast.error(errorMessage(error, "Could not open the folder."));
      return;
    }
    if (!folder) return;

    try {
      const manifest = await readBackupManifest(folder);
      if (manifest.appId !== appId) {
        toast.error("This backup belongs to a different app.");
        return;
      }

      const matched: RestorePlan["matched"] = [];
      const unmatched: string[] = [];
      for (const entry of manifest.locales) {
        if (entry.sets.length === 0) continue;
        const target = targets.find((loc) =>
          localeEquals(loc.locale, entry.locale)
        );
        if (target) {
          matched.push({
            entry,
            versionLocalizationId: target.versionLocalizationId!,
          });
        } else {
          unmatched.push(entry.locale);
        }
      }

      if (matched.length === 0) {
        toast.error("This backup has no screenshots for this app's locales.");
        return;
      }

      const restored = await readRestoredLocales(folder, manifest);
      setRestorePlan({
        folder,
        manifest,
        matched,
        unmatched,
        alreadyRestored: matched
          .map((item) => item.entry.locale)
          .filter((locale) => restored.includes(locale)),
      });
      setSkipRestored(true);
      setPhase("confirm-restore");
    } catch (error) {
      toast.error(errorMessage(error, "Could not read the backup."));
    }
  }

  async function handleRestore() {
    if (!restorePlan) return;

    const credentials = getStoredCredentials();
    if (!credentials) {
      toast.error("Apple credentials not found.");
      return;
    }

    const { folder, manifest } = restorePlan;
    const queue = restorePlan.matched.filter(
      (item) =>
        !skipRestored || !restorePlan.alreadyRestored.includes(item.entry.locale)
    );
    if (queue.length === 0) {
      toast.error("Every locale in this backup is already restored.");
      return;
    }

    setMode("restore");
    setItems(
      queue.map(({ entry }) => ({
        locale: entry.locale,
        status: "pending" as const,
        detail: `${countBackupScreenshots([entry])} image(s)`,
      }))
    );
    const startedAt = Date.now();
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("running");

    const restoredLocales = skipRestored ? [...restorePlan.alreadyRestored] : [];
    let restoredCount = 0;
    let failure: string | null = null;

    for (const { entry, versionLocalizationId } of queue) {
      if (failure) {
        updateItem(entry.locale, {
          status: "skipped",
          detail: "Not started — an earlier locale failed",
        });
        continue;
      }

      const taskStartedAt = Date.now();
      updateItem(entry.locale, {
        status: "saving",
        startedAt: taskStartedAt,
        detail: "Reading backup files…",
      });

      try {
        // Read everything first: nothing is deleted if a file is missing.
        const images = await loadLocaleBackup(folder, entry);
        const displayTypes = new Set(entry.sets.map((set) => set.displayType));

        updateItem(entry.locale, { detail: "Removing current screenshots…" });
        const current = await fetchLocalizationScreenshotsFromApi(
          credentials,
          appId,
          versionLocalizationId
        );
        const currentIds = current.screenshots.sets
          .filter((set) => displayTypes.has(set.displayType))
          .flatMap((set) => set.screenshots.map((shot) => shot.id));
        if (currentIds.length > 0) {
          await deleteScreenshotsFromApi(credentials, appId, currentIds);
        }

        for (const [index, image] of images.entries()) {
          updateItem(entry.locale, {
            detail: `Uploading ${index + 1} of ${images.length}…`,
          });
          await uploadScreenshotFromApi(credentials, appId, {
            versionLocalizationId,
            displayType: image.displayType,
            fileName: image.fileName ?? image.file.split("/").pop()!,
            imageBase64: image.imageBase64,
            mimeType: image.mimeType,
            preserveOriginal: true,
          });
        }

        restoredCount += images.length;
        restoredLocales.push(entry.locale);
        await writeRestoredLocales(folder, manifest, restoredLocales);

        updateItem(entry.locale, {
          status: "done",
          elapsedMs: Date.now() - taskStartedAt,
          detail: `${images.length} image(s) restored`,
        });
      } catch (error) {
        // Stop here: a systematic failure must not clear every other locale.
        failure = errorMessage(error, "Restore failed");
        updateItem(entry.locale, {
          status: "error",
          elapsedMs: Date.now() - taskStartedAt,
          error: failure,
        });
      }
    }

    setBatchElapsedMs(Date.now() - startedAt);
    setPhase("done");
    onRestored?.();

    if (!failure) {
      setSummary(
        `${restoredCount} screenshot(s) restored to ${queue.length} locale(s).`
      );
      toast.success("Screenshots restored.");
    } else {
      setSummary(
        `Stopped at the first failure: ${failure} Fix the cause and restore again from the same folder — finished locales are skipped.`
      );
      toast.error("Restore stopped.");
    }
  }

  const restoreQueueSize = restorePlan
    ? restorePlan.matched.length -
      (skipRestored ? restorePlan.alreadyRestored.length : 0)
    : 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={phase !== "running"}
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-muted">
              <IconArchive className="size-4 text-muted-foreground" />
            </div>
            <div>
              <DialogTitle>Screenshot Backup</DialogTitle>
              <DialogDescription>
                Save every locale&apos;s screenshots to a folder on this
                computer, or restore them from one.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {phase === "choose" && (
          <div className="space-y-4 py-1">
            {!supported && (
              <p className="rounded-lg border border-orange-500/30 bg-orange-500/5 px-3 py-2 text-xs text-orange-700 dark:text-orange-300">
                This browser cannot read or write folders. Open the app in
                Chrome or Edge to use screenshot backups.
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-lg border border-border/60 bg-muted/10 p-4">
                <div className="space-y-1">
                  <p className="text-sm font-medium">Export</p>
                  <p className="text-xs text-muted-foreground">
                    Downloads the current screenshots of all {targets.length}{" "}
                    locale(s) at full resolution, in App Store order, plus a
                    manifest.json. Nothing on App Store Connect changes.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-auto"
                  disabled={!supported || targets.length === 0}
                  onClick={() => void handleExport()}
                >
                  <IconFolderDown className="size-4" />
                  Export to folder…
                </Button>
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-border/60 bg-muted/10 p-4">
                <div className="space-y-1">
                  <p className="text-sm font-medium">Restore</p>
                  <p className="text-xs text-muted-foreground">
                    Reads a folder you exported earlier and puts its
                    screenshots back on App Store Connect. You confirm before
                    anything is changed.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-auto"
                  disabled={!supported || targets.length === 0}
                  onClick={() => void handlePickRestoreFolder()}
                >
                  <IconFolderUp className="size-4" />
                  Choose backup folder…
                </Button>
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground">
              Use an empty folder for each export. Take the backup before you
              change screenshots — a later export contains whatever is on App
              Store Connect at that moment.
            </p>
          </div>
        )}

        {phase === "confirm-restore" && restorePlan && (
          <div className="space-y-4 py-1">
            <div className="rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5 text-sm text-muted-foreground">
              Backup{" "}
              <strong className="text-foreground">
                {restorePlan.folder.name}
              </strong>{" "}
              from{" "}
              <strong className="text-foreground">
                {new Date(restorePlan.manifest.exportedAt).toLocaleString()}
              </strong>
              :{" "}
              <strong className="text-foreground">
                {countBackupScreenshots(
                  restorePlan.matched.map((item) => item.entry)
                )}
              </strong>{" "}
              screenshot(s) in{" "}
              <strong className="text-foreground">
                {restorePlan.matched.length}
              </strong>{" "}
              locale(s).
            </div>

            <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              For each locale, the screenshots currently on App Store Connect
              for the backed-up device sizes are deleted and replaced with the
              ones in this folder. This cannot be undone — export the current
              screenshots first if you may want them back.
            </p>

            {restorePlan.unmatched.length > 0 && (
              <p className="rounded-lg border border-orange-500/30 bg-orange-500/5 px-3 py-2 text-xs text-orange-700 dark:text-orange-300">
                Not in this app anymore, so skipped:{" "}
                {restorePlan.unmatched.join(", ")}
              </p>
            )}

            {restorePlan.alreadyRestored.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5">
                <div className="space-y-0.5">
                  <Label htmlFor="skip-restored" className="text-sm font-medium">
                    Continue where the last restore stopped
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    {restorePlan.alreadyRestored.length} locale(s) were already
                    restored from this backup. When off, they are restored
                    again.
                  </p>
                </div>
                <Switch
                  id="skip-restored"
                  checked={skipRestored}
                  onCheckedChange={setSkipRestored}
                />
              </div>
            )}
          </div>
        )}

        {(phase === "running" || phase === "done") && (
          <div className="space-y-3">
            <ImportProgressPanel
              phase={phase === "running" ? "importing" : "done"}
              items={items}
              importingLabel={
                mode === "export"
                  ? "Downloading screenshots…"
                  : "Restoring to App Store Connect…"
              }
              doneLabel={mode === "export" ? "Export finished" : "Restore finished"}
              savedLabel={mode === "export" ? "exported" : "restored"}
              savingStatusLabel={mode === "export" ? "Downloading…" : "Restoring…"}
              batchStartedAt={batchStartedAt}
              batchElapsedMs={batchElapsedMs}
            />
            {phase === "done" && summary && (
              <p className="rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5 text-sm text-muted-foreground">
                {summary}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {phase === "choose" && (
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              Close
            </Button>
          )}

          {phase === "confirm-restore" && (
            <>
              <Button variant="outline" onClick={resetModal}>
                Back
              </Button>
              <Button
                variant="destructive"
                onClick={() => void handleRestore()}
                disabled={restoreQueueSize === 0}
              >
                Replace screenshots in {restoreQueueSize} locale(s)
              </Button>
            </>
          )}

          {phase === "done" && (
            <Button onClick={() => handleOpenChange(false)}>Done</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
