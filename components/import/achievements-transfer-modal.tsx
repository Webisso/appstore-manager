"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { IconCopy, IconLoader2, IconTrophy } from "@tabler/icons-react";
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
import { Input } from "@/components/ui/input";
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
  createPlayAchievementFromApi,
  fetchAppsFromApi,
  fetchGameCenterAchievementsFromApi,
  fetchPlayAchievementsFromApi,
  getStoredCredentials,
} from "@/lib/credentials";
import {
  buildAchievementTransferPlan,
  PLAY_ACHIEVEMENT_LIMITS,
  totalPlayPoints,
  type AchievementTransferItem,
  type PlayAchievementSummary,
} from "@/lib/google-play/achievement-transfer";
import {
  getPlayGamesProjectId,
  savePlayGamesProjectId,
} from "@/lib/google-play/settings";
import type {
  AppSummary,
  GameCenterAchievementSummary,
} from "@/lib/apple/types";

type Phase = "setup" | "loading" | "review" | "uploading" | "done";

interface AchievementsTransferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  packageName: string;
  appName: string;
}

interface Source {
  achievements: GameCenterAchievementSummary[];
  existing: PlayAchievementSummary[];
  primaryLocale?: string;
}

/** This many failures in a row mean the cause is not the achievement itself. */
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

function rowLabel(item: AchievementTransferItem): string {
  return `${item.referenceName} · ${item.vendorIdentifier}`;
}

export function AchievementsTransferModal({
  open,
  onOpenChange,
  packageName,
  appName,
}: AchievementsTransferModalProps) {
  const [phase, setPhase] = useState<Phase>("setup");
  const [apps, setApps] = useState<AppSummary[] | null>(null);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [sourceAppId, setSourceAppId] = useState("");
  /** `null` until the user types; the last ID used for the package shows then. */
  const [typedProjectId, setTypedProjectId] = useState<string | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [items, setItems] = useState<ImportProgressItem[]>([]);
  /** Game Center ID → Google Play ID, for the ones created in this run. */
  const [createdIds, setCreatedIds] = useState<Record<string, string>>({});
  const [batchStartedAt, setBatchStartedAt] = useState<number | undefined>();
  const [batchElapsedMs, setBatchElapsedMs] = useState<number | undefined>();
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

  const plan = useMemo<AchievementTransferItem[]>(
    () =>
      source
        ? buildAchievementTransferPlan(
            source.achievements,
            source.existing,
            source.primaryLocale
          )
        : [],
    [source]
  );
  const selected = plan.filter(
    (item) =>
      !item.blocked && !item.existingId && !excluded.has(item.vendorIdentifier)
  );
  const existingCount = plan.filter((item) => item.existingId).length;
  const totalPoints = source ? totalPlayPoints(selected, source.existing) : 0;
  const unfinished = selected.filter((item) =>
    items.some(
      (row) => row.locale === item.vendorIdentifier && row.status !== "done"
    )
  );
  const idMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of plan) {
      const id = item.existingId ?? createdIds[item.vendorIdentifier];
      if (id) map[item.vendorIdentifier] = id;
    }
    return map;
  }, [plan, createdIds]);
  const projectId =
    typedProjectId ?? (open ? getPlayGamesProjectId(packageName) : "");
  const trimmedProjectId = projectId.trim();
  const projectIdValid = /^\d+$/.test(trimmedProjectId);

  function updateItem(id: string, patch: Partial<ImportProgressItem>) {
    setItems((prev) =>
      prev.map((item) => (item.locale === id ? { ...item, ...patch } : item))
    );
  }

  function reset() {
    setPhase("setup");
    setSource(null);
    setExcluded(new Set());
    setItems([]);
    setCreatedIds({});
    setBatchStartedAt(undefined);
    setBatchElapsedMs(undefined);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      if (phase === "uploading" || phase === "loading") return;
      reset();
    }
    onOpenChange(next);
  }

  async function handleLoad() {
    const credentials = getStoredCredentials();
    const app = apps?.find((item) => item.id === sourceAppId);
    if (!credentials || !app) return;

    setPhase("loading");
    try {
      const [gameCenter, play] = await Promise.all([
        fetchGameCenterAchievementsFromApi(credentials, app.id),
        fetchPlayAchievementsFromApi(trimmedProjectId),
      ]);
      if (!gameCenter.gameCenterDetail) {
        throw new Error("Game Center is not set up for this App Store app.");
      }
      if (gameCenter.achievements.length === 0) {
        throw new Error("This App Store app has no achievements.");
      }
      savePlayGamesProjectId(packageName, trimmedProjectId);
      setSource({
        achievements: gameCenter.achievements,
        existing: play.achievements,
        primaryLocale: app.primaryLocale,
      });
      setPhase("review");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to read the achievements."));
      setPhase("setup");
    }
  }

  async function runUpload(queue: AchievementTransferItem[]) {
    stopRequested.current = false;
    const startedAt = Date.now();
    setBatchStartedAt(startedAt);
    setBatchElapsedMs(undefined);
    setPhase("uploading");

    let consecutiveFailures = 0;
    for (const item of queue) {
      const id = item.vendorIdentifier;
      if (stopRequested.current) {
        updateItem(id, { status: "skipped", detail: "Not started" });
        continue;
      }

      const itemStartedAt = Date.now();
      updateItem(id, {
        status: "saving",
        startedAt: itemStartedAt,
        elapsedMs: undefined,
        error: undefined,
        detail: `${item.draft.names.length} language(s)`,
      });

      try {
        const created = await createPlayAchievementFromApi(
          trimmedProjectId,
          item.draft
        );
        consecutiveFailures = 0;
        setCreatedIds((prev) => ({ ...prev, [id]: created.id }));
        updateItem(id, {
          status: "done",
          elapsedMs: Date.now() - itemStartedAt,
          detail: created.id,
        });
      } catch (error) {
        updateItem(id, {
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
  }

  function handleStart() {
    setItems(
      selected.map((item) => ({
        locale: item.vendorIdentifier,
        label: rowLabel(item),
        status: "pending",
      }))
    );
    void runUpload(selected);
  }

  /**
   * A request that failed here may still have gone through on Google's side,
   * so the list is read again and whatever arrived is not created twice.
   */
  async function handleRetry() {
    if (!source) return;
    setPhase("uploading");
    try {
      const { achievements: existing } =
        await fetchPlayAchievementsFromApi(trimmedProjectId);
      const fresh = buildAchievementTransferPlan(
        source.achievements,
        existing,
        source.primaryLocale
      );
      const arrived: Record<string, string> = {};
      for (const item of unfinished) {
        const match = fresh.find(
          (entry) => entry.vendorIdentifier === item.vendorIdentifier
        );
        if (match?.existingId) arrived[item.vendorIdentifier] = match.existingId;
      }
      setCreatedIds((prev) => ({ ...prev, ...arrived }));
      setItems((prev) =>
        prev.map((row) =>
          arrived[row.locale]
            ? {
                ...row,
                status: "done",
                error: undefined,
                detail: arrived[row.locale],
              }
            : row
        )
      );
      await runUpload(
        unfinished.filter((item) => !arrived[item.vendorIdentifier])
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to read Google Play."));
      setPhase("done");
    }
  }

  async function copyIdMap() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(idMap, null, 2));
      toast.success("ID map copied.");
    } catch {
      toast.error("Could not copy to the clipboard.");
    }
  }

  function toggle(id: string, include: boolean) {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (include) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={phase !== "uploading" && phase !== "loading"}
      >
        <DialogHeader>
          <DialogTitle>Import achievements from Game Center</DialogTitle>
          <DialogDescription>
            Creates the App Store app&apos;s achievements in the Play Games
            Services project of {packageName}, in every language.
          </DialogDescription>
        </DialogHeader>

        {phase === "setup" && (
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="achievements-source">App Store app</Label>
              {appsError ? (
                <p className="text-xs text-destructive">{appsError}</p>
              ) : (
                <Select value={sourceAppId} onValueChange={setSourceAppId}>
                  <SelectTrigger id="achievements-source" className="w-full">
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

            <div className="space-y-1.5">
              <Label htmlFor="achievements-project">
                Play Games Services project ID
              </Label>
              <Input
                id="achievements-project"
                inputMode="numeric"
                placeholder="123456789012"
                value={projectId}
                onChange={(event) => setTypedProjectId(event.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                The number under the game&apos;s name in Play Console → Play
                Games Services → Setup and management → Configuration. The
                service account needs access to that project, and the Google
                Play Game Services Publishing API has to be enabled in its
                Google Cloud project.
              </p>
              {trimmedProjectId && !projectIdValid && (
                <p className="text-[11px] text-destructive">
                  The project ID has digits only.
                </p>
              )}
            </div>
          </div>
        )}

        {phase === "loading" && (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <IconLoader2 className="size-4 animate-spin" />
            Reading achievements from both stores…
          </div>
        )}

        {phase === "review" && (
          <div className="min-w-0 space-y-4 py-1">
            <div className="max-h-80 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border/60">
              {plan.map((item) => {
                const unavailable = Boolean(item.blocked || item.existingId);
                return (
                  <div
                    key={item.vendorIdentifier}
                    className="flex items-start gap-3 px-3 py-2 text-xs"
                  >
                    <Switch
                      aria-label={`Include ${item.referenceName}`}
                      checked={
                        !unavailable && !excluded.has(item.vendorIdentifier)
                      }
                      disabled={unavailable}
                      onCheckedChange={(value) =>
                        toggle(item.vendorIdentifier, value)
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {item.draft.names[0]?.value ?? item.referenceName}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {item.vendorIdentifier}
                      </p>
                      {item.blocked ? (
                        <p className="text-muted-foreground">
                          Skipped: {item.blocked}
                        </p>
                      ) : item.existingId ? (
                        <p className="text-green-600 dark:text-green-400">
                          Already on Google Play ({item.existingId})
                        </p>
                      ) : (
                        <>
                          {item.draft.descriptions[0] && (
                            <p className="truncate text-muted-foreground">
                              {item.draft.descriptions[0].value}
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
                        {item.draft.points} pts
                        <br />
                        {item.draft.names.length} lang
                        {item.draft.hidden && (
                          <>
                            <br />
                            hidden
                          </>
                        )}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-1 text-xs text-muted-foreground">
              {existingCount > 0 && (
                <p>
                  {existingCount} achievement(s) with the same name are already
                  on Google Play and are left as they are.
                </p>
              )}
              {totalPoints > PLAY_ACHIEVEMENT_LIMITS.totalPoints && (
                <p className="text-orange-700 dark:text-orange-300">
                  That makes {totalPoints} points in total; Google Play allows{" "}
                  {PLAY_ACHIEVEMENT_LIMITS.totalPoints} per game.
                </p>
              )}
              <p>
                Achievements are created as drafts. Google Play gives each one
                a new ID, which your game has to use instead of the Game Center
                ID; you can copy the list when it is done.
              </p>
              <p>
                Google no longer accepts icons through its API: add them in
                Play Console, then publish the achievements there.
              </p>
            </div>
          </div>
        )}

        {(phase === "uploading" || phase === "done") && (
          <div className="min-w-0 space-y-3">
            <ImportProgressPanel
              phase={phase === "uploading" ? "importing" : "done"}
              items={items}
              importingLabel="Creating on Google Play…"
              doneLabel="Transfer finished"
              savedLabel="created"
              savingStatusLabel="Creating…"
              batchStartedAt={batchStartedAt}
              batchElapsedMs={batchElapsedMs}
            />
            <p className="text-xs text-muted-foreground">
              {phase === "uploading"
                ? "Keep this tab open. Created achievements stay on Google Play if it is interrupted."
                : unfinished.length > 0
                  ? "Created achievements are done. Retry continues with the rest."
                  : "All drafts are created. Add the icons and publish them in Play Console."}
            </p>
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
                disabled={!sourceAppId || !projectIdValid}
              >
                <IconTrophy className="size-4" />
                Preview
              </Button>
            </>
          )}
          {phase === "review" && (
            <>
              <Button variant="outline" onClick={reset}>
                Back
              </Button>
              {existingCount > 0 && (
                <Button variant="outline" onClick={() => void copyIdMap()}>
                  <IconCopy className="size-4" />
                  Copy ID map
                </Button>
              )}
              <Button onClick={handleStart} disabled={selected.length === 0}>
                Create {selected.length} achievement(s)
              </Button>
            </>
          )}
          {phase === "uploading" && (
            <Button
              variant="outline"
              onClick={() => {
                stopRequested.current = true;
                toast.info("Stopping after the current achievement.");
              }}
            >
              Stop
            </Button>
          )}
          {phase === "done" && (
            <>
              {unfinished.length > 0 && (
                <Button variant="outline" onClick={() => void handleRetry()}>
                  Retry {unfinished.length} achievement(s)
                </Button>
              )}
              {Object.keys(idMap).length > 0 && (
                <Button variant="outline" onClick={() => void copyIdMap()}>
                  <IconCopy className="size-4" />
                  Copy ID map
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
