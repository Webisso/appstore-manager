"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  IconClock,
  IconDeviceIpad,
  IconDeviceMobile,
  IconLoader2,
  IconRefresh,
  IconSparkles,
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
import { Textarea } from "@/components/ui/textarea";
import {
  ImportProgressPanel,
  type ImportProgressItem,
  ElapsedTimer,
} from "@/components/import/import-progress-panel";
import {
  ScreenshotLightbox,
  type ScreenshotLightboxPreview,
} from "@/components/screenshot-lightbox";
import {
  deleteScreenshotsFromApi,
  fetchLocalizationScreenshotsFromApi,
  getStoredCredentials,
  uploadScreenshotFromApi,
} from "@/lib/credentials";
import {
  ImageProviderPicker,
  useImageProvider,
} from "@/components/import/image-provider-picker";
import { RunPromptEditor } from "@/components/import/run-prompt-editor";
import { localeEquals } from "@/lib/localization-match";
import {
  IPAD_UPLOAD_DIMENSIONS_LABEL,
  IPHONE_UPLOAD_DIMENSIONS_LABEL,
} from "@/lib/apple/screenshot-dimensions";
import {
  buildBatchTaskId,
  buildTasks,
  categoryHasScreenshots,
  generateAndFinalizeScreenshot,
  groupBulkByLocale,
  groupGeneratedBySet,
  previewThumbnailStyle,
  revokePreviewUrls,
  type BulkGeneratedScreenshot,
  type ScreenshotGenerationScope,
} from "@/lib/screenshots/ai-generation";
import type {
  AppScreenshotSetDetail,
  LocalizationDetail,
  ScreenshotDeviceCategory,
} from "@/lib/apple/types";
import type { PromptId } from "@/lib/prompts/definitions";
import { cn } from "@/lib/utils";

interface LocaleWorkPlan {
  locale: string;
  versionLocalizationId: string;
  categories: ScreenshotDeviceCategory[];
  /** Locale whose screenshots are sent to the AI as the reference images. */
  sourceLocale: string;
  sourceSets: AppScreenshotSetDetail[];
}

const PLAN_FETCH_CONCURRENCY = 6;

/** Maps in order with a small worker pool, so 50 locales do not load one by one. */
async function mapWithConcurrency<T, R>(
  values: T[],
  mapper: (value: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let next = 0;

  async function worker() {
    while (next < values.length) {
      const index = next++;
      results[index] = await mapper(values[index]);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(PLAN_FETCH_CONCURRENCY, values.length) },
      worker
    )
  );
  return results;
}

type LocaleTarget = Pick<LocalizationDetail, "locale" | "versionLocalizationId">;

interface AutoImageGenerationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: string;
  primaryLocale?: string;
  localizations: LocaleTarget[];
  /** When set, only this locale is generated instead of every target locale. */
  targetLocale?: string;
  onUploaded?: () => void;
}

type Phase = "confirm" | "generating" | "review" | "uploading" | "done";

async function planLocaleWork(
  credentials: ReturnType<typeof getStoredCredentials>,
  appId: string,
  localizations: LocaleTarget[],
  sourceLocale: string,
  sourceSets: AppScreenshotSetDetail[],
  options: {
    generateIphone: boolean;
    generateIpad: boolean;
    scope: ScreenshotGenerationScope;
    targetLocale?: string;
    /** Edit each locale's own screenshots instead of localizing the source's. */
    ownSource: boolean;
  }
): Promise<LocaleWorkPlan[]> {
  if (!credentials) return [];

  const requested: ScreenshotDeviceCategory[] = [];
  if (options.generateIphone) requested.push("iphone");
  if (options.generateIpad) requested.push("ipad");
  if (requested.length === 0) return [];

  const isSource = (loc: LocaleTarget) =>
    Boolean(sourceLocale) && localeEquals(loc.locale, sourceLocale);

  const targets = localizations.filter(
    (loc) =>
      loc.versionLocalizationId &&
      (options.targetLocale
        ? localeEquals(loc.locale, options.targetLocale)
        : // Editing covers every locale; translating skips the source itself.
          options.ownSource || !isSource(loc))
  );

  const plans = await mapWithConcurrency(
    targets,
    async (loc): Promise<LocaleWorkPlan | null> => {
      const base = {
        locale: loc.locale,
        versionLocalizationId: loc.versionLocalizationId!,
      };

      if (options.ownSource) {
        // Each locale is edited from its own current screenshots.
        const ownSets = isSource(loc)
          ? sourceSets
          : (
              await fetchLocalizationScreenshotsFromApi(
                credentials,
                appId,
                loc.versionLocalizationId!
              )
            ).screenshots.sets;
        const categories = requested.filter((category) =>
          categoryHasScreenshots(ownSets, category)
        );
        return categories.length > 0
          ? { ...base, categories, sourceLocale: loc.locale, sourceSets: ownSets }
          : null;
      }

      let categories = requested.filter((category) =>
        categoryHasScreenshots(sourceSets, category)
      );
      if (categories.length > 0 && options.scope === "missing") {
        const targetData = await fetchLocalizationScreenshotsFromApi(
          credentials,
          appId,
          loc.versionLocalizationId!
        );
        categories = categories.filter(
          (category) =>
            !categoryHasScreenshots(targetData.screenshots.sets, category)
        );
      }
      return categories.length > 0
        ? { ...base, categories, sourceLocale, sourceSets }
        : null;
    }
  );

  return plans.filter((plan): plan is LocaleWorkPlan => plan !== null);
}

function estimateScreenshotCount(work: LocaleWorkPlan[]): number {
  let total = 0;
  for (const item of work) {
    for (const category of item.categories) {
      total += buildTasks(item.sourceSets, category).length;
    }
  }
  return total;
}

export function AutoImageGenerationModal({
  open,
  onOpenChange,
  appId,
  primaryLocale,
  localizations,
  targetLocale,
  onUploaded,
}: AutoImageGenerationModalProps) {
  const sourceLocale = primaryLocale ?? localizations[0]?.locale ?? "";
  // The source locale has nothing to be translated from, so a run on it
  // always edits its own screenshots.
  const isSourceLocaleRun = Boolean(
    targetLocale && sourceLocale && localeEquals(targetLocale, sourceLocale)
  );
  const [editOwnScreenshots, setEditOwnScreenshots] = useState(false);
  // Edit mode restyles each locale's own screenshots (e.g. a seasonal theme)
  // instead of recreating the source locale's screenshots in another language.
  const isEditMode = isSourceLocaleRun || editOwnScreenshots;
  // A single-locale run is an explicit request for that locale, so it is not
  // skipped just because the locale already has screenshots.
  const defaultScope: ScreenshotGenerationScope = targetLocale ? "all" : "missing";
  const { options: providerOptions, provider, selectProvider } =
    useImageProvider(open);
  const [phase, setPhase] = useState<Phase>("confirm");
  const [generateIphone, setGenerateIphone] = useState(true);
  const [generateIpad, setGenerateIpad] = useState(false);
  const [scope, setScope] = useState<ScreenshotGenerationScope>(defaultScope);
  const [customInstructions, setCustomInstructions] = useState("");
  // Prompts edited for this run; editing and localizing use different ones.
  const [runPrompts, setRunPrompts] = useState<
    Partial<Record<PromptId, string>>
  >({});
  const promptId: PromptId = isEditMode
    ? "screenshot-edit"
    : "screenshot-localization";
  const runPrompt = runPrompts[promptId];
  // The edit can be described in the instructions or in the prompt itself.
  const needsInstructions =
    isEditMode && !customInstructions.trim() && !runPrompt?.trim();
  const [replaceExisting, setReplaceExisting] = useState(isSourceLocaleRun);
  const [sourceSets, setSourceSets] = useState<AppScreenshotSetDetail[]>([]);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [workPlan, setWorkPlan] = useState<LocaleWorkPlan[]>([]);
  const [planLoading, setPlanLoading] = useState(false);
  const [items, setItems] = useState<ImportProgressItem[]>([]);
  const [generated, setGenerated] = useState<BulkGeneratedScreenshot[]>([]);
  const [batchStartedAt, setBatchStartedAt] = useState<number | undefined>();
  const [batchElapsedMs, setBatchElapsedMs] = useState<number | undefined>();
  const [lightbox, setLightbox] = useState<ScreenshotLightboxPreview | null>(
    null
  );
  const [regeneratingIds, setRegeneratingIds] = useState<Set<string>>(
    () => new Set()
  );
  const generatedRef = useRef(generated);
  generatedRef.current = generated;

  const sourceVersionLocalizationId = localizations.find(
    (loc) => sourceLocale && localeEquals(loc.locale, sourceLocale)
  )?.versionLocalizationId;

  const estimatedCount = useMemo(
    () => estimateScreenshotCount(workPlan),
    [workPlan]
  );

  useEffect(() => {
    if (!open || !sourceVersionLocalizationId) return;

    let cancelled = false;
    setSourceLoading(true);

    const credentials = getStoredCredentials();
    if (!credentials) {
      setSourceSets([]);
      setSourceLoading(false);
      return;
    }

    void fetchLocalizationScreenshotsFromApi(
      credentials,
      appId,
      sourceVersionLocalizationId
    )
      .then((result) => {
        if (!cancelled) setSourceSets(result.screenshots.sets);
      })
      .catch(() => {
        if (!cancelled) setSourceSets([]);
      })
      .finally(() => {
        if (!cancelled) setSourceLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, appId, sourceVersionLocalizationId]);

  useEffect(() => {
    if (!open || sourceLoading || !sourceSets.length) {
      setWorkPlan([]);
      return;
    }

    let cancelled = false;
    setPlanLoading(true);

    const credentials = getStoredCredentials();
    if (!credentials || !sourceLocale) {
      setWorkPlan([]);
      setPlanLoading(false);
      return;
    }

    void planLocaleWork(
      credentials,
      appId,
      localizations,
      sourceLocale,
      sourceSets,
      {
        generateIphone,
        generateIpad,
        scope,
        targetLocale,
        ownSource: isEditMode,
      }
    )
      .then((plan) => {
        if (!cancelled) setWorkPlan(plan);
      })
      .finally(() => {
        if (!cancelled) setPlanLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    sourceLoading,
    sourceSets,
    generateIphone,
    generateIpad,
    scope,
    appId,
    localizations,
    sourceLocale,
    targetLocale,
    isEditMode,
  ]);

  useEffect(() => {
    return () => revokePreviewUrls(generatedRef.current);
  }, []);

  function resetModal() {
    revokePreviewUrls(generatedRef.current);
    setPhase("confirm");
    setGenerateIphone(true);
    setGenerateIpad(false);
    setScope(defaultScope);
    setCustomInstructions("");
    setRunPrompts({});
    setEditOwnScreenshots(false);
    setReplaceExisting(isSourceLocaleRun);
    setSourceSets([]);
    setWorkPlan([]);
    setItems([]);
    setGenerated([]);
    setBatchStartedAt(undefined);
    setBatchElapsedMs(undefined);
    setLightbox(null);
    setRegeneratingIds(new Set());
  }

  function handleOpenChange(next: boolean) {
    if (!next && lightbox) {
      setLightbox(null);
      return;
    }
    if (
      !next &&
      (phase === "generating" || phase === "uploading" || regeneratingIds.size > 0)
    ) {
      return;
    }
    onOpenChange(next);
    if (!next) resetModal();
  }

  function openGeneratedLightbox(item: BulkGeneratedScreenshot) {
    if (!item.previewUrl) return;
    setLightbox({
      imageUrl: item.previewUrl,
      alt: `${item.locale} ${item.displayLabel} ${item.index + 1}`,
      label: `${item.locale} · ${item.displayLabel} · #${item.index + 1}`,
      width: item.outputWidth,
      height: item.outputHeight,
    });
  }

  function handleProgressPreviewClick(item: ImportProgressItem) {
    if (!item.previewUrl) return;
    setLightbox({
      imageUrl: item.previewUrl,
      alt: item.previewAlt ?? item.label ?? "Screenshot",
      label: item.label,
      width: item.previewWidth,
      height: item.previewHeight,
    });
  }

  async function handleGenerate() {
    if (!provider) {
      toast.error("Configure Wiro AI or Gemini in Settings first.");
      return;
    }

    const credentials = getStoredCredentials();
    if (!credentials) {
      toast.error("Apple credentials not found.");
      return;
    }

    if (!sourceVersionLocalizationId || !sourceLocale) {
      toast.error("Primary locale source not found.");
      return;
    }

    if (!generateIphone && !generateIpad) {
      toast.error("Select at least one device type.");
      return;
    }

    if (needsInstructions) {
      toast.error("Describe the edit you want first.");
      return;
    }

    setPlanLoading(true);
    let plan: LocaleWorkPlan[];
    let setsForBatch = sourceSets;
    try {
      if (setsForBatch.length === 0) {
        const result = await fetchLocalizationScreenshotsFromApi(
          credentials,
          appId,
          sourceVersionLocalizationId
        );
        setsForBatch = result.screenshots.sets;
        setSourceSets(setsForBatch);
      }

      plan = await planLocaleWork(
        credentials,
        appId,
        localizations,
        sourceLocale,
        setsForBatch,
        {
          generateIphone,
          generateIpad,
          scope,
          targetLocale,
          ownSource: isEditMode,
        }
      );
      setWorkPlan(plan);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to plan generation."
      );
      setPlanLoading(false);
      return;
    } finally {
      setPlanLoading(false);
    }

    if (plan.length === 0) {
      toast.error("No locales match your selection.");
      return;
    }

    const batchTasks: Array<{
      batchTaskId: string;
      locale: string;
      taskSourceLocale: string;
      versionLocalizationId: string;
      deviceCategory: ScreenshotDeviceCategory;
      task: ReturnType<typeof buildTasks>[number];
    }> = [];

    for (const work of plan) {
      for (const category of work.categories) {
        const tasks = buildTasks(work.sourceSets, category);
        for (const task of tasks) {
          batchTasks.push({
            batchTaskId: buildBatchTaskId(work.locale, task),
            locale: work.locale,
            taskSourceLocale: work.sourceLocale,
            versionLocalizationId: work.versionLocalizationId,
            deviceCategory: category,
            task,
          });
        }
      }
    }

    if (batchTasks.length === 0) {
      toast.error(
        isEditMode
          ? "No screenshots found to edit."
          : `No source screenshots found in ${sourceLocale}.`
      );
      return;
    }

    const progressItems: ImportProgressItem[] = [
      {
        locale: "plan",
        label: "Plan batch",
        status: "done",
        detail: `${batchTasks.length} screenshot(s) across ${plan.length} locale(s)`,
      },
      ...batchTasks.map(({ batchTaskId, locale, task }) => ({
        locale: batchTaskId,
        label: `${locale} · ${task.displayLabel} · #${task.index + 1}`,
        status: "pending" as const,
        detail: `Position ${task.index + 1} of ${task.totalInSet}`,
      })),
    ];

    setItems(progressItems);
    const startedAt = Date.now();
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("generating");

    const results: BulkGeneratedScreenshot[] = [];
    let failCount = 0;

    for (const batchTask of batchTasks) {
      const {
        batchTaskId,
        locale,
        taskSourceLocale,
        versionLocalizationId,
        deviceCategory,
        task,
      } = batchTask;
      const taskStartedAt = Date.now();

      setItems((prev) =>
        prev.map((item) =>
          item.locale === batchTaskId
            ? {
                ...item,
                status: "saving",
                startedAt: taskStartedAt,
                detail: `Generating with ${provider.label} · ${provider.model}`,
              }
            : item
        )
      );

      try {
        const generatedItem = await generateAndFinalizeScreenshot(task, {
          provider,
          sourceLocale: taskSourceLocale,
          targetLocale: locale,
          customInstructions: customInstructions.trim() || undefined,
          promptTemplate: runPrompt,
        });

        const bulkItem: BulkGeneratedScreenshot = {
          ...generatedItem,
          locale,
          versionLocalizationId,
          deviceCategory,
          batchTaskId,
        };
        results.push(bulkItem);

        const elapsedMs = Date.now() - taskStartedAt;
        setItems((prev) =>
          prev.map((item) =>
            item.locale === batchTaskId
              ? {
                  ...item,
                  status: "done",
                  elapsedMs,
                  detail: generatedItem.outputWidth
                    ? `${generatedItem.outputWidth}×${generatedItem.outputHeight}`
                    : "Generated",
                  previewUrl: generatedItem.previewUrl,
                  previewAlt: `${locale} ${task.displayLabel} #${task.index + 1}`,
                  previewWidth: generatedItem.outputWidth,
                  previewHeight: generatedItem.outputHeight,
                }
              : item
          )
        );
      } catch (error) {
        failCount++;
        const elapsedMs = Date.now() - taskStartedAt;
        const message =
          error instanceof Error ? error.message : "Generation failed";

        results.push({
          ...task,
          locale,
          versionLocalizationId,
          deviceCategory,
          batchTaskId,
          error: message,
        });

        setItems((prev) =>
          prev.map((item) =>
            item.locale === batchTaskId
              ? {
                  ...item,
                  status: "error",
                  elapsedMs,
                  error: message,
                }
              : item
          )
        );
      }
    }

    setGenerated(results);
    setBatchElapsedMs(Date.now() - startedAt);

    const successCount = results.filter((item) => item.previewUrl).length;
    if (successCount === 0) {
      setPhase("done");
      toast.error("All screenshot generations failed.");
      return;
    }

    if (failCount > 0) {
      toast.warning(
        `${successCount} generated, ${failCount} failed. Review before uploading.`
      );
    }

    setPhase("review");
  }

  async function handleRegenerateSingle(batchTaskId: string) {
    if (!provider) {
      toast.error("Configure Wiro AI or Gemini in Settings first.");
      return;
    }

    const item = generated.find((entry) => entry.batchTaskId === batchTaskId);
    if (!item || item.previewUrl) return;

    setRegeneratingIds((prev) => new Set(prev).add(batchTaskId));

    try {
      const generatedItem = await generateAndFinalizeScreenshot(item, {
        provider,
        // In edit mode the failed item's own locale is its source.
        sourceLocale: isEditMode ? item.locale : sourceLocale,
        targetLocale: item.locale,
        customInstructions: customInstructions.trim() || undefined,
        promptTemplate: runPrompt,
      });

      const bulkItem: BulkGeneratedScreenshot = {
        ...generatedItem,
        locale: item.locale,
        versionLocalizationId: item.versionLocalizationId,
        deviceCategory: item.deviceCategory,
        batchTaskId: item.batchTaskId,
      };

      setGenerated((prev) =>
        prev.map((existing) =>
          existing.batchTaskId === batchTaskId ? bulkItem : existing
        )
      );

      toast.success(
        `${item.locale} · ${item.displayLabel} #${item.index + 1} regenerated.`
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Generation failed";

      setGenerated((prev) =>
        prev.map((existing) =>
          existing.batchTaskId === batchTaskId
            ? { ...existing, error: message }
            : existing
        )
      );
      toast.error(message);
    } finally {
      setRegeneratingIds((prev) => {
        const next = new Set(prev);
        next.delete(batchTaskId);
        return next;
      });
    }
  }

  async function handleUpload() {
    const credentials = getStoredCredentials();
    if (!credentials) {
      toast.error("Apple credentials not found.");
      return;
    }

    const toUpload = generated.filter((item) => item.imageBase64 && item.mimeType);
    if (toUpload.length === 0) {
      toast.error("No generated screenshots to upload.");
      return;
    }

    const localeOrder = workPlan.map((work) => work.locale);

    const uploadItems: ImportProgressItem[] = [
      {
        locale: "prepare-upload",
        label: "Prepare upload",
        status: "done",
        detail: `${toUpload.length} screenshot(s) · ${localeOrder.length} locale(s)`,
      },
      ...toUpload.map((item) => ({
        locale: item.batchTaskId,
        label: `${item.locale} · ${item.displayLabel} · #${item.index + 1}`,
        status: "pending" as const,
        detail: `Upload to App Store Connect`,
      })),
    ];

    setItems(uploadItems);
    const startedAt = Date.now();
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("uploading");

    const updateRow = (id: string, patch: Partial<ImportProgressItem>) =>
      setItems((prev) =>
        prev.map((row) => (row.locale === id ? { ...row, ...patch } : row))
      );

    // Locale by locale, so a locale's old screenshots are only removed right
    // before its new ones go up.
    const groups = new Map<string, BulkGeneratedScreenshot[]>();
    for (const item of toUpload) {
      const group = groups.get(item.versionLocalizationId) ?? [];
      group.push(item);
      groups.set(item.versionLocalizationId, group);
    }

    let successCount = 0;
    let failCount = 0;
    let stopped = false;

    for (const [versionLocalizationId, group] of groups) {
      if (stopped) {
        for (const item of group) {
          updateRow(item.batchTaskId, {
            status: "skipped",
            detail: "Not started — an earlier locale failed",
          });
        }
        continue;
      }

      if (replaceExisting) {
        updateRow(group[0].batchTaskId, {
          status: "saving",
          startedAt: Date.now(),
          detail: "Removing existing screenshots…",
        });

        try {
          // Only the display types being re-uploaded are cleared.
          const types = new Set(group.map((item) => item.displayType));
          const current = await fetchLocalizationScreenshotsFromApi(
            credentials,
            appId,
            versionLocalizationId
          );
          const ids = current.screenshots.sets
            .filter((set) => types.has(set.displayType))
            .flatMap((set) => set.screenshots.map((shot) => shot.id));
          if (ids.length > 0) {
            await deleteScreenshotsFromApi(credentials, appId, ids);
          }
        } catch (error) {
          const message =
            error instanceof Error
              ? `Could not remove existing screenshots: ${error.message}`
              : "Could not remove existing screenshots.";
          for (const item of group) {
            updateRow(item.batchTaskId, { status: "error", error: message });
          }
          failCount += group.length;
          stopped = true;
          continue;
        }
      }

      let groupFailed = false;
      for (const item of group) {
        const taskStartedAt = Date.now();
        updateRow(item.batchTaskId, {
          status: "saving",
          startedAt: taskStartedAt,
          detail: "Uploading…",
        });

        try {
          await uploadScreenshotFromApi(credentials, appId, {
            versionLocalizationId: item.versionLocalizationId,
            displayType: item.displayType,
            fileName:
              item.sourceFileName ??
              `${item.displayType.toLowerCase()}-${item.index + 1}`,
            imageBase64: item.imageBase64!,
            mimeType: item.mimeType!,
          });

          successCount++;
          updateRow(item.batchTaskId, {
            status: "done",
            elapsedMs: Date.now() - taskStartedAt,
            detail: "Uploaded",
            previewUrl: item.previewUrl,
            previewAlt: `${item.locale} ${item.displayLabel}`,
            previewWidth: item.outputWidth,
            previewHeight: item.outputHeight,
          });
        } catch (error) {
          failCount++;
          groupFailed = true;
          updateRow(item.batchTaskId, {
            status: "error",
            elapsedMs: Date.now() - taskStartedAt,
            error: error instanceof Error ? error.message : "Upload failed",
          });
        }
      }

      // When replacing, a failure may be systematic; do not clear more locales.
      if (groupFailed && replaceExisting) stopped = true;
    }

    setBatchElapsedMs(Date.now() - startedAt);
    setPhase("done");
    if (successCount > 0) onUploaded?.();

    if (stopped) {
      toast.error(
        `Stopped after a failure: ${successCount} uploaded. Remaining locales were not touched.`
      );
    } else if (failCount === 0 && successCount > 0) {
      toast.success(`Uploaded ${successCount} screenshot(s) to App Store Connect.`);
    } else if (successCount > 0) {
      toast.warning(`${successCount} uploaded, ${failCount} failed.`);
    } else {
      toast.error("Upload failed for all screenshots.");
    }
  }

  const groupedByLocale = groupBulkByLocale(generated);
  const localeOrder = workPlan.map((work) => work.locale);
  const successfulCount = generated.filter((item) => item.previewUrl).length;
  const allGeneratedSuccessfully =
    generated.length > 0 && successfulCount === generated.length;
  const isRegenerating = regeneratingIds.size > 0;
  const isBusy = phase === "generating" || phase === "uploading" || isRegenerating;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
          showCloseButton={!isBusy}
          onEscapeKeyDown={(event) => {
            if (lightbox) {
              event.preventDefault();
              setLightbox(null);
            }
          }}
        >
          <DialogHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-lg bg-muted">
                  <IconSparkles className="size-4 text-muted-foreground" />
                </div>
                <div>
                  <DialogTitle>
                    {isEditMode
                      ? `Edit Screenshots with AI${targetLocale ? ` · ${targetLocale}` : ""}`
                      : targetLocale
                        ? `AI Screenshots · ${targetLocale}`
                        : "Auto Image Generation"}
                  </DialogTitle>
                  <DialogDescription>
                    {isEditMode ? (
                      <>
                        Restyle{" "}
                        {targetLocale ? (
                          <>
                            the{" "}
                            <code className="font-mono text-xs">
                              {targetLocale}
                            </code>{" "}
                            screenshots
                          </>
                        ) : (
                          "each locale's own screenshots"
                        )}{" "}
                        from your instructions
                      </>
                    ) : (
                      <>
                        Generate localized screenshots from{" "}
                        <code className="font-mono text-xs">{sourceLocale}</code>{" "}
                        for{" "}
                        {targetLocale ? (
                          <code className="font-mono text-xs">{targetLocale}</code>
                        ) : (
                          "multiple locales"
                        )}
                      </>
                    )}{" "}
                    using {provider?.label ?? "AI"}.
                  </DialogDescription>
                </div>
              </div>
              {(phase === "generating" ||
                phase === "uploading" ||
                phase === "done") &&
                batchStartedAt && (
                  <div className="flex shrink-0 items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5">
                    <IconClock className="size-3.5 text-muted-foreground" />
                    <ElapsedTimer
                      startedAt={batchStartedAt}
                      active={isBusy}
                      elapsedMs={batchElapsedMs}
                      className="text-sm font-semibold text-foreground"
                    />
                  </div>
                )}
            </div>
          </DialogHeader>

          {phase === "confirm" && (
            <div className="space-y-4 py-1">
              <div className="rounded-lg border border-border/60 bg-muted/10 p-4 text-sm">
                <p className="font-medium">How it works</p>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-muted-foreground">
                  <li>
                    {isEditMode
                      ? "Your edit is applied to each screenshot one at a time, preserving order within each set."
                      : targetLocale
                        ? "Screenshots are generated one at a time, preserving order within each set."
                        : "Screenshots are generated locale by locale, preserving order within each set."}
                  </li>
                  <li>You review all generated images before anything uploads.</li>
                  <li>
                    {targetLocale
                      ? "On approval, they upload to App Store Connect sequentially."
                      : "On approval, each locale uploads to App Store Connect sequentially."}
                  </li>
                </ol>
              </div>

              <ImageProviderPicker
                options={providerOptions}
                provider={provider}
                onSelect={selectProvider}
              />

              <div className="space-y-3 rounded-lg border border-border/60 bg-muted/10 p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Device types
                </p>
                <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
                  <div className="flex items-center justify-between gap-3 sm:justify-start">
                    <div className="flex items-center gap-2">
                      <IconDeviceMobile className="size-4 text-muted-foreground" />
                      <Label htmlFor="batch-iphone">iPhone</Label>
                    </div>
                    <Switch
                      id="batch-iphone"
                      checked={generateIphone}
                      onCheckedChange={setGenerateIphone}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:justify-start">
                    <div className="flex items-center gap-2">
                      <IconDeviceIpad className="size-4 text-muted-foreground" />
                      <Label htmlFor="batch-ipad">iPad</Label>
                    </div>
                    <Switch
                      id="batch-ipad"
                      checked={generateIpad}
                      onCheckedChange={setGenerateIpad}
                    />
                  </div>
                </div>
                {generateIphone && (
                  <p className="text-[11px] text-muted-foreground">
                    iPhone uploads are resized to {IPHONE_UPLOAD_DIMENSIONS_LABEL}.
                  </p>
                )}
                {generateIpad && (
                  <p className="text-[11px] text-muted-foreground">
                    iPad uploads are resized to {IPAD_UPLOAD_DIMENSIONS_LABEL}.
                  </p>
                )}
              </div>

              {!isSourceLocaleRun && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5">
                  <div className="space-y-0.5">
                    <Label htmlFor="edit-own" className="text-sm font-medium">
                      {targetLocale
                        ? `Edit ${targetLocale}'s own screenshots`
                        : "Edit each locale's own screenshots"}
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      {editOwnScreenshots
                        ? targetLocale
                          ? `The AI receives the current ${targetLocale} screenshots and applies your instructions. Nothing is translated.`
                          : "The AI receives every locale's own current screenshots and applies your instructions. Nothing is translated."
                        : `Off: the AI receives the ${sourceLocale} screenshots and translates them.`}
                    </p>
                  </div>
                  <Switch
                    id="edit-own"
                    checked={editOwnScreenshots}
                    onCheckedChange={(checked) => {
                      setEditOwnScreenshots(checked);
                      // Edited images stand in for the ones they came from.
                      setReplaceExisting(checked);
                    }}
                  />
                </div>
              )}

              {(targetLocale || isEditMode) && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="replace-existing"
                      className="text-sm font-medium"
                    >
                      Replace existing screenshots
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      {replaceExisting
                        ? `On upload, ${targetLocale ? `the current ${targetLocale} screenshots` : "each locale's current screenshots"} of the selected device types are deleted from App Store Connect first.`
                        : "New uploads are added after the existing ones (App Store Connect allows 10 per set)."}
                    </p>
                  </div>
                  <Switch
                    id="replace-existing"
                    checked={replaceExisting}
                    onCheckedChange={setReplaceExisting}
                  />
                </div>
              )}

              <div
                className={cn(
                  "flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5",
                  isEditMode && "hidden"
                )}
              >
                <div className="space-y-0.5">
                  <Label htmlFor="missing-only" className="text-sm font-medium">
                    {targetLocale
                      ? "Only device types missing screenshots"
                      : "Only locales missing screenshots"}
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    {targetLocale
                      ? "When off, generates even if this locale already has screenshots."
                      : "When off, regenerates for all target locales regardless of existing screenshots."}
                  </p>
                </div>
                <Switch
                  id="missing-only"
                  checked={scope === "missing"}
                  onCheckedChange={(checked) =>
                    setScope(checked ? "missing" : "all")
                  }
                />
              </div>

              <div className="rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5 text-sm">
                {sourceLoading || planLoading ? (
                  <p className="text-muted-foreground">Calculating batch…</p>
                ) : !sourceVersionLocalizationId ? (
                  <p className="text-destructive">Primary locale not found.</p>
                ) : workPlan.length === 0 ? (
                  <p className="text-muted-foreground">
                    {targetLocale
                      ? "Nothing to generate for this locale with the current selection."
                      : "No locales match your current selection."}
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    Ready to generate{" "}
                    <strong className="text-foreground">{estimatedCount}</strong>{" "}
                    screenshot(s) for{" "}
                    {targetLocale ? (
                      <strong className="text-foreground">{targetLocale}</strong>
                    ) : (
                      <>
                        <strong className="text-foreground">
                          {workPlan.length}
                        </strong>{" "}
                        locale(s)
                      </>
                    )}
                    .
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="batch-ai-instructions">
                  {isEditMode
                    ? "What should change?"
                    : "Additional instructions (optional)"}
                </Label>
                <Textarea
                  id="batch-ai-instructions"
                  placeholder={
                    isEditMode
                      ? "e.g. Give every screenshot a snowy winter theme…"
                      : "Applied to every screenshot in this batch…"
                  }
                  value={customInstructions}
                  onChange={(event) => setCustomInstructions(event.target.value)}
                  rows={3}
                  className="resize-none text-sm"
                />
              </div>

              <RunPromptEditor
                key={promptId}
                promptId={promptId}
                value={runPrompt}
                onChange={(value) =>
                  setRunPrompts((prev) => ({ ...prev, [promptId]: value }))
                }
              />
            </div>
          )}

          {(phase === "generating" || phase === "uploading") && (
            <ImportProgressPanel
              phase="importing"
              items={items}
              importingLabel={
                phase === "generating"
                  ? "Generating screenshots…"
                  : "Uploading to App Store Connect…"
              }
              doneLabel={
                phase === "generating"
                  ? "Generation complete"
                  : "Upload complete"
              }
              savedLabel={phase === "generating" ? "generated" : "uploaded"}
              savingStatusLabel={
                phase === "generating" ? "Generating…" : "Uploading…"
              }
              batchStartedAt={batchStartedAt}
              batchElapsedMs={batchElapsedMs}
              onItemPreviewClick={handleProgressPreviewClick}
            />
          )}

          {phase === "review" && (
            <div className="space-y-5 py-1">
              <div className="rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5 text-sm text-muted-foreground">
                Review all generated screenshots. Click any image to zoom. Upload
                sends each locale to App Store Connect in order.
                {replaceExisting &&
                  " The existing screenshots of these sets are deleted first."}
              </div>

              {successfulCount < generated.length && (
                <p className="rounded-lg border border-orange-500/30 bg-orange-500/5 px-3 py-2 text-xs text-orange-700 dark:text-orange-300">
                  {generated.length - successfulCount} screenshot(s) failed. Use
                  Regenerate on each failed image — successful ones are kept.
                </p>
              )}

              {localeOrder.map((locale) => {
                const localeItems = groupedByLocale.get(locale) ?? [];
                if (localeItems.length === 0) return null;

                return (
                  <div
                    key={locale}
                    className="space-y-3 rounded-lg border border-border/60 p-3"
                  >
                    <p className="text-sm font-medium">{locale}</p>
                    {groupGeneratedBySet(localeItems).map((group) => (
                      <div key={`${locale}-${group.displayLabel}`} className="space-y-2">
                        <p className="text-xs text-muted-foreground">
                          {group.displayLabel}
                        </p>
                        <div className="overflow-x-auto pb-2">
                          <div className="flex flex-nowrap gap-3">
                            {group.items.map((item) => (
                              <div
                                key={item.batchTaskId}
                                className={cn(
                                  "shrink-0 overflow-hidden rounded-lg border border-border/60 bg-muted/20",
                                  item.error && "border-destructive/40"
                                )}
                              >
                                {item.previewUrl ? (
                                  <button
                                    type="button"
                                    onClick={() => openGeneratedLightbox(item)}
                                    className="block cursor-zoom-in transition hover:brightness-95"
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={item.previewUrl}
                                      alt={`${locale} ${item.displayLabel}`}
                                      className="object-contain"
                                      style={previewThumbnailStyle(
                                        item.outputWidth,
                                        item.outputHeight
                                      )}
                                    />
                                  </button>
                                ) : (
                                  <div className="flex h-48 w-32 flex-col items-center justify-center gap-2 px-2 text-center">
                                    <span className="text-xs text-destructive">
                                      Failed
                                    </span>
                                    {item.error && (
                                      <span className="line-clamp-3 text-[10px] text-muted-foreground">
                                        {item.error}
                                      </span>
                                    )}
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 gap-1 px-2 text-[10px]"
                                      disabled={regeneratingIds.has(
                                        item.batchTaskId
                                      )}
                                      onClick={() =>
                                        void handleRegenerateSingle(
                                          item.batchTaskId
                                        )
                                      }
                                    >
                                      {regeneratingIds.has(item.batchTaskId) ? (
                                        <IconLoader2 className="size-3 animate-spin" />
                                      ) : (
                                        <IconRefresh className="size-3" />
                                      )}
                                      Regenerate
                                    </Button>
                                  </div>
                                )}
                                <p className="border-t border-border/60 px-2 py-1 text-center text-[10px] text-muted-foreground">
                                  #{item.index + 1}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {phase === "done" && (
            <ImportProgressPanel
              phase="done"
              items={items}
              doneLabel="Complete"
              savedLabel={
                items.some((item) => item.detail === "Uploaded")
                  ? "uploaded"
                  : "generated"
              }
              savingStatusLabel="Processing…"
              batchStartedAt={batchStartedAt}
              batchElapsedMs={batchElapsedMs}
              onItemPreviewClick={handleProgressPreviewClick}
            />
          )}

          <DialogFooter>
            {phase === "confirm" && (
              <>
                <Button variant="outline" onClick={() => handleOpenChange(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => void handleGenerate()}
                  disabled={
                    !provider ||
                    sourceLoading ||
                    planLoading ||
                    workPlan.length === 0 ||
                    (!generateIphone && !generateIpad) ||
                    needsInstructions
                  }
                >
                  <IconSparkles className="size-4" />
                  {targetLocale ? "Generate" : "Generate All"}
                </Button>
              </>
            )}

            {phase === "review" && (
              <>
                <Button variant="outline" onClick={() => handleOpenChange(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => void handleUpload()}
                  disabled={!allGeneratedSuccessfully || isRegenerating}
                >
                  {replaceExisting ? "Replace on" : "Upload to"} App Store Connect
                </Button>
              </>
            )}

            {phase === "done" && (
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {lightbox && (
        <ScreenshotLightbox preview={lightbox} onClose={() => setLightbox(null)} />
      )}
    </>
  );
}
