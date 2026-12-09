"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  IconArrowLeft,
  IconBrandApple,
  IconBrandGooglePlay,
  IconMessage2,
  IconPhotoAi,
  IconSparkles,
} from "@tabler/icons-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SetupForm } from "@/components/setup-form";
import { GeminiSettingsForm } from "@/components/settings/gemini-settings-form";
import { WiroSettingsForm } from "@/components/settings/wiro-settings-form";
import { PromptsSettingsForm } from "@/components/settings/prompts-settings-form";
import { PlaySettingsForm } from "@/components/settings/play-settings-form";
import { getGeminiSettings } from "@/lib/gemini/settings";
import { getWiroSettings } from "@/lib/wiro/settings";
import { getGooglePlaySettings } from "@/lib/google-play/settings";

export function SettingsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "gemini"
      ? "gemini"
      : tabParam === "wiro"
        ? "wiro"
        : tabParam === "google-play"
          ? "google-play"
          : tabParam === "prompts"
            ? "prompts"
            : "apple";
  const geminiConfigured = Boolean(getGeminiSettings()?.verified);
  const wiroConfigured = Boolean(getWiroSettings()?.verified);
  const playConfigured = Boolean(getGooglePlaySettings()?.verified);

  function handleTabChange(value: string) {
    router.replace(`/settings?tab=${value}`, { scroll: false });
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-6 py-10">
        <Link
          href="/apps"
          className="mb-6 inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <IconArrowLeft className="size-3.5" />
          Back to apps
        </Link>

        <div className="mb-8">
          <h1 className="text-2xl font-medium tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your Apple, Google Play, Gemini, and Wiro integrations and
            AI prompts
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="mb-6 h-auto w-full flex-wrap justify-start gap-1 bg-muted/40 p-1">
            <TabsTrigger
              value="apple"
              className="flex-1 gap-2 data-[state=active]:bg-background data-[state=active]:shadow-sm sm:flex-none sm:px-6"
            >
              <IconBrandApple className="size-4" />
              Apple Settings
            </TabsTrigger>
            <TabsTrigger
              value="google-play"
              className="flex-1 gap-2 data-[state=active]:bg-background data-[state=active]:shadow-sm sm:flex-none sm:px-6"
            >
              <IconBrandGooglePlay className="size-4" />
              Google Play
              {playConfigured && (
                <span className="size-1.5 rounded-full bg-green-500" />
              )}
            </TabsTrigger>
            <TabsTrigger
              value="gemini"
              className="flex-1 gap-2 data-[state=active]:bg-background data-[state=active]:shadow-sm sm:flex-none sm:px-6"
            >
              <IconSparkles className="size-4" />
              Gemini Settings
              {geminiConfigured && (
                <span className="size-1.5 rounded-full bg-green-500" />
              )}
            </TabsTrigger>
            <TabsTrigger
              value="wiro"
              className="flex-1 gap-2 data-[state=active]:bg-background data-[state=active]:shadow-sm sm:flex-none sm:px-6"
            >
              <IconPhotoAi className="size-4" />
              Wiro AI Settings
              {wiroConfigured && (
                <span className="size-1.5 rounded-full bg-green-500" />
              )}
            </TabsTrigger>
            <TabsTrigger
              value="prompts"
              className="flex-1 gap-2 data-[state=active]:bg-background data-[state=active]:shadow-sm sm:flex-none sm:px-6"
            >
              <IconMessage2 className="size-4" />
              Prompts
            </TabsTrigger>
          </TabsList>

          <TabsContent value="apple" className="mt-0">
            <SetupForm variant="settings" />
          </TabsContent>

          <TabsContent value="google-play" className="mt-0">
            <PlaySettingsForm />
          </TabsContent>

          <TabsContent value="gemini" className="mt-0">
            <GeminiSettingsForm />
          </TabsContent>

          <TabsContent value="wiro" className="mt-0">
            <WiroSettingsForm />
          </TabsContent>

          <TabsContent value="prompts" className="mt-0">
            <PromptsSettingsForm />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
