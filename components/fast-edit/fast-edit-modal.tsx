"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  IconArrowLeft,
  IconArrowRight,
  IconBrush,
  IconLoader2,
  IconRefresh,
  IconSparkles,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import {
  renderPaintLayer,
  ScreenshotPainter,
  type PaintStroke,
} from "@/components/fast-edit/screenshot-painter";
import {
  ImportProgressPanel,
  type ImportProgressItem,
} from "@/components/import/import-progress-panel";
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
import type {
  FastEditSet,
  FastEditStore,
  FastEditTarget,
} from "@/lib/screenshots/fast-edit";
import {
  generateAiLayer,
  getWiroProvider,
  loadImage,
  toLayer,
  type ScreenshotLayer,
} from "@/lib/screenshots/fast-edit-layer";
import { cn } from "@/lib/utils";

/** This many failures in a row mean the cause is not the locale itself. */
const MAX_CONSECUTIVE_FAILURES = 3;

type Mode = "manual" | "ai";
type Phase =
  | "mode"
  | "pick"
  | "edit"
  | "prompt"
  | "preview"
  | "saving"
  | "done";

interface Selection {
  setId: string;
  setLabel: string;
  index: number;
  totalInSet: number;
  imageUrl: string;
  width: number;
  height: number;
}

interface Preview {
  targets: FastEditTarget[];
  missing: string[];
}

/** One language's new look. Paint is ready at once, AI images arrive in turn. */
type LayerState =
  | { status: "pending" | "queued" | "running" }
  | { status: "error"; error: string }
  | { status: "done"; layer: ScreenshotLayer };

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** The store image with its new layer on top, exactly as it will be saved. */
function PaintedImage({
  target,
  layerUrl,
  className,
}: {
  target: FastEditTarget;
  layerUrl: string | undefined;
  className: string;
}) {
  return (
    <span className="relative inline-block align-top">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={target.image.url}
        alt={`${target.locale} preview`}
        className={cn("block", className)}
      />
      {layerUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={layerUrl} alt="" className="absolute inset-0 size-full" />
      )}
    </span>
  );
}

function PreviewZoom({
  targets,
  index,
  layerUrl,
  onIndexChange,
  onClose,
}: {
  targets: FastEditTarget[];
  index: number;
  layerUrl: string | undefined;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const [enlarged, setEnlarged] = useState(false);
  const target = targets[index];

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const step =
        event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (step && targets[index + step]) onIndexChange(index + step);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [targets, index, onIndexChange]);

  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-black/95 text-white">
      <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
        <span>
          {target.locale}{" "}
          <span className="text-white/50">
            {index + 1} / {targets.length} · click the image to zoom
          </span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close preview"
          className="text-white hover:bg-white/10 hover:text-white"
          onClick={onClose}
        >
          <IconX className="size-5" />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 overflow-auto [container-type:size]">
        <button
          type="button"
          aria-label={enlarged ? "Zoom out" : "Zoom in"}
          className={cn(
            "m-auto shrink-0",
            enlarged ? "cursor-zoom-out" : "cursor-zoom-in"
          )}
          onClick={() => setEnlarged((value) => !value)}
        >
          <PaintedImage
            target={target}
            layerUrl={layerUrl}
            className={
              enlarged
                ? "h-[250cqh] w-auto max-w-none"
                : "max-h-[100cqh] max-w-[100cqw]"
            }
          />
        </button>
      </div>
      <div className="flex justify-center gap-2 py-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-white hover:bg-white/10 hover:text-white"
          disabled={index === 0}
          onClick={() => onIndexChange(index - 1)}
        >
          <IconArrowLeft className="size-4" />
          Previous
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-white hover:bg-white/10 hover:text-white"
          disabled={index === targets.length - 1}
          onClick={() => onIndexChange(index + 1)}
        >
          Next
          <IconArrowRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

interface FastEditModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: FastEditStore;
  onSaved?: () => void;
}

/** Edit one screenshot by brush or by AI prompt, the same way in every locale. */
export function FastEditModal({
  open,
  onOpenChange,
  store,
  onSaved,
}: FastEditModalProps) {
  const [phase, setPhase] = useState<Phase>("mode");
  const [mode, setMode] = useState<Mode>("manual");
  const [sets, setSets] = useState<FastEditSet[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  /** Key of the image being opened, or "preview" while locales load. */
  const [busy, setBusy] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [strokes, setStrokes] = useState<PaintStroke[]>([]);
  const [prompt, setPrompt] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [layers, setLayers] = useState<Record<string, LayerState>>({});
  const [generating, setGenerating] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRequested = useRef(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [zoomed, setZoomed] = useState<number | null>(null);
  const [items, setItems] = useState<ImportProgressItem[]>([]);
  const [batchStartedAt, setBatchStartedAt] = useState<number | undefined>();
  const [batchElapsedMs, setBatchElapsedMs] = useState<number | undefined>();
  const [needsManualReview, setNeedsManualReview] = useState(false);
  /** Bumped on close and on back, so work still running then is dropped. */
  const session = useRef(0);

  // The parent rebuilds `store` on every render; only opening should reload.
  const storeRef = useRef(store);
  useEffect(() => {
    storeRef.current = store;
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    storeRef.current
      .loadSourceSets()
      .then((result) => {
        if (!cancelled) setSets(result);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(errorMessage(error, "Failed to load screenshots."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, loadAttempt]);

  const selected =
    preview?.targets.filter(
      (target) =>
        !excluded.has(target.locale) &&
        layers[target.locale]?.status === "done"
    ) ?? [];
  const notGenerated =
    preview?.targets.filter(
      (target) =>
        !excluded.has(target.locale) &&
        layers[target.locale]?.status !== "done"
    ) ?? [];
  const unfinished = selected.filter((target) =>
    items.some((item) => item.locale === target.locale && item.status !== "done")
  );
  const position = selection
    ? `${selection.setLabel} · #${selection.index + 1}`
    : "";

  const closeZoom = useCallback(() => setZoomed(null), []);

  function layerUrl(locale: string): string | undefined {
    const state = layers[locale];
    return state?.status === "done" ? state.layer.url : undefined;
  }

  function clearPreview() {
    session.current++;
    // Painted languages share one layer.
    const urls = Object.keys(layers).flatMap((locale) => layerUrl(locale) ?? []);
    for (const url of new Set(urls)) URL.revokeObjectURL(url);
    setLayers({});
    setGenerating(false);
    setStopping(false);
    setPreview(null);
    setExcluded(new Set());
    setZoomed(null);
  }

  function clearSelection() {
    if (selection) URL.revokeObjectURL(selection.imageUrl);
    setSelection(null);
    setStrokes([]);
  }

  function confirmDiscard() {
    const hasWork =
      mode === "ai"
        ? prompt.trim() !== "" || preview !== null
        : strokes.length > 0;
    return (
      !hasWork || phase === "done" || window.confirm("Discard your edit?")
    );
  }

  function handleOpenChange(next: boolean) {
    if (next || phase === "saving" || !confirmDiscard()) return;
    clearPreview();
    clearSelection();
    setPrompt("");
    setPhase("mode");
    setSets(null);
    setLoadError(null);
    setBusy(null);
    setItems([]);
    setBatchStartedAt(undefined);
    setBatchElapsedMs(undefined);
    setNeedsManualReview(false);
    onOpenChange(false);
  }

  async function handlePick(set: FastEditSet, index: number) {
    const image = set.images[index];
    const current = session.current;
    setBusy(image.key);
    try {
      const imageUrl = URL.createObjectURL(await store.downloadImage(image.url));
      const loaded = await loadImage(imageUrl);
      if (current !== session.current) {
        URL.revokeObjectURL(imageUrl);
        return;
      }
      setSelection({
        setId: set.id,
        setLabel: set.label,
        index,
        totalInSet: set.images.length,
        imageUrl,
        width: loaded.naturalWidth,
        height: loaded.naturalHeight,
      });
      setPhase(mode === "ai" ? "prompt" : "edit");
    } catch (error) {
      if (current === session.current) {
        toast.error(errorMessage(error, "Could not open the screenshot."));
      }
    }
    if (current === session.current) setBusy(null);
  }

  async function handlePreview() {
    if (!selection) return;
    const current = session.current;
    setBusy("preview");
    try {
      const paint = await renderPaintLayer(
        strokes,
        selection.width,
        selection.height
      );
      const found = await store.loadTargets(selection.setId, selection.index);
      const layer = await toLayer(paint);
      if (current !== session.current) {
        URL.revokeObjectURL(layer.url);
        return;
      }
      setPreview(found);
      const done: LayerState = { status: "done", layer };
      setLayers(
        Object.fromEntries(found.targets.map(({ locale }) => [locale, done]))
      );
      setPhase("preview");
    } catch (error) {
      if (current === session.current) {
        toast.error(errorMessage(error, "Could not load the other languages."));
      }
    }
    if (current === session.current) setBusy(null);
  }

  /** Generates one language after the other, the source language first. */
  async function runGeneration(targets: FastEditTarget[]) {
    const provider = getWiroProvider();
    if (!selection || !provider) {
      toast.error("Set up Wiro AI and an image model in Settings first.");
      return;
    }
    const current = session.current;
    const update = (locale: string, state: LayerState) =>
      setLayers((prev) => ({ ...prev, [locale]: state }));

    stopRequested.current = false;
    setStopping(false);
    setGenerating(true);
    setLayers((prev) => {
      const next = { ...prev };
      for (const { locale } of targets) {
        if (next[locale]?.status !== "done") next[locale] = { status: "queued" };
      }
      return next;
    });
    let consecutiveFailures = 0;

    for (const target of targets) {
      if (stopRequested.current) break;
      const { locale } = target;
      const previous = layers[locale];
      update(locale, { status: "running" });
      try {
        const layer = await generateAiLayer(provider, target, {
          prompt: prompt.trim(),
          setId: selection.setId,
          setLabel: selection.setLabel,
          index: selection.index,
          totalInSet: selection.totalInSet,
        });
        if (current !== session.current) {
          URL.revokeObjectURL(layer.url);
          return;
        }
        if (previous?.status === "done") URL.revokeObjectURL(previous.layer.url);
        update(locale, { status: "done", layer });
        consecutiveFailures = 0;
      } catch (error) {
        if (current !== session.current) return;
        const message = errorMessage(error, "Generation failed.");
        if (previous?.status === "done") {
          // A failed second try must not cost the image that worked.
          update(locale, previous);
          toast.error(`${locale}: ${message}`);
        } else {
          update(locale, { status: "error", error: message });
        }
        if (++consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          toast.error("Stopped after several failures in a row.");
          break;
        }
      }
    }
    // Whatever a stop left in the queue was not generated.
    setLayers((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([locale, state]): [string, LayerState] => [
          locale,
          state.status === "queued" ? { status: "pending" } : state,
        ])
      )
    );
    setGenerating(false);
    setStopping(false);
  }

  /** Tries the prompt on one language, so a bad prompt costs a single run. */
  async function handleGenerateExample() {
    if (!selection) return;
    const current = session.current;
    setBusy("preview");
    let found: Preview;
    try {
      found = await store.loadTargets(selection.setId, selection.index);
    } catch (error) {
      if (current === session.current) {
        toast.error(errorMessage(error, "Could not load the other languages."));
        setBusy(null);
      }
      return;
    }
    if (current !== session.current) return;
    setBusy(null);
    setPreview(found);
    setPhase("preview");
    await runGeneration(found.targets.slice(0, 1));
  }

  function updateItem(locale: string, patch: Partial<ImportProgressItem>) {
    setItems((prev) =>
      prev.map((item) => (item.locale === locale ? { ...item, ...patch } : item))
    );
  }

  async function handleSave(targets: FastEditTarget[]) {
    if (!preview || !selection) return;
    const { index } = selection;
    const startedAt = Date.now();
    // After our first save, a review in progress is our own.
    let replaceReview = items.some((item) => item.status === "done");

    setItems((prev) => [
      ...prev.filter((item) => item.status === "done"),
      ...targets.map((target) => ({
        locale: target.locale,
        status: "pending" as const,
        detail: "Waiting",
      })),
    ]);
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("saving");

    const queue = [...targets];
    let saved = 0;
    let failed = 0;
    let consecutiveFailures = 0;
    let stopped = false;

    const saveTarget = async (target: FastEditTarget) => {
      const state = layers[target.locale];
      if (state?.status !== "done") throw new Error("No image to save.");
      const overlayBase64 = state.layer.base64;
      let result = await store.replace(
        target,
        index,
        overlayBase64,
        replaceReview
      );
      if ("reviewInProgress" in result) {
        replaceReview = window.confirm(
          `${store.name} is already reviewing changes for this app. Cancel that review and send those changes again together with these?`
        );
        if (!replaceReview) {
          stopped = true;
          throw new Error("Stopped: earlier changes are still in review.");
        }
        result = await store.replace(target, index, overlayBase64, true);
      }
      if ("reviewInProgress" in result) {
        throw new Error("Earlier changes are still in review.");
      }
      return result;
    };

    const worker = async () => {
      for (let target = queue.shift(); target; target = queue.shift()) {
        const { locale } = target;
        if (stopped) {
          updateItem(locale, { status: "skipped", detail: "Not started" });
          continue;
        }
        const itemStartedAt = Date.now();
        updateItem(locale, {
          status: "saving",
          startedAt: itemStartedAt,
          detail: "Replacing…",
        });
        try {
          const result = await saveTarget(target);
          if (result.needsManualReview) setNeedsManualReview(true);
          replaceReview = true;
          consecutiveFailures = 0;
          saved++;
          updateItem(locale, {
            status: "done",
            elapsedMs: Date.now() - itemStartedAt,
            detail: "Replaced",
          });
        } catch (error) {
          failed++;
          if (++consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) stopped = true;
          updateItem(locale, {
            status: "error",
            elapsedMs: Date.now() - itemStartedAt,
            error: errorMessage(error, "Failed to replace."),
          });
        }
      }
    };
    await Promise.all(Array.from({ length: store.concurrency }, worker));

    setBatchElapsedMs(Date.now() - startedAt);
    setPhase("done");
    if (failed === 0) toast.success(`Screenshots replaced on ${store.name}.`);
    else toast.warning("Some languages could not be saved.");
    if (saved > 0) onSaved?.();
  }

  const isWide = ["pick", "edit", "prompt", "preview"].includes(phase);
  const wiro = open && mode === "ai" ? getWiroProvider() : null;
  const description = {
    mode: "Choose how you want to edit the screenshot.",
    pick: `Pick a screenshot from ${store.sourceLocale || "the main language"}. Your edit is repeated on the same screenshot in every language.`,
    edit: `${position} · ${store.sourceLocale}. Nothing is sent to ${store.name} yet.`,
    prompt: `${position} · ${store.sourceLocale}. Nothing is sent to ${store.name} yet.`,
    preview:
      mode === "ai" && notGenerated.length > 0
        ? "Check the example. Generate all if the prompt is right, or go back and change it."
        : `${position} in every language. Click an image to enlarge it, then approve.`,
    saving: `Replacing ${position} on ${store.name}. Keep this window open.`,
    done: position,
  }[phase];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          "flex max-h-[94vh] flex-col overflow-hidden",
          isWide ? "h-[94vh] sm:max-w-[min(96vw,1400px)]" : "sm:max-w-2xl"
        )}
        showCloseButton={phase !== "saving" && zoomed === null}
        onInteractOutside={(event) => {
          if (phase !== "pick" && phase !== "mode") event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (zoomed === null) return;
          event.preventDefault();
          closeZoom();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IconBrush className="size-4 text-muted-foreground" />
            Fast Edit Screenshot
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {phase === "mode" && (
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                {
                  value: "manual",
                  label: "Manual",
                  hint: "Paint over the screenshot with a brush.",
                  Icon: IconBrush,
                },
                {
                  value: "ai",
                  label: "AI",
                  hint: "Describe the change; Wiro AI edits every language in turn.",
                  Icon: IconSparkles,
                },
              ] as const
            ).map(({ value, label, hint, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setMode(value);
                  setPhase("pick");
                }}
                className="space-y-2 rounded-lg border border-border/60 bg-muted/10 p-5 text-left transition hover:border-foreground/40 hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Icon className="size-6 text-muted-foreground" />
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">
                  {hint}
                </span>
              </button>
            ))}
          </div>
        )}

        {phase === "pick" && (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto">
            {loadError ? (
              <div className="space-y-3 py-12 text-center">
                <p className="text-sm text-destructive">{loadError}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setLoadError(null);
                    setLoadAttempt((value) => value + 1);
                  }}
                >
                  Try again
                </Button>
              </div>
            ) : !sets ? (
              <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                <IconLoader2 className="size-4 animate-spin" />
                Loading screenshots…
              </p>
            ) : sets.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {store.sourceLocale || "This app"} has no screenshots on{" "}
                {store.name}.
              </p>
            ) : (
              sets.map((set) => (
                <section key={set.id} className="space-y-2">
                  <h3 className="text-sm font-medium">{set.label}</h3>
                  <div className="flex gap-3 overflow-x-auto pb-2">
                    {set.images.map((image, index) => (
                      <button
                        key={`${index}-${image.key}`}
                        type="button"
                        aria-label={`Edit ${set.label} screenshot ${index + 1}`}
                        disabled={busy !== null}
                        onClick={() => void handlePick(set, index)}
                        className="relative shrink-0 overflow-hidden rounded-lg border border-border/60 bg-muted/20 transition hover:border-foreground/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={image.url}
                          alt=""
                          className="h-80 w-auto min-w-24 object-contain"
                        />
                        <span className="absolute top-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white">
                          {index + 1}
                        </span>
                        {busy === image.key && (
                          <span className="absolute inset-0 flex items-center justify-center bg-background/60">
                            <IconLoader2 className="size-5 animate-spin" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        )}

        {phase === "edit" && selection && (
          <div
            className="flex min-h-0 flex-1 flex-col"
            // The preview is built from these strokes; freeze them meanwhile.
            inert={busy !== null}
          >
            <ScreenshotPainter
              imageUrl={selection.imageUrl}
              width={selection.width}
              height={selection.height}
              strokes={strokes}
              onChange={setStrokes}
            />
          </div>
        )}

        {phase === "prompt" && selection && (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto sm:flex-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={selection.imageUrl}
              alt="Selected screenshot"
              className="max-h-[40vh] max-w-full self-center rounded-lg border border-border/60 object-contain sm:max-h-full sm:max-w-[50%]"
            />
            <div className="flex-1 space-y-2">
              <Label htmlFor="fast-edit-prompt">Prompt</Label>
              <Textarea
                id="fast-edit-prompt"
                autoFocus
                value={prompt}
                disabled={busy !== null}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="For example: Make the background dark blue and add snowflakes."
                className="min-h-40"
              />
              <p className="text-xs text-muted-foreground">
                One example is generated first. If you like it, the same prompt
                is then run on each other language&apos;s own screenshot, one
                after the other. Each image is a separate Wiro run.
              </p>
              {wiro ? (
                <p className="text-xs text-muted-foreground">
                  Wiro model: <span className="font-mono">{wiro.model}</span>
                </p>
              ) : (
                <p className="text-xs text-destructive">
                  Verify Wiro AI and pick an image model in{" "}
                  <Link
                    href="/settings"
                    className="underline underline-offset-2"
                  >
                    Settings
                  </Link>{" "}
                  first.
                </p>
              )}
            </div>
          </div>
        )}

        {phase === "preview" && preview && (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
            {preview.missing.length > 0 && (
              <p className="rounded-lg border border-orange-500/30 bg-orange-500/5 px-3 py-2 text-xs text-orange-700 dark:text-orange-300">
                No screenshot of their own at {position}, so left as they are:{" "}
                {preview.missing.join(", ")}
              </p>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4">
              {preview.targets.map((target, index) => {
                const included = !excluded.has(target.locale);
                const state: LayerState = layers[target.locale] ?? {
                  status: "pending",
                };
                return (
                  <figure key={target.locale} className="space-y-2 text-center">
                    <button
                      type="button"
                      aria-label={`Enlarge ${target.locale}`}
                      onClick={() => setZoomed(index)}
                      className={cn(
                        "relative cursor-zoom-in overflow-hidden rounded-lg border border-border/60 transition hover:border-foreground/40",
                        !included && "opacity-30"
                      )}
                    >
                      <PaintedImage
                        target={target}
                        layerUrl={layerUrl(target.locale)}
                        className="max-h-72 min-h-20 max-w-full"
                      />
                      {state.status !== "done" && (
                        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/75 p-2 text-xs">
                          {state.status === "running" && (
                            <IconLoader2 className="size-5 animate-spin" />
                          )}
                          {state.status === "running"
                            ? "Generating…"
                            : state.status === "error"
                              ? "Failed"
                              : state.status === "queued" && !stopping
                                ? "Waiting"
                                : "Not generated"}
                        </span>
                      )}
                    </button>
                    <figcaption>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={included}
                          className="accent-foreground"
                          onChange={() =>
                            setExcluded((prev) => {
                              const next = new Set(prev);
                              if (!next.delete(target.locale)) {
                                next.add(target.locale);
                              }
                              return next;
                            })
                          }
                        />
                        {target.locale}
                      </label>
                      {state.status === "error" && (
                        <p className="text-[11px] break-words text-destructive">
                          {state.error}
                        </p>
                      )}
                      {mode === "ai" && !generating && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="mx-auto flex"
                          onClick={() => void runGeneration([target])}
                        >
                          <IconRefresh className="size-3.5" />
                          {state.status === "done" ? "Regenerate" : "Generate"}
                        </Button>
                      )}
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </div>
        )}

        {(phase === "saving" || phase === "done") && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            <ImportProgressPanel
              phase={phase === "saving" ? "importing" : "done"}
              items={items}
              importingLabel={`Replacing on ${store.name}…`}
              doneLabel="Fast Edit finished"
              savedLabel="replaced"
              savingStatusLabel="Replacing…"
              batchStartedAt={batchStartedAt}
              batchElapsedMs={batchElapsedMs}
            />
            {needsManualReview && (
              <p className="rounded-lg border border-orange-500/30 bg-orange-500/5 px-3 py-2 text-xs text-orange-700 dark:text-orange-300">
                Google Play does not send this app&apos;s changes for review on
                its own. Open Play Console → Publishing overview and send them.
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {phase === "pick" && (
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => setPhase("mode")}
            >
              Back
            </Button>
          )}
          {phase === "prompt" && (
            <>
              <Button
                variant="outline"
                disabled={busy !== null}
                onClick={() => {
                  clearSelection();
                  setPhase("pick");
                }}
              >
                Back
              </Button>
              <Button
                disabled={!prompt.trim() || !wiro || busy !== null}
                onClick={() => void handleGenerateExample()}
              >
                {busy ? (
                  <IconLoader2 className="size-4 animate-spin" />
                ) : (
                  <IconSparkles className="size-4" />
                )}
                {busy ? "Loading every language…" : "Generate example"}
              </Button>
            </>
          )}
          {phase === "edit" && (
            <>
              <Button
                variant="outline"
                disabled={busy !== null}
                onClick={() => {
                  if (!confirmDiscard()) return;
                  clearSelection();
                  setPhase("pick");
                }}
              >
                Back
              </Button>
              <Button
                disabled={strokes.length === 0 || busy !== null}
                onClick={() => void handlePreview()}
              >
                {busy && <IconLoader2 className="size-4 animate-spin" />}
                {busy ? "Loading every language…" : "Save and preview"}
              </Button>
            </>
          )}
          {phase === "preview" && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  if (
                    mode === "ai" &&
                    // Going back after the example is the normal way to retry.
                    selected.length > 1 &&
                    !window.confirm("Discard the generated images?")
                  ) {
                    return;
                  }
                  clearPreview();
                  setPhase(mode === "ai" ? "prompt" : "edit");
                }}
              >
                {mode === "ai" ? "Back to prompt" : "Back to editing"}
              </Button>
              {generating && (
                <Button
                  variant="outline"
                  disabled={stopping}
                  onClick={() => {
                    stopRequested.current = true;
                    setStopping(true);
                  }}
                >
                  {stopping ? "Stopping after this one…" : "Stop"}
                </Button>
              )}
              {mode === "ai" && !generating && notGenerated.length > 0 && (
                <Button onClick={() => void runGeneration(notGenerated)}>
                  <IconSparkles className="size-4" />
                  Generate all ({notGenerated.length} left)
                </Button>
              )}
              <Button
                variant={notGenerated.length > 0 ? "outline" : "default"}
                disabled={selected.length === 0 || generating}
                onClick={() => void handleSave(selected)}
              >
                Approve and replace in {selected.length} language(s)
              </Button>
            </>
          )}
          {phase === "done" && (
            <>
              {unfinished.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => void handleSave(unfinished)}
                >
                  Retry {unfinished.length} language(s)
                </Button>
              )}
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            </>
          )}
        </DialogFooter>

        {phase === "preview" && preview && zoomed !== null && (
          <PreviewZoom
            targets={preview.targets}
            index={zoomed}
            layerUrl={layerUrl(preview.targets[zoomed].locale)}
            onIndexChange={setZoomed}
            onClose={closeZoom}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
