"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { IconBrandApple, IconLoader2 } from "@tabler/icons-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  ImportProgressPanel,
  type ImportProgressItem,
} from "@/components/import/import-progress-panel";
import {
  fetchAppDetailFromApi,
  fetchAppsFromApi,
  fetchLocalizationScreenshotsFromApi,
  getStoredCredentials,
  previewPlayImageFromApi,
  transferPlayLocaleFromApi,
} from "@/lib/credentials";
import {
  buildTransferPlan,
  toLargeIconUrl,
  type PlayImageKind,
  type TransferItem,
  type TransferOptions,
  type TransferSource,
} from "@/lib/google-play/transfer";
import {
  getTransferredLanguages,
  markTransferred,
} from "@/lib/google-play/transfer-progress";
import type { AppSummary } from "@/lib/apple/types";
import type { PlayStoreDetail } from "@/lib/google-play/types";

type Phase = "setup" | "loading" | "review" | "uploading" | "done";

interface AppStoreTransferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: PlayStoreDetail;
  appName: string;
  onSaved: () => void;
}

const DEFAULT_OPTIONS: TransferOptions = {
  text: true,
  phone: true,
  tablet: true,
  icon: true,
  phoneFit: "original",
};

const FETCH_CONCURRENCY = 3;
/** This many failures in a row mean the cause is not the language itself. */
const MAX_CONSECUTIVE_FAILURES = 3;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Same bundle ID first, then same name; otherwise the user has to pick. */
function guessSourceApp(
  apps: AppSummary[],
  packageName: string,
  appName: string
): string {
  const same = (a: string, b: string) =>
    a.trim().toLowerCase() === b.trim().toLowerCase();
  const match =
    apps.find((app) => same(app.bundleId, packageName)) ??
    apps.find((app) => same(app.name, appName));
  return match?.id ?? "";
}

function OptionRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5">
      <div className="space-y-0.5">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <p className="text-[11px] text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function ImagePreview({
  url,
  kind,
  phoneFit,
  label,
}: {
  url: string;
  kind: PlayImageKind;
  phoneFit: TransferOptions["phoneFit"];
  label: string;
}) {
  const [state, setState] = useState<{
    url?: string;
    size?: string;
    error?: string;
  }>({});

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | undefined;

    previewPlayImageFromApi(url, kind, phoneFit)
      .then((preview) => {
        objectUrl = preview.url;
        if (cancelled) URL.revokeObjectURL(preview.url);
        else setState(preview);
      })
      .catch((error) => {
        if (!cancelled) setState({ error: errorMessage(error, "Preview failed.") });
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, kind, phoneFit]);

  return (
    <figure className="space-y-1 text-center">
      <div className="flex h-44 min-w-20 items-center justify-center rounded border border-border/60 bg-muted/30">
        {state.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={state.url} alt={label} className="max-h-full" />
        ) : state.error ? (
          <p className="max-w-32 px-2 text-[10px] text-destructive">{state.error}</p>
        ) : (
          <IconLoader2 className="size-4 animate-spin text-muted-foreground" />
        )}
      </div>
      <figcaption className="text-[10px] text-muted-foreground">
        {label}
        {state.size && ` · ${state.size}`}
      </figcaption>
    </figure>
  );
}

export function AppStoreTransferModal({
  open,
  onOpenChange,
  detail,
  appName,
  onSaved,
}: AppStoreTransferModalProps) {
  const { packageName } = detail;
  const [phase, setPhase] = useState<Phase>("setup");
  const [apps, setApps] = useState<AppSummary[] | null>(null);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [sourceAppId, setSourceAppId] = useState("");
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const [loadingLabel, setLoadingLabel] = useState("");
  const [source, setSource] = useState<TransferSource | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [items, setItems] = useState<ImportProgressItem[]>([]);
  /** Languages already saved on Google Play with exactly this content. */
  const [transferred, setTransferred] = useState<Set<string>>(new Set());
  const [batchStartedAt, setBatchStartedAt] = useState<number | undefined>();
  const [batchElapsedMs, setBatchElapsedMs] = useState<number | undefined>();
  const [needsManualReview, setNeedsManualReview] = useState(false);
  const stopRequested = useRef(false);

  useEffect(() => {
    if (!open || apps) return;
    let cancelled = false;

    const credentials = getStoredCredentials();
    const request = credentials
      ? fetchAppsFromApi(credentials)
      : Promise.reject(new Error("Connect App Store Connect in Settings first."));

    request
      .then((result) => {
        if (cancelled) return;
        setApps(result.apps);
        setSourceAppId(guessSourceApp(result.apps, packageName, appName));
        setAppsError(null);
      })
      .catch((error) => {
        if (!cancelled) {
          setAppsError(errorMessage(error, "Failed to load App Store apps."));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, apps, packageName, appName]);

  const plan = useMemo<TransferItem[]>(
    () => (source ? buildTransferPlan(source, detail, options) : []),
    [source, detail, options]
  );
  const selected = plan.filter(
    (item) => !item.blocked && !excluded.has(item.language)
  );
  const firstPhone = selected.find((item) => item.phoneUrls.length > 0);
  const firstTablet = selected.find((item) => item.tabletUrls.length > 0);
  const iconUrl = selected.find((item) => item.iconUrl)?.iconUrl;
  const overwriteCount = selected.filter((item) => item.overwrites).length;
  const missesDefault = !selected.some(
    (item) => item.language === detail.defaultLanguage
  ) && !transferred.has(detail.defaultLanguage);
  const savedCount = items.filter((item) => item.status === "done").length;
  const unfinished = selected.filter((item) =>
    items.some((row) => row.locale === item.language && row.status !== "done")
  );

  function setOption<K extends keyof TransferOptions>(
    key: K,
    value: TransferOptions[K]
  ) {
    setOptions((prev) => ({ ...prev, [key]: value }));
  }

  function updateItem(language: string, patch: Partial<ImportProgressItem>) {
    setItems((prev) =>
      prev.map((item) =>
        item.locale === language ? { ...item, ...patch } : item
      )
    );
  }

  function reset() {
    setPhase("setup");
    setSource(null);
    setExcluded(new Set());
    setItems([]);
    setTransferred(new Set());
    setBatchStartedAt(undefined);
    setBatchElapsedMs(undefined);
    setNeedsManualReview(false);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      if (phase === "uploading" || phase === "loading") return;
      reset();
    }
    onOpenChange(next);
  }

  /** Switches off the languages an earlier run already saved as they are now. */
  function skipTransferred(
    nextSource: TransferSource,
    nextOptions: TransferOptions
  ) {
    const done = getTransferredLanguages(
      packageName,
      buildTransferPlan(nextSource, detail, nextOptions),
      nextOptions.phoneFit
    );
    setTransferred(done);
    setExcluded(new Set(done));
  }

  async function handleLoad() {
    const credentials = getStoredCredentials();
    const app = apps?.find((item) => item.id === sourceAppId);
    if (!credentials || !app) return;

    setPhase("loading");
    setLoadingLabel("Reading App Store texts…");
    try {
      const { app: appDetail } = await fetchAppDetailFromApi(credentials, app.id);
      const screenshots: TransferSource["screenshots"] = {};

      if (options.phone || options.tablet) {
        const queue = appDetail.localizations.filter(
          (loc) => loc.versionLocalizationId
        );
        const total = queue.length;
        let finished = 0;
        const worker = async () => {
          for (let loc = queue.shift(); loc; loc = queue.shift()) {
            const result = await fetchLocalizationScreenshotsFromApi(
              credentials,
              app.id,
              loc.versionLocalizationId!
            );
            screenshots[loc.locale] = result.screenshots.sets;
            finished++;
            setLoadingLabel(`Reading screenshots… ${finished} of ${total}`);
          }
        };
        setLoadingLabel(`Reading screenshots… 0 of ${total}`);
        await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, worker));
      }

      const nextSource: TransferSource = {
        appName: appDetail.name,
        primaryLocale: appDetail.primaryLocale,
        iconUrl: app.iconUrl ? toLargeIconUrl(app.iconUrl) : undefined,
        localizations: appDetail.localizations,
        screenshots,
      };
      setSource(nextSource);
      skipTransferred(nextSource, options);
      setPhase("review");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to read the App Store listing."));
      setPhase("setup");
    }
  }

  async function runUpload(queue: TransferItem[]) {
    stopRequested.current = false;
    const startedAt = Date.now();
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("uploading");

    // After our first save, the review in progress is our own.
    let replaceReview = savedCount > 0;
    let consecutiveFailures = 0;
    let saved = 0;

    for (const item of queue) {
      if (stopRequested.current) {
        updateItem(item.language, { status: "skipped", detail: "Not started" });
        continue;
      }

      const itemStartedAt = Date.now();
      const imageCount =
        item.phoneUrls.length + item.tabletUrls.length * 2 + (item.iconUrl ? 1 : 0);
      updateItem(item.language, {
        status: "saving",
        startedAt: itemStartedAt,
        elapsedMs: undefined,
        error: undefined,
        detail: `${item.listing ? "Texts and " : ""}${imageCount} image(s)`,
      });

      try {
        const send = () =>
          transferPlayLocaleFromApi(packageName, item, {
            phoneFit: options.phoneFit,
            replaceReview,
          });
        let result = await send();
        if ("reviewInProgress" in result) {
          replaceReview = window.confirm(
            "Google Play is already reviewing changes for this app. Cancel that review and send those changes again together with these?"
          );
          if (!replaceReview) {
            stopRequested.current = true;
            throw new Error("Stopped: earlier changes are still in review.");
          }
          result = await send();
        }
        if ("reviewInProgress" in result) {
          throw new Error("Earlier changes are still in review.");
        }

        replaceReview = true;
        consecutiveFailures = 0;
        saved++;
        if (result.needsManualReview) setNeedsManualReview(true);
        markTransferred(packageName, item, options.phoneFit);
        updateItem(item.language, {
          status: "done",
          elapsedMs: Date.now() - itemStartedAt,
          detail: `${item.listing ? "Texts and " : ""}${result.images} image(s) saved`,
        });
      } catch (error) {
        updateItem(item.language, {
          status: "error",
          elapsedMs: Date.now() - itemStartedAt,
          error: errorMessage(error, "Transfer failed."),
        });
        if (++consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          stopRequested.current = true;
        }
      }
    }

    setBatchElapsedMs(Date.now() - startedAt);
    setPhase("done");
    if (saved > 0) onSaved();
  }

  function handleStart() {
    setItems(
      selected.map((item) => ({
        locale: item.language,
        label: `${item.appleLocale} → ${item.language}`,
        status: "pending",
      }))
    );
    void runUpload(selected);
  }

  function toggleLanguage(language: string, include: boolean) {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (include) next.delete(language);
      else next.add(language);
      return next;
    });
  }

  const nothingSelected = !options.text && !options.phone && !options.tablet && !options.icon;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={phase !== "uploading" && phase !== "loading"}
      >
        <DialogHeader>
          <DialogTitle>Import from App Store</DialogTitle>
          <DialogDescription>
            Copies texts and screenshots in every language to {packageName}.
            Each language is saved on Google Play as soon as it is uploaded.
          </DialogDescription>
        </DialogHeader>

        {phase === "setup" && (
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="transfer-source">App Store app</Label>
              {appsError ? (
                <p className="text-xs text-destructive">{appsError}</p>
              ) : (
                <Select value={sourceAppId} onValueChange={setSourceAppId}>
                  <SelectTrigger id="transfer-source" className="w-full">
                    <SelectValue
                      placeholder={apps ? "Choose the app to copy from" : "Loading apps…"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {apps?.map((app) => (
                      <SelectItem key={app.id} value={app.id}>
                        {app.name} ({app.bundleId})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <OptionRow
              id="transfer-text"
              label="Texts"
              hint="Name → title, subtitle → short description, description → full description."
              checked={options.text}
              onChange={(value) => setOption("text", value)}
            />
            <OptionRow
              id="transfer-phone"
              label="Phone screenshots"
              hint="From the largest iPhone size you uploaded. Replaces the current ones."
              checked={options.phone}
              onChange={(value) => setOption("phone", value)}
            />
            <OptionRow
              id="transfer-tablet"
              label="Tablet screenshots"
              hint="iPad images for both 7″ and 10″, padded to 9:16 without cropping."
              checked={options.tablet}
              onChange={(value) => setOption("tablet", value)}
            />
            <OptionRow
              id="transfer-icon"
              label="App icon"
              hint="512×512, for the default language only."
              checked={options.icon}
              onChange={(value) => setOption("icon", value)}
            />
          </div>
        )}

        {phase === "loading" && (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <IconLoader2 className="size-4 animate-spin" />
            {loadingLabel}
          </div>
        )}

        {phase === "review" && (
          <div className="min-w-0 space-y-4 py-1">
            {(firstPhone || firstTablet || iconUrl) && (
              <div className="flex flex-wrap gap-4">
                {firstPhone && (
                  <ImagePreview
                    key={options.phoneFit}
                    url={firstPhone.phoneUrls[0]}
                    kind="phone"
                    phoneFit={options.phoneFit}
                    label="Phone"
                  />
                )}
                {firstTablet && (
                  <ImagePreview
                    url={firstTablet.tabletUrls[0]}
                    kind="tablet"
                    phoneFit="original"
                    label="Tablet"
                  />
                )}
                {iconUrl && (
                  <ImagePreview
                    url={iconUrl}
                    kind="icon"
                    phoneFit="original"
                    label="Icon"
                  />
                )}
              </div>
            )}

            {firstPhone && (
              <OptionRow
                id="transfer-fit"
                label="Pad phone screenshots to 9:16"
                hint="Off keeps the iPhone ratio, which Google Play accepts. On adds side margins so the app can be featured."
                checked={options.phoneFit === "9:16"}
                onChange={(value) => {
                  const phoneFit = value ? "9:16" : "original";
                  setOption("phoneFit", phoneFit);
                  if (source) skipTransferred(source, { ...options, phoneFit });
                }}
              />
            )}

            <div className="max-h-72 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border/60">
              {plan.map((item) => (
                <div
                  key={item.appleLocale}
                  className="flex items-start gap-3 px-3 py-2 text-xs"
                >
                  <Switch
                    aria-label={`Include ${item.appleLocale}`}
                    checked={!item.blocked && !excluded.has(item.language)}
                    disabled={Boolean(item.blocked)}
                    onCheckedChange={(value) => toggleLanguage(item.language, value)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {item.appleLocale}
                      {item.language && ` → ${item.language}`}
                    </p>
                    {item.blocked ? (
                      <p className="text-muted-foreground">Skipped: {item.blocked}</p>
                    ) : (
                      <>
                        {transferred.has(item.language) && (
                          <p className="text-green-600 dark:text-green-400">
                            Already transferred
                          </p>
                        )}
                        {item.listing && (
                          <p className="truncate text-muted-foreground">
                            {item.listing.title} — {item.listing.shortDescription}
                          </p>
                        )}
                        {item.warnings.map((warning) => (
                          <p
                            key={warning}
                            className="text-orange-700 dark:text-orange-300"
                          >
                            {warning}
                          </p>
                        ))}
                      </>
                    )}
                  </div>
                  {!item.blocked && (
                    <p className="shrink-0 text-right tabular-nums text-muted-foreground">
                      {item.phoneUrls.length} phone
                      <br />
                      {item.tabletUrls.length} tablet
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1 text-xs text-muted-foreground">
              {overwriteCount > 0 && (
                <p>
                  {overwriteCount} language(s) already have text on Google Play.
                  It will be replaced.
                </p>
              )}
              {missesDefault && (
                <p className="text-orange-700 dark:text-orange-300">
                  The default language ({detail.defaultLanguage}) is not
                  included. Google Play needs it filled before you can publish.
                </p>
              )}
              <p>
                Saved languages are sent for review right away where Google
                Play allows it.
              </p>
              <p>
                Languages with 0 images show the default language&apos;s images.
                The 1024×500 feature graphic has no App Store equivalent; add it
                in Play Console.
              </p>
            </div>
          </div>
        )}

        {(phase === "uploading" || phase === "done") && (
          <div className="min-w-0 space-y-3">
            <ImportProgressPanel
              phase={phase === "uploading" ? "importing" : "done"}
              items={items}
              importingLabel="Saving to Google Play…"
              doneLabel="Transfer finished"
              savingStatusLabel="Uploading…"
              batchStartedAt={batchStartedAt}
              batchElapsedMs={batchElapsedMs}
            />
            <p className="text-xs text-muted-foreground">
              {phase === "uploading"
                ? "Keep this tab open. If it is interrupted, saved languages stay saved and are skipped next time."
                : unfinished.length > 0
                  ? "Saved languages are done. Retry continues with the rest."
                  : "Everything is saved. Changes can take a few hours to appear."}
            </p>
            {phase === "done" && needsManualReview && (
              <p className="text-xs text-orange-700 dark:text-orange-300">
                Google Play does not let this app send changes automatically:
                open Publishing overview in Play Console and send them for
                review.
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {phase === "setup" && (
            <>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => void handleLoad()}
                disabled={!sourceAppId || nothingSelected}
              >
                <IconBrandApple className="size-4" />
                Preview
              </Button>
            </>
          )}
          {phase === "review" && (
            <>
              <Button variant="outline" onClick={reset}>
                Back
              </Button>
              <Button
                onClick={handleStart}
                disabled={selected.length === 0}
              >
                Save {selected.length} language(s) to Google Play
              </Button>
            </>
          )}
          {phase === "uploading" && (
            <Button
              variant="outline"
              onClick={() => {
                stopRequested.current = true;
                toast.info("Stopping after the current language.");
              }}
            >
              Stop
            </Button>
          )}
          {phase === "done" && (
            <>
              {unfinished.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => void runUpload(unfinished)}
                >
                  Retry {unfinished.length} language(s)
                </Button>
              )}
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
