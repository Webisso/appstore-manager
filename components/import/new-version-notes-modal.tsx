"use client";

import { useEffect, useMemo, useState } from "react";
import { IconClock, IconFileText } from "@tabler/icons-react";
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
import { Textarea } from "@/components/ui/textarea";
import {
  ImportProgressPanel,
  type ImportProgressItem,
  ElapsedTimer,
} from "@/components/import/import-progress-panel";
import {
  getStoredCredentials,
  importWhatsNewFromApi,
} from "@/lib/credentials";
import {
  getGeminiSettings,
  hasGeminiSettings,
  correctMetadataLimitsFromApi,
  translateMetadataFromApi,
} from "@/lib/gemini/settings";
import { withTimeout } from "@/lib/async-timeout";
import { LOCALE_PROCESS_TIMEOUT_MS } from "@/lib/gemini/timeouts";
import {
  localizationToTranslationBase,
  translationResultToBase,
} from "@/lib/gemini/copy-fields";
import { METADATA_FIELD_LIMITS } from "@/lib/apple/metadata-limits";
import { localeEquals } from "@/lib/localization-match";
import type { LocalizationDetail } from "@/lib/apple/types";

interface NotesItem extends ImportProgressItem {
  appInfoLocalizationId?: string;
  versionLocalizationId?: string;
}

export interface VersionNotesResultMeta {
  limitErrorLocales: string[];
}

interface NewVersionNotesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: string;
  primaryLocale?: string;
  versionId?: string;
  localizations: LocalizationDetail[];
  onSaved: (
    updates: LocalizationDetail[],
    meta?: VersionNotesResultMeta
  ) => void;
}

function normalizeWhatsNew(value: string | undefined): string {
  return (value ?? "").replace(/\\n/g, "\n");
}

export function NewVersionNotesModal({
  open,
  onOpenChange,
  appId,
  primaryLocale,
  versionId,
  localizations,
  onSaved,
}: NewVersionNotesModalProps) {
  const [phase, setPhase] = useState<"form" | "importing" | "done">("form");
  const [whatsNew, setWhatsNew] = useState("");
  const [items, setItems] = useState<NotesItem[]>([]);
  const [batchStartedAt, setBatchStartedAt] = useState<number | undefined>();
  const [batchElapsedMs, setBatchElapsedMs] = useState<number | undefined>();

  const sourceLocale = primaryLocale ?? localizations[0]?.locale;
  const sourceLocalization = useMemo(
    () =>
      localizations.find(
        (loc) => sourceLocale && localeEquals(loc.locale, sourceLocale)
      ) ?? localizations[0],
    [localizations, sourceLocale]
  );

  useEffect(() => {
    if (open && sourceLocalization) {
      setWhatsNew(normalizeWhatsNew(sourceLocalization.whatsNew));
    }
  }, [open, sourceLocalization]);

  function resetModal() {
    setPhase("form");
    setItems([]);
    setBatchStartedAt(undefined);
    setBatchElapsedMs(undefined);
    setWhatsNew(normalizeWhatsNew(sourceLocalization?.whatsNew));
  }

  function handleOpenChange(next: boolean) {
    if (!next && phase === "importing") return;
    onOpenChange(next);
    if (!next) resetModal();
  }

  async function saveWhatsNewForLocale(
    loc: LocalizationDetail,
    translatedWhatsNew: string
  ): Promise<LocalizationDetail> {
    const credentials = getStoredCredentials();
    if (!credentials) {
      throw new Error("Credentials not found. Please reconnect.");
    }

    const saved = await importWhatsNewFromApi(credentials, appId, {
      locale: loc.locale,
      versionLocalizationId: loc.versionLocalizationId,
      versionId,
      whatsNew: translatedWhatsNew,
    });

    return {
      ...loc,
      whatsNew: saved.whatsNew,
      versionLocalizationId: saved.versionLocalizationId,
    };
  }

  async function handleTranslateAndSave() {
    const trimmed = whatsNew.trim();
    if (!trimmed) {
      toast.error("Please enter version release notes.");
      return;
    }

    if (!sourceLocale || !sourceLocalization) {
      toast.error("Primary locale source not found.");
      return;
    }

    if (!hasGeminiSettings()) {
      toast.error("Configure Gemini API in Settings first.");
      return;
    }

    const gemini = getGeminiSettings();
    const apiKey = gemini?.apiKey;
    const textModel = gemini?.textModel;
    if (!apiKey || !textModel) {
      toast.error("Gemini API key and text model are required.");
      return;
    }

    const credentials = getStoredCredentials();
    if (!credentials) {
      toast.error("Credentials not found. Please reconnect.");
      return;
    }

    const initialItems: NotesItem[] = localizations.map((loc) => {
      if (!loc.versionLocalizationId && !versionId) {
        return {
          locale: loc.locale,
          appInfoLocalizationId: loc.appInfoLocalizationId,
          versionLocalizationId: loc.versionLocalizationId,
          status: "skipped",
          error: "No version localization",
        };
      }

      return {
        locale: loc.locale,
        appInfoLocalizationId: loc.appInfoLocalizationId,
        versionLocalizationId: loc.versionLocalizationId,
        status: "pending",
      };
    });

    setItems(initialItems);
    const startedAt = Date.now();
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("importing");

    const updates: LocalizationDetail[] = [];
    const limitErrorLocales: string[] = [];
    let successCount = 0;
    let warningCount = 0;
    let failCount = 0;

    for (const loc of localizations) {
      if (!loc.versionLocalizationId && !versionId) {
        setItems((prev) =>
          prev.map((item) =>
            item.locale === loc.locale
              ? { ...item, status: "skipped", elapsedMs: 0 }
              : item
          )
        );
        continue;
      }

      const localeStartedAt = Date.now();
      const isSource = sourceLocale && localeEquals(loc.locale, sourceLocale);

      setItems((prev) =>
        prev.map((item) =>
          item.locale === loc.locale
            ? {
                ...item,
                status: "saving",
                startedAt: localeStartedAt,
                detail: isSource ? "Saving source" : `From ${sourceLocale}`,
              }
            : item
        )
      );

      try {
        await withTimeout(
          (async () => {
            let translatedWhatsNew = trimmed;

            if (!isSource) {
              const translationBase = localizationToTranslationBase(loc);

              const { translation: initialTranslation, overLimitFields } =
                await translateMetadataFromApi({
                  apiKey,
                  model: textModel,
                  sourceLocale,
                  targetLocale: loc.locale,
                  whatsNew: trimmed,
                  includeWhatsNew: true,
                  fieldsToTranslate: ["whatsNew"],
                  translationBase,
                });

              let translation = initialTranslation;

              if (overLimitFields && overLimitFields.length > 0) {
                setItems((prev) =>
                  prev.map((item) =>
                    item.locale === loc.locale
                      ? {
                          ...item,
                          status: "correcting",
                          detail: "Fixing character limit…",
                        }
                      : item
                  )
                );

                const corrected = await correctMetadataLimitsFromApi({
                  apiKey,
                  model: textModel,
                  targetLocale: loc.locale,
                  translation: initialTranslation,
                  overLimitFields,
                  includeWhatsNew: true,
                  translationBase: translationResultToBase(initialTranslation),
                });

                translation = corrected.translation;

                if (
                  corrected.overLimitFields &&
                  corrected.overLimitFields.length > 0
                ) {
                  const overFields = corrected.overLimitFields.join(", ");
                  translatedWhatsNew = translation.whatsNew ?? "";

                  let savedLocalization: LocalizationDetail = {
                    ...loc,
                    whatsNew: translatedWhatsNew,
                  };

                  try {
                    savedLocalization = await saveWhatsNewForLocale(
                      loc,
                      translatedWhatsNew
                    );
                  } catch {
                    // Keep local value for manual editing.
                  }

                  updates.push(savedLocalization);
                  limitErrorLocales.push(loc.locale);
                  warningCount++;

                  const elapsedMs = Date.now() - localeStartedAt;
                  setItems((prev) =>
                    prev.map((item) =>
                      item.locale === loc.locale
                        ? {
                            ...item,
                            status: "warning",
                            elapsedMs,
                            error: `Still over limit: ${overFields}. Written to editor — shorten manually.`,
                          }
                        : item
                    )
                  );
                  return;
                }
              }

              translatedWhatsNew = translation.whatsNew ?? "";
            }

            const savedLocalization = await saveWhatsNewForLocale(
              loc,
              translatedWhatsNew
            );

            updates.push(savedLocalization);
            successCount++;

            const elapsedMs = Date.now() - localeStartedAt;
            setItems((prev) =>
              prev.map((item) =>
                item.locale === loc.locale
                  ? {
                      ...item,
                      status: "done",
                      elapsedMs,
                    }
                  : item
              )
            );
          })(),
          LOCALE_PROCESS_TIMEOUT_MS,
          `${loc.locale}: timed out after ${LOCALE_PROCESS_TIMEOUT_MS / 1000}s`
        );
      } catch (error) {
        failCount++;
        const elapsedMs = Date.now() - localeStartedAt;

        setItems((prev) =>
          prev.map((item) =>
            item.locale === loc.locale
              ? {
                  ...item,
                  status: "error",
                  elapsedMs,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Failed to save version notes",
                }
              : item
          )
        );
      }
    }

    setBatchElapsedMs(Date.now() - startedAt);

    if (updates.length > 0) {
      onSaved(updates, { limitErrorLocales });
    }

    setPhase("done");

    if (failCount === 0 && warningCount === 0 && successCount > 0) {
      toast.success(`Version notes saved for ${successCount} locale(s).`);
    } else if (successCount > 0 || warningCount > 0) {
      const parts: string[] = [];
      if (successCount > 0) parts.push(`${successCount} saved`);
      if (warningCount > 0) parts.push(`${warningCount} need manual limit fix`);
      if (failCount > 0) parts.push(`${failCount} failed`);
      toast.warning(parts.join(", ") + ".");
    } else {
      toast.error("Failed to save version notes for all locales.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        showCloseButton={phase !== "importing"}
      >
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-muted">
                <IconFileText className="size-4 text-muted-foreground" />
              </div>
              <div>
                <DialogTitle>New Version Notes</DialogTitle>
                <DialogDescription>
                  Enter release notes in the primary locale, then translate and
                  save to all locales.
                </DialogDescription>
              </div>
            </div>
            {(phase === "importing" || phase === "done") && batchStartedAt && (
              <div className="flex shrink-0 items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5">
                <IconClock className="size-3.5 text-muted-foreground" />
                <ElapsedTimer
                  startedAt={batchStartedAt}
                  active={phase === "importing"}
                  elapsedMs={batchElapsedMs}
                  className="text-sm font-semibold text-foreground"
                />
              </div>
            )}
          </div>
        </DialogHeader>

        {phase === "form" && (
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="version-notes" className="text-sm">
                  What&apos;s New
                  {sourceLocale && (
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      ({sourceLocale})
                    </span>
                  )}
                </Label>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {whatsNew.length}/{METADATA_FIELD_LIMITS.whatsNew}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Release notes for this version update. Line breaks and lists are
                preserved when translating.
              </p>
              <Textarea
                id="version-notes"
                value={whatsNew}
                onChange={(e) => setWhatsNew(e.target.value)}
                maxLength={METADATA_FIELD_LIMITS.whatsNew}
                rows={8}
                className="min-h-[160px] resize-y bg-background text-sm leading-relaxed"
                placeholder="Bug fixes and performance improvements…"
              />
            </div>

            <p className="text-xs text-muted-foreground">
              The primary locale is saved as entered. Other locales are
              translated with Gemini and saved automatically.
            </p>
          </div>
        )}

        {(phase === "importing" || phase === "done") && (
          <ImportProgressPanel
            phase={phase}
            items={items}
            importingLabel="Translating & saving…"
            doneLabel="Version notes saved"
            savedLabel="saved"
            savingStatusLabel="Saving…"
            correctingStatusLabel="Fixing limits…"
            batchStartedAt={batchStartedAt}
            batchElapsedMs={batchElapsedMs}
          />
        )}

        <DialogFooter>
          {phase === "form" && (
            <>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button onClick={handleTranslateAndSave} disabled={!whatsNew.trim()}>
                <IconFileText className="size-4" />
                Translate & Save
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
