"use client";

import Link from "next/link";
import {
  IconApps,
  IconBrandAndroid,
  IconBrandApple,
  IconDeviceGamepad2,
} from "@tabler/icons-react";
import { AppIcon } from "@/components/app-icon";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { UnifiedAppSummary } from "@/lib/apps/types";

function AppCardSkeleton() {
  return (
    <Card className="border-border/60">
      <CardHeader className="flex flex-row items-start gap-4 space-y-0">
        <Skeleton className="size-12 rounded-xl" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </CardHeader>
    </Card>
  );
}

export function AppsGridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <AppCardSkeleton key={i} />
      ))}
    </div>
  );
}

interface AppsGridProps {
  apps: UnifiedAppSummary[];
}

function PlatformBadges({ app }: { app: UnifiedAppSummary }) {
  const hasIos = Boolean(app.platforms.ios);
  const hasAndroid = Boolean(app.platforms.android);

  return (
    <div className="flex shrink-0 items-center gap-1">
      {hasIos && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex rounded-md bg-foreground/5 p-1 text-foreground">
              <IconBrandApple className="size-3.5" stroke={1.75} />
            </span>
          </TooltipTrigger>
          <TooltipContent>App Store</TooltipContent>
        </Tooltip>
      )}
      {hasAndroid && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex rounded-md bg-green-500/10 p-1 text-green-600 dark:text-green-400">
              <IconBrandAndroid className="size-3.5" stroke={1.75} />
            </span>
          </TooltipTrigger>
          <TooltipContent>Google Play</TooltipContent>
        </Tooltip>
      )}
      {app.platforms.ios?.gameCenterEnabled && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex rounded-md bg-violet-500/10 p-1 text-violet-600 dark:text-violet-400">
              <IconDeviceGamepad2 className="size-3.5" stroke={1.75} />
            </span>
          </TooltipTrigger>
          <TooltipContent>Game Center enabled</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

export function AppsGrid({ apps }: AppsGridProps) {
  if (apps.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted">
          <IconApps className="size-8 text-muted-foreground" stroke={1.5} />
        </div>
        <h3 className="text-sm font-medium">No apps found</h3>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          Connect App Store Connect and/or Google Play in Settings, then ensure
          your account has apps with the required permissions.
        </p>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {apps.map((app) => (
          <Link
            key={app.bundleId}
            href={`/apps/${encodeURIComponent(app.bundleId)}`}
            className="group"
          >
            <Card className="h-full border-border/60 shadow-sm transition-all duration-200 hover:border-border hover:shadow-md">
              <CardHeader className="flex flex-row items-start gap-4 space-y-0">
                <AppIcon name={app.name} iconUrl={app.iconUrl} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="truncate text-sm font-medium">
                      {app.name}
                    </CardTitle>
                    <PlatformBadges app={app} />
                  </div>
                  <CardDescription className="mt-1 truncate font-mono text-xs">
                    {app.bundleId}
                  </CardDescription>
                </div>
              </CardHeader>
              {app.primaryLocale && (
                <CardContent className="pt-0">
                  <Badge variant="secondary" className="text-xs font-normal">
                    {app.primaryLocale}
                  </Badge>
                </CardContent>
              )}
            </Card>
          </Link>
        ))}
      </div>
    </TooltipProvider>
  );
}
