"use client";

import { useState } from "react";
import {
  IconBrandGooglePlay,
  IconCheck,
  IconDeviceFloppy,
  IconLoader2,
  IconPlugConnected,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  getGooglePlaySettings,
  saveGooglePlaySettings,
  verifyGooglePlayConnection,
} from "@/lib/google-play/settings";

export function PlaySettingsForm() {
  const stored = getGooglePlaySettings();

  const [label, setLabel] = useState(stored?.label ?? "");
  const [serviceAccountJson, setServiceAccountJson] = useState(
    stored?.serviceAccountJson ?? ""
  );
  const [verified, setVerified] = useState(stored?.verified ?? false);
  const [appCount, setAppCount] = useState<number | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleVerify() {
    if (!serviceAccountJson.trim()) {
      toast.error("Paste your service account JSON key.");
      return;
    }

    setVerifying(true);
    setVerified(false);
    setAppCount(null);

    try {
      const result = await verifyGooglePlayConnection(serviceAccountJson.trim());
      setVerified(true);
      setAppCount(result.appCount);
      toast.success(`Connected — ${result.appCount} app(s) found.`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Verification failed.";
      toast.error(message);
    } finally {
      setVerifying(false);
    }
  }

  async function handleSave() {
    if (!verified) {
      toast.error("Test the connection before saving.");
      return;
    }

    setSaving(true);
    try {
      saveGooglePlaySettings({
        serviceAccountJson: serviceAccountJson.trim(),
        label: label.trim() || undefined,
        verified: true,
      });
      toast.success("Google Play settings saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border-border/60 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-medium">
          <IconBrandGooglePlay className="size-5 text-green-600" />
          Google Play
        </CardTitle>
        <CardDescription>
          Connect with a service account that has access in Play Console (Users
          and permissions). Enable the Play Developer Reporting API and the
          Google Play Android Developer API in Google Cloud.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="play-label">Label (optional)</Label>
          <Input
            id="play-label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Production account"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="play-service-account">Service account JSON</Label>
          <Textarea
            id="play-service-account"
            value={serviceAccountJson}
            onChange={(event) => {
              setServiceAccountJson(event.target.value);
              setVerified(false);
              setAppCount(null);
            }}
            placeholder='{ "type": "service_account", "project_id": "...", ... }'
            className="min-h-44 font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            Create a service account in Google Cloud, grant Play Console access,
            then paste the downloaded JSON key here.
          </p>
        </div>

        {verified && appCount !== null && (
          <div className="flex items-center gap-2 rounded-lg border border-green-500/30 bg-green-500/10 px-3 py-2 text-sm text-green-800 dark:text-green-300">
            <IconCheck className="size-4 shrink-0" />
            Connection verified — {appCount} app(s) accessible
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleVerify}
            disabled={verifying || !serviceAccountJson.trim()}
            className="gap-2"
          >
            {verifying ? (
              <IconLoader2 className="size-4 animate-spin" />
            ) : (
              <IconPlugConnected className="size-4" />
            )}
            Test connection
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving || !verified}
            className="gap-2"
          >
            {saving ? (
              <IconLoader2 className="size-4 animate-spin" />
            ) : (
              <IconDeviceFloppy className="size-4" />
            )}
            Save
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
