"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import {
  IconBrandAndroid,
  IconBrandApple,
} from "@tabler/icons-react";
import { AppHeader } from "@/components/app-header";
import { AppDetailView } from "@/components/app-detail-view";
import { AndroidDetailView } from "@/components/android-detail-view";
import { CredentialsGate } from "@/components/credentials-gate";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  fetchAppDetailFromApi,
  getStoredCredentials,
  lookupUnifiedAppFromApi,
} from "@/lib/credentials";
import type { AppDetail } from "@/lib/apple/types";
import type { AppPlatform, UnifiedAppLookup } from "@/lib/apps/types";

function AppDetailSkeleton() {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function defaultPlatform(app: UnifiedAppLookup): AppPlatform {
  if (app.platforms.ios) return "ios";
  if (app.platforms.android) return "android";
  return "ios";
}

function AppDetailPageContent() {
  const params = useParams<{ appId: string }>();
  const routeKey = decodeURIComponent(params.appId ?? "");

  const [unifiedApp, setUnifiedApp] = useState<UnifiedAppLookup | null>(null);
  const [iosApp, setIosApp] = useState<AppDetail | null>(null);
  const [platform, setPlatform] = useState<AppPlatform>("ios");
  const [loading, setLoading] = useState(true);
  const [iosLoading, setIosLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasIos = Boolean(unifiedApp?.platforms.ios);
  const hasAndroid = Boolean(unifiedApp?.platforms.android);
  const showPlatformTabs = hasIos && hasAndroid;

  useEffect(() => {
    let cancelled = false;

    lookupUnifiedAppFromApi(routeKey)
      .then((result) => {
        if (cancelled) return;
        setUnifiedApp(result.app);
        setPlatform(defaultPlatform(result.app));
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load app.";
        setError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [routeKey]);

  useEffect(() => {
    const iosAppId = unifiedApp?.platforms.ios?.appId;
    if (!iosAppId || platform !== "ios") return;

    const credentials = getStoredCredentials();
    if (!credentials) return;

    let cancelled = false;
    setIosLoading(true);

    fetchAppDetailFromApi(credentials, iosAppId)
      .then((result) => {
        if (!cancelled) setIosApp(result.app);
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load iOS app details.";
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setIosLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [unifiedApp?.platforms.ios?.appId, platform]);

  const pageTitle = useMemo(
    () => unifiedApp?.name ?? iosApp?.name ?? "App details",
    [unifiedApp?.name, iosApp?.name]
  );

  function retryLoad() {
    setLoading(true);
    setError(null);
    setUnifiedApp(null);
    setIosApp(null);

    lookupUnifiedAppFromApi(routeKey)
      .then((result) => {
        setUnifiedApp(result.app);
        setPlatform(defaultPlatform(result.app));
      })
      .catch((err) => {
        const message =
          err instanceof Error ? err.message : "Failed to load app.";
        setError(message);
        toast.error(message);
      })
      .finally(() => setLoading(false));
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader subtitle={pageTitle} />
      <main className="mx-auto max-w-4xl px-6 py-10">
        {loading && <AppDetailSkeleton />}

        {!loading && error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-6 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <button
              onClick={retryLoad}
              className="mt-3 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && unifiedApp && (
          <div className="space-y-8">
            {showPlatformTabs ? (
              <Tabs
                value={platform}
                onValueChange={(value) => setPlatform(value as AppPlatform)}
                className="w-full"
              >
                <TabsList className="mb-2 h-auto w-full justify-start gap-1 bg-muted/40 p-1 sm:w-fit">
                  <TabsTrigger
                    value="ios"
                    className="gap-2 data-[state=active]:bg-background data-[state=active]:shadow-sm sm:px-6"
                  >
                    <IconBrandApple className="size-4" />
                    iOS
                  </TabsTrigger>
                  <TabsTrigger
                    value="android"
                    className="gap-2 data-[state=active]:bg-background data-[state=active]:shadow-sm sm:px-6"
                  >
                    <IconBrandAndroid className="size-4" />
                    Android
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="ios" className="mt-0">
                  {iosLoading && <AppDetailSkeleton />}
                  {!iosLoading && iosApp && unifiedApp.platforms.ios && (
                    <AppDetailView
                      app={iosApp}
                      appId={unifiedApp.platforms.ios.appId}
                      onLocalizationSaved={(updated) => {
                        setIosApp((prev) =>
                          prev
                            ? {
                                ...prev,
                                localizations: prev.localizations.map((loc) =>
                                  loc.locale === updated.locale ? updated : loc
                                ),
                              }
                            : prev
                        );
                      }}
                    />
                  )}
                </TabsContent>

                <TabsContent value="android" className="mt-0">
                  {unifiedApp.platforms.android && (
                    <AndroidDetailView
                      packageName={unifiedApp.platforms.android.packageName}
                      appName={unifiedApp.name}
                    />
                  )}
                </TabsContent>
              </Tabs>
            ) : platform === "ios" && hasIos ? (
              <>
                {iosLoading && <AppDetailSkeleton />}
                {!iosLoading && iosApp && unifiedApp.platforms.ios && (
                  <AppDetailView
                    app={iosApp}
                    appId={unifiedApp.platforms.ios.appId}
                    onLocalizationSaved={(updated) => {
                      setIosApp((prev) =>
                        prev
                          ? {
                              ...prev,
                              localizations: prev.localizations.map((loc) =>
                                loc.locale === updated.locale ? updated : loc
                              ),
                            }
                          : prev
                      );
                    }}
                  />
                )}
              </>
            ) : hasAndroid && unifiedApp.platforms.android ? (
              <AndroidDetailView
                packageName={unifiedApp.platforms.android.packageName}
                appName={unifiedApp.name}
              />
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}

export default function AppDetailPage() {
  return (
    <CredentialsGate>
      <AppDetailPageContent />
    </CredentialsGate>
  );
}
