"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconCopy,
  IconDeviceGamepad2,
  IconDownload,
  IconEye,
  IconFileImport,
  IconPhoto,
  IconUpload,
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
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ImportProgressPanel } from "@/components/import/import-progress-panel";
import type { ImportProgressItem } from "@/components/import/import-progress-panel";
import {
  buildImportPreview,
  findAchievementIcon,
  GAME_CENTER_IMPORT_SAMPLE,
  parseGameCenterImportText,
} from "@/lib/apple/game-center-import";
import { achievementsToImportFile } from "@/lib/apple/game-center";
import {
  fetchGameCenterAchievementsFromApi,
  getStoredCredentials,
  importGameCenterAchievementsFromApi,
  uploadAchievementImagesFromApi,
} from "@/lib/credentials";
import { fileToBase64 } from "@/lib/screenshots/backup";
import type {
  AppleCredentials,
  GameCenterAchievementImportFile,
  GameCenterAchievementImportItem,
  GameCenterAchievementSummary,
  GameCenterImportPreviewItem,
} from "@/lib/apple/types";
import { cn } from "@/lib/utils";

type ModalPhase = "loading" | "view" | "importing" | "done";

interface GameCenterAchievementsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: string;
  appName: string;
  gameCenterEnabled?: boolean;
}

/** Uploads an icon to every language that lacks one, over as many requests as it takes. */
async function uploadIcon(
  credentials: AppleCredentials,
  appId: string,
  achievementId: string,
  icon: File
): Promise<number> {
  const imageBase64 = await fileToBase64(icon);
  let uploaded = 0;
  for (;;) {
    const result = await uploadAchievementImagesFromApi(credentials, appId, {
      achievementId,
      fileName: icon.name,
      imageBase64,
    });
    uploaded += result.uploaded.length;
    if (result.errors.length > 0) {
      throw new Error(`Image: ${result.errors.join(" · ")}`);
    }
    if (result.remaining === 0) return uploaded;
    if (result.uploaded.length === 0) {
      throw new Error("Image: upload made no progress.");
    }
  }
}

function PreviewTable({
  items,
  icons,
}: {
  items: GameCenterImportPreviewItem[];
  icons: File[];
}) {
  const createCount = items.filter((i) => i.status === "create").length;
  const completeCount = items.filter((i) => i.status === "complete").length;
  const skipCount = items.filter((i) => i.status === "skip").length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs">
        <Badge variant="secondary">{createCount} to create</Badge>
        {completeCount > 0 && (
          <Badge variant="secondary">{completeCount} to complete</Badge>
        )}
        {skipCount > 0 && (
          <Badge variant="outline">{skipCount} skipped (exists)</Badge>
        )}
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border border-border/60">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-muted/80 backdrop-blur-sm">
            <tr className="border-b border-border/60">
              <th className="px-3 py-2 font-medium">Achievement</th>
              <th className="px-3 py-2 font-medium">Points</th>
              <th className="px-3 py-2 font-medium">Locales</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.vendorIdentifier}
                className="border-b border-border/40 last:border-0"
              >
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1 font-medium">
                    {item.referenceName}
                    {findAchievementIcon(item.vendorIdentifier, icons) && (
                      <IconPhoto
                        className="size-3.5 text-green-600"
                        aria-label="Icon selected"
                      />
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                    {item.vendorIdentifier}
                  </div>
                </td>
                <td className="px-3 py-2 tabular-nums">{item.points}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {item.localizations.map((loc) => (
                      <Badge
                        key={loc.locale}
                        variant="outline"
                        className="text-[10px] font-normal"
                      >
                        {loc.locale}
                      </Badge>
                    ))}
                  </div>
                </td>
                <td className="px-3 py-2">
                  <Badge
                    variant={item.status === "skip" ? "secondary" : "default"}
                    className={cn(
                      "text-[10px] font-normal",
                      item.status === "create" &&
                        "bg-green-600 hover:bg-green-600 dark:bg-green-700"
                    )}
                  >
                    {item.status === "create"
                      ? "Create"
                      : item.status === "complete"
                        ? "Complete"
                        : "Skip"}
                  </Badge>
                  {item.reason && (
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {item.reason}
                    </p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AchievementsList({
  achievements,
}: {
  achievements: GameCenterAchievementSummary[];
}) {
  if (achievements.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/60 px-4 py-8 text-center text-sm text-muted-foreground">
        No achievements configured yet.
      </div>
    );
  }

  return (
    <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-border/60 p-2">
      {achievements.map((achievement) => (
        <div
          key={achievement.id}
          className="rounded-md border border-border/50 bg-muted/20 px-3 py-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-medium">{achievement.referenceName}</p>
              <p className="font-mono text-[10px] text-muted-foreground">
                {achievement.vendorIdentifier}
              </p>
            </div>
            <Badge variant="outline" className="shrink-0 tabular-nums">
              {achievement.points} pts
            </Badge>
          </div>
          {achievement.localizations.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {achievement.localizations.map((loc) => (
                <Badge
                  key={loc.id ?? loc.locale}
                  variant="secondary"
                  className="text-[10px] font-normal"
                >
                  {loc.locale}: {loc.name}
                </Badge>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function GameCenterAchievementsModal({
  open,
  onOpenChange,
  appId,
  appName,
  gameCenterEnabled,
}: GameCenterAchievementsModalProps) {
  const [phase, setPhase] = useState<ModalPhase>("loading");
  const [achievements, setAchievements] = useState<GameCenterAchievementSummary[]>(
    []
  );
  const [hasGameCenter, setHasGameCenter] = useState(gameCenterEnabled ?? false);
  const [importJson, setImportJson] = useState("");
  const [previewFile, setPreviewFile] =
    useState<GameCenterAchievementImportFile | null>(null);
  const [icons, setIcons] = useState<File[]>([]);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const previewItems = useMemo(
    () => previewFile && buildImportPreview(previewFile, achievements, icons),
    [previewFile, achievements, icons]
  );
  const missingIconCount = previewFile
    ? previewFile.achievements.filter(
        (item) => !findAchievementIcon(item.vendorIdentifier, icons)
      ).length
    : 0;
  const [importProgress, setImportProgress] = useState<ImportProgressItem[]>([]);
  const [importStartedAt, setImportStartedAt] = useState<number>();
  const [importElapsedMs, setImportElapsedMs] = useState<number>();
  const [failedItems, setFailedItems] = useState<
    GameCenterAchievementImportItem[]
  >([]);

  const sampleJson = useMemo(
    () => JSON.stringify(GAME_CENTER_IMPORT_SAMPLE, null, 2),
    []
  );

  const resetModal = useCallback(() => {
    setPhase("loading");
    setAchievements([]);
    setImportJson("");
    setPreviewFile(null);
    setIcons([]);
    setImportProgress([]);
    setImportStartedAt(undefined);
    setImportElapsedMs(undefined);
    setFailedItems([]);
  }, []);

  const loadAchievements = useCallback(async () => {
    const credentials = getStoredCredentials();
    if (!credentials) {
      toast.error("Credentials not found. Please reconnect.");
      return;
    }

    setPhase("loading");
    try {
      const payload = await fetchGameCenterAchievementsFromApi(
        credentials,
        appId
      );
      setHasGameCenter(payload.gameCenterDetail !== null);
      setAchievements(payload.achievements);
      setPhase("view");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to load Game Center achievements.";
      toast.error(message);
      setPhase("view");
    }
  }, [appId]);

  useEffect(() => {
    if (open) {
      void loadAchievements();
    } else {
      resetModal();
    }
  }, [open, loadAchievements, resetModal]);

  function handleOpenChange(next: boolean) {
    if (!next && phase === "importing") return;
    onOpenChange(next);
  }

  async function handleJsonFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setImportJson(text);
    handlePreview(text);
  }

  function handlePreview(text: string) {
    try {
      setPreviewFile(parseGameCenterImportText(text));
      toast.success("Preview ready.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to parse JSON.";
      toast.error(message);
      setPreviewFile(null);
    }
  }

  async function handleImport() {
    if (
      !previewFile ||
      !previewItems?.some((item) => item.status !== "skip")
    ) {
      toast.error("Nothing to import — all achievements already exist.");
      return;
    }

    const skipped = new Set(
      previewItems
        .filter((item) => item.status === "skip")
        .map((item) => item.vendorIdentifier)
    );
    await runImport(
      previewFile.achievements.filter((item) => !skipped.has(item.vendorIdentifier))
    );
  }

  /** One request per achievement: a whole file takes far longer than a request may. */
  async function runImport(items: GameCenterAchievementImportItem[]) {
    const credentials = getStoredCredentials();
    if (!credentials) {
      toast.error("Credentials not found. Please reconnect.");
      return;
    }

    const batchStart = Date.now();
    setPhase("importing");
    setFailedItems([]);
    setImportStartedAt(batchStart);
    setImportElapsedMs(undefined);
    setImportProgress(
      items.map((item) => ({
        locale: item.vendorIdentifier,
        label: item.referenceName,
        status: "pending" as const,
      }))
    );

    const failed: GameCenterAchievementImportItem[] = [];
    for (const item of items) {
      const startedAt = Date.now();
      const update = (patch: Partial<ImportProgressItem>) =>
        setImportProgress((current) =>
          current.map((row) =>
            row.locale === item.vendorIdentifier ? { ...row, ...patch } : row
          )
        );
      update({ status: "saving", startedAt });

      let patch: Partial<ImportProgressItem>;
      try {
        const { results } = await importGameCenterAchievementsFromApi(
          credentials,
          appId,
          { version: 1, achievements: [item] }
        );
        const result = results[0];
        if (result.status === "failed") {
          failed.push(item);
          patch = { status: "error", error: result.error };
        } else {
          const icon = findAchievementIcon(item.vendorIdentifier, icons);
          let imageCount = 0;
          if (icon && result.achievementId) {
            update({ detail: "Uploading images…" });
            imageCount = await uploadIcon(
              credentials,
              appId,
              result.achievementId,
              icon
            );
          }
          const added = [
            result.addedLocales.length > 0 &&
              `${result.addedLocales.length} locale(s)`,
            imageCount > 0 && `${imageCount} image(s)`,
          ].filter(Boolean);
          patch =
            added.length > 0
              ? { status: "done", detail: `${added.join(", ")} added` }
              : { status: "skipped", detail: "Already complete" };
        }
      } catch (error) {
        failed.push(item);
        patch = {
          status: "error",
          error: error instanceof Error ? error.message : "Import failed.",
        };
      }
      update({ ...patch, elapsedMs: Date.now() - startedAt });
    }

    setImportElapsedMs(Date.now() - batchStart);
    setFailedItems(failed);
    setPhase("done");
    if (failed.length > 0) {
      toast.error(`${failed.length} achievement(s) could not be imported.`);
    } else {
      toast.success(`${items.length} achievement(s) imported.`);
    }
  }

  function handleCopySample() {
    void navigator.clipboard.writeText(sampleJson);
    toast.success("Sample JSON copied.");
  }

  function handleExportCurrent() {
    const json = JSON.stringify(achievementsToImportFile(achievements), null, 2);
    void navigator.clipboard.writeText(json);
    toast.success("Current achievements copied as JSON.");
  }

  function handleDownloadSample() {
    const blob = new Blob([sampleJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "game-center-achievements-sample.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IconDeviceGamepad2 className="size-5" />
            Game Center Achievements
          </DialogTitle>
          <DialogDescription>
            View and import achievements for <strong>{appName}</strong>.
          </DialogDescription>
        </DialogHeader>

        {phase === "loading" && (
          <div className="py-10 text-center text-sm text-muted-foreground">
            Loading achievements…
          </div>
        )}

        {(phase === "view" || phase === "importing" || phase === "done") && (
          <div className="space-y-6">
            {!hasGameCenter && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                Game Center is not configured for this app. Enable it in App
                Store Connect before importing achievements.
              </div>
            )}

            {phase === "view" && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium">
                      Current achievements ({achievements.length})
                    </h3>
                    {achievements.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1.5 text-xs"
                        onClick={handleExportCurrent}
                      >
                        <IconCopy className="size-3.5" />
                        Copy as JSON
                      </Button>
                    )}
                  </div>
                  <AchievementsList achievements={achievements} />
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium">Import achievements</h3>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1.5 text-xs"
                        onClick={handleDownloadSample}
                      >
                        <IconDownload className="size-3.5" />
                        Sample
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1.5 text-xs"
                        onClick={handleCopySample}
                      >
                        <IconCopy className="size-3.5" />
                        Copy sample
                      </Button>
                    </div>
                  </div>

                  <input
                    ref={jsonInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(event) => {
                      void handleJsonFile(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  <input
                    ref={iconInputRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      setIcons(Array.from(event.target.files ?? []));
                      event.target.value = "";
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => jsonInputRef.current?.click()}
                    >
                      <IconFileImport className="size-4" />
                      Load JSON file
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => iconInputRef.current?.click()}
                    >
                      <IconPhoto className="size-4" />
                      {icons.length > 0
                        ? `${icons.length} icon(s) selected`
                        : "Select icons"}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Name each icon after its vendorIdentifier (or its last
                    part). It is added to every language that has no image yet.
                    {icons.length > 0 &&
                      missingIconCount > 0 &&
                      ` ${missingIconCount} achievement(s) have no matching icon.`}
                  </p>

                  <Textarea
                    value={importJson}
                    onChange={(event) => {
                      setImportJson(event.target.value);
                      setPreviewFile(null);
                    }}
                    placeholder={sampleJson}
                    className="max-h-72 min-h-40 break-all font-mono text-xs"
                  />

                  <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">
                      JSON format
                    </p>
                    <pre className="overflow-x-auto text-[10px] leading-relaxed text-muted-foreground">
{`{
  "version": 1,
  "achievements": [{
    "referenceName": "First Win",
    "vendorIdentifier": "com.example.first_win",
    "points": 10,
    "showBeforeEarned": true,
    "repeatable": false,
    "localizations": [{
      "locale": "en-US",
      "name": "First Win",
      "beforeEarnedDescription": "...",
      "afterEarnedDescription": "..."
    }]
  }]
}`}
                    </pre>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    className="gap-2"
                    onClick={() => handlePreview(importJson)}
                    disabled={!importJson.trim()}
                  >
                    <IconEye className="size-4" />
                    Preview import
                  </Button>

                  {previewItems && (
                    <PreviewTable items={previewItems} icons={icons} />
                  )}
                </div>
              </>
            )}

            {(phase === "importing" || phase === "done") && importProgress.length > 0 && (
              <ImportProgressPanel
                phase={phase === "done" ? "done" : "importing"}
                items={importProgress}
                importingLabel="Importing achievements…"
                doneLabel="Import complete"
                savedLabel="imported"
                savingStatusLabel="Creating…"
                batchStartedAt={importStartedAt}
                batchElapsedMs={importElapsedMs}
              />
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {phase === "view" && previewItems && (
            <Button
              type="button"
              className="gap-2"
              onClick={handleImport}
              disabled={!hasGameCenter || !previewItems.some((i) => i.status !== "skip")}
            >
              <IconUpload className="size-4" />
              Import {previewItems.filter((i) => i.status !== "skip").length}{" "}
              achievement(s)
            </Button>
          )}
          {phase === "done" && failedItems.length > 0 && (
            <Button
              type="button"
              className="gap-2"
              onClick={() => void runImport(failedItems)}
            >
              <IconUpload className="size-4" />
              Retry {failedItems.length} failed
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={phase === "importing"}
          >
            {phase === "done" ? "Close" : "Cancel"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
