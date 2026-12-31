"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  IconArrowLeft,
  IconBrandAndroid,
  IconBrandApple,
  IconBrush,
  IconDeviceFloppy,
  IconLoader2,
  IconRotate,
  IconTrophy,
  IconWorld,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { FastEditModal } from "@/components/fast-edit/fast-edit-modal";
import { AchievementsTransferModal } from "@/components/import/achievements-transfer-modal";
import { AppStoreTransferModal } from "@/components/import/app-store-transfer-modal";
import { cn } from "@/lib/utils";
import { PLAY_LISTING_LIMITS } from "@/lib/google-play/listing-limits";
import {
  fetchPlayStoreDetailFromApi,
  savePlayStoreListingFromApi,
} from "@/lib/credentials";
import { getGooglePlaySettings } from "@/lib/google-play/settings";
import { createPlayFastEditStore } from "@/lib/screenshots/fast-edit";
import type {
  PlayStoreDetail,
  PlayStoreListing,
  PlayStoreListingSavePayload,
} from "@/lib/google-play/types";

interface ListingFormValues {
  title: string;
  shortDescription: string;
  fullDescription: string;
  video: string;
}

function toFormValues(listing: PlayStoreListing): ListingFormValues {
  return {
    title: listing.title,
    shortDescription: listing.shortDescription,
    fullDescription: listing.fullDescription,
    video: listing.video ?? "",
  };
}

function pickDefaultLanguage(detail: PlayStoreDetail): string {
  const defaultKey = detail.defaultLanguage.toLowerCase();
  const exact = detail.listings.find(
    (l) => l.language.toLowerCase() === defaultKey
  );
  if (exact) return exact.language;
  return detail.listings[0]?.language ?? detail.defaultLanguage;
}

function LocaleBadge({
  locale,
  isActive,
  isDefault,
  isDirty,
  onClick,
}: {
  locale: string;
  isActive: boolean;
  isDefault: boolean;
  isDirty: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all",
        isActive
          ? "border-foreground bg-foreground text-background shadow-sm"
          : "border-border/70 bg-background text-muted-foreground hover:border-foreground/25 hover:bg-muted/50 hover:text-foreground",
        isDirty &&
          !isActive &&
          "border-amber-500/50 text-amber-700 dark:text-amber-400"
      )}
    >
      {locale}
      {isDefault && (
        <span className="rounded bg-background/20 px-1 text-[9px] uppercase tracking-wide">
          default
        </span>
      )}
      {isDirty && !isActive && (
        <span className="size-1.5 rounded-full bg-amber-500" />
      )}
    </button>
  );
}

function EditableField({
  label,
  hint,
  value,
  onChange,
  multiline = false,
  maxLength,
  rows = 6,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  maxLength?: number;
  rows?: number;
}) {
  const InputComponent = multiline ? Textarea : Input;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label className="text-xs text-muted-foreground">{label}</Label>
        {maxLength !== undefined && (
          <span className="text-[10px] tabular-nums text-muted-foreground">
            {value.length}/{maxLength}
          </span>
        )}
      </div>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      <InputComponent
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        rows={multiline ? rows : undefined}
        className={cn(
          "bg-background text-sm",
          multiline && "min-h-[120px] resize-y leading-relaxed"
        )}
      />
    </div>
  );
}

function PlayListingEditor({
  packageName,
  listing,
  onSaved,
  onDirtyChange,
}: {
  packageName: string;
  listing: PlayStoreListing;
  onSaved: (updated: PlayStoreListing) => void;
  onDirtyChange: (language: string, dirty: boolean) => void;
}) {
  const [form, setForm] = useState<ListingFormValues>(() => toFormValues(listing));
  const [snapshot, setSnapshot] = useState<ListingFormValues>(() =>
    toFormValues(listing)
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next = toFormValues(listing);
    setForm(next);
    setSnapshot(next);
  }, [listing]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(snapshot),
    [form, snapshot]
  );

  useEffect(() => {
    onDirtyChange(listing.language, isDirty);
  }, [isDirty, listing.language, onDirtyChange]);

  function updateField(field: keyof ListingFormValues, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function handleReset() {
    setForm(snapshot);
  }

  async function handleSave() {
    if (!getGooglePlaySettings()) {
      toast.error("Google Play credentials not found. Check Settings.");
      return;
    }

    setSaving(true);
    try {
      const payload: PlayStoreListingSavePayload = {
        language: listing.language,
        title: form.title.trim(),
        shortDescription: form.shortDescription.trim(),
        fullDescription: form.fullDescription.trim(),
        video: form.video.trim() || undefined,
      };

      const result = await savePlayStoreListingFromApi(packageName, payload);
      const next = toFormValues(result.listing);
      setForm(next);
      setSnapshot(next);
      onSaved(result.listing);
      toast.success(`${listing.language} store listing saved to Google Play.`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save listing."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border-border/60 shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-sm font-medium">{listing.language}</CardTitle>
            <CardDescription>
              Google Play store listing for this language
            </CardDescription>
          </div>
          {isDirty && (
            <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
              Unsaved changes
            </span>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <EditableField
          label="App title"
          value={form.title}
          onChange={(value) => updateField("title", value)}
          maxLength={PLAY_LISTING_LIMITS.title}
        />
        <EditableField
          label="Short description"
          hint="Shown in search results and at the top of your store listing."
          value={form.shortDescription}
          onChange={(value) => updateField("shortDescription", value)}
          maxLength={PLAY_LISTING_LIMITS.shortDescription}
        />
        <EditableField
          label="Full description"
          hint="Use blank lines for paragraphs."
          value={form.fullDescription}
          onChange={(value) => updateField("fullDescription", value)}
          multiline
          rows={12}
          maxLength={PLAY_LISTING_LIMITS.fullDescription}
        />
        <EditableField
          label="Promo video (YouTube URL)"
          value={form.video}
          onChange={(value) => updateField("video", value)}
        />
      </CardContent>

      <CardFooter className="flex flex-col gap-2 border-t border-border/60 bg-muted/10 px-6 py-4 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={handleReset}
          disabled={!isDirty || saving}
        >
          <IconRotate className="size-4" />
          Reset
        </Button>
        <Button type="button" onClick={handleSave} disabled={!isDirty || saving}>
          {saving ? (
            <IconLoader2 className="size-4 animate-spin" />
          ) : (
            <IconDeviceFloppy className="size-4" />
          )}
          Save to Google Play
        </Button>
      </CardFooter>
    </Card>
  );
}

interface AndroidDetailViewProps {
  packageName: string;
  appName: string;
}

export function AndroidDetailView({
  packageName,
  appName,
}: AndroidDetailViewProps) {
  const [detail, setDetail] = useState<PlayStoreDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState("");
  const [dirtyLocales, setDirtyLocales] = useState<Set<string>>(new Set());
  const [transferOpen, setTransferOpen] = useState(false);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [fastEditOpen, setFastEditOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!getGooglePlaySettings()) {
      throw new Error("Connect Google Play in Settings first.");
    }
    const result = await fetchPlayStoreDetailFromApi(packageName);
    return result.detail;
  }, [packageName]);

  const applyDetail = useCallback((next: PlayStoreDetail) => {
    setDetail(next);
    setSelectedLanguage(pickDefaultLanguage(next));
    setDirtyLocales(new Set());
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    loadDetail()
      .then((next) => {
        if (cancelled) return;
        applyDetail(next);
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load store listing.";
        setError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [loadDetail, applyDetail]);

  const handleDirtyChange = useCallback((language: string, dirty: boolean) => {
    setDirtyLocales((prev) => {
      const currentlyDirty = prev.has(language);
      if (dirty === currentlyDirty) return prev;
      const next = new Set(prev);
      if (dirty) next.add(language);
      else next.delete(language);
      return next;
    });
  }, []);

  const handleListingSaved = useCallback((updated: PlayStoreListing) => {
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            listings: prev.listings.map((item) =>
              item.language === updated.language ? updated : item
            ),
          }
        : prev
    );
    setDirtyLocales((prev) => {
      if (!prev.has(updated.language)) return prev;
      const next = new Set(prev);
      next.delete(updated.language);
      return next;
    });
  }, []);

  const activeListing = useMemo(
    () => detail?.listings.find((item) => item.language === selectedLanguage),
    [detail?.listings, selectedLanguage]
  );

  function handleLocaleSelect(locale: string) {
    if (
      selectedLanguage &&
      dirtyLocales.has(selectedLanguage) &&
      locale !== selectedLanguage
    ) {
      const confirmed = window.confirm(
        "You have unsaved changes for this locale. Switch anyway?"
      );
      if (!confirmed) return;
    }
    setSelectedLanguage(locale);
  }

  if (loading) {
    return (
      <div className="space-y-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-6 text-center">
        <p className="text-sm text-destructive">{error}</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setError(null);
            loadDetail()
              .then(applyDetail)
              .catch((err) => {
                const message =
                  err instanceof Error ? err.message : "Failed to load.";
                setError(message);
              })
              .finally(() => setLoading(false));
          }}
          className="mt-3 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!detail) return null;

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/apps"
          className="mb-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <IconArrowLeft className="size-3.5" />
          Back to apps
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-medium tracking-tight">
              <IconBrandAndroid className="size-6 text-green-600 dark:text-green-400" />
              {appName}
            </h1>
            <p className="mt-1 font-mono text-sm text-muted-foreground">
              {packageName}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setFastEditOpen(true)}
            >
              <IconBrush className="size-4" />
              Fast Edit Screenshot
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setTransferOpen(true)}
              disabled={dirtyLocales.size > 0}
              title={
                dirtyLocales.size > 0
                  ? "Save or reset your changes first"
                  : undefined
              }
            >
              <IconBrandApple className="size-4" />
              Import from App Store
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAchievementsOpen(true)}
            >
              <IconTrophy className="size-4" />
              Import achievements
            </Button>
            <Badge variant="outline">Default: {detail.defaultLanguage}</Badge>
            <Badge variant="secondary">
              {detail.listings.length} listing
              {detail.listings.length === 1 ? "" : "s"}
            </Badge>
          </div>
        </div>
      </div>

      <div className="space-y-5">
        <div className="flex items-center gap-2">
          <IconWorld className="size-4 text-muted-foreground" />
          <h2 className="text-base font-medium">Store listings</h2>
          <Badge variant="secondary" className="font-normal">
            {detail.listings.length}
          </Badge>
        </div>

        {detail.listings.length === 0 ? (
          <Card className="border-border/60 border-dashed">
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              No store listings found for this app.
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-border/60 bg-muted/20 p-3">
              <div className="flex w-max gap-2">
                {detail.listings.map((listing) => (
                  <LocaleBadge
                    key={listing.language}
                    locale={listing.language}
                    isActive={selectedLanguage === listing.language}
                    isDefault={
                      listing.language.toLowerCase() ===
                      detail.defaultLanguage.toLowerCase()
                    }
                    isDirty={dirtyLocales.has(listing.language)}
                    onClick={() => handleLocaleSelect(listing.language)}
                  />
                ))}
              </div>
            </div>

            {activeListing && (
              <PlayListingEditor
                key={activeListing.language}
                packageName={packageName}
                listing={activeListing}
                onSaved={handleListingSaved}
                onDirtyChange={handleDirtyChange}
              />
            )}
          </>
        )}
      </div>

      <FastEditModal
        open={fastEditOpen}
        onOpenChange={setFastEditOpen}
        store={createPlayFastEditStore(detail)}
      />

      <AchievementsTransferModal
        open={achievementsOpen}
        onOpenChange={setAchievementsOpen}
        packageName={packageName}
        appName={appName}
      />

      <AppStoreTransferModal
        open={transferOpen}
        onOpenChange={setTransferOpen}
        detail={detail}
        appName={appName}
        onSaved={() => {
          loadDetail()
            .then(applyDetail)
            .catch(() =>
              toast.error("Saved, but the listing could not be reloaded.")
            );
        }}
      />
    </div>
  );
}
