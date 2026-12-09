"use client";

import { useEffect, useState } from "react";
import {
  IconDeviceFloppy,
  IconLoader2,
  IconMessage2,
  IconRestore,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  PROMPT_DEFINITIONS,
  type PromptDefinition,
} from "@/lib/prompts/definitions";
import {
  clearPromptOverride,
  fetchDefaultPrompt,
  getPromptOverride,
  savePromptOverride,
} from "@/lib/prompts/storage";

function PromptEditor({ definition }: { definition: PromptDefinition }) {
  const [defaultText, setDefaultText] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedOverride, setSavedOverride] = useState<string | undefined>(() =>
    getPromptOverride(definition.id)
  );
  const [draft, setDraft] = useState<string | null>(
    () => getPromptOverride(definition.id) ?? null
  );

  useEffect(() => {
    let cancelled = false;
    fetchDefaultPrompt(definition.id)
      .then((text) => {
        if (!cancelled) setDefaultText(text);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : "Failed to load prompt."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [definition.id]);

  // Until the user types, the editor shows whatever is currently in effect.
  const value = draft ?? defaultText ?? "";
  const activeText = savedOverride ?? defaultText ?? "";
  const isCustomized = savedOverride !== undefined;
  const isDirty = draft !== null && draft !== activeText;
  const loading = defaultText === null && !loadError && draft === null;

  const missingPlaceholders = definition.placeholders.filter(
    (name) => !value.includes(`{{${name}}}`)
  );

  function handleSave() {
    const text = value.trim();
    if (!text) {
      toast.error("The prompt cannot be empty. Use Reset to restore the default.");
      return;
    }

    try {
      if (defaultText !== null && text === defaultText.trim()) {
        clearPromptOverride(definition.id);
        setSavedOverride(undefined);
        setDraft(null);
      } else {
        savePromptOverride(definition.id, value);
        setSavedOverride(value);
      }
      toast.success(`${definition.title} prompt saved.`);
    } catch {
      toast.error("Failed to save the prompt.");
    }
  }

  function handleReset() {
    try {
      clearPromptOverride(definition.id);
      setSavedOverride(undefined);
      setDraft(null);
      toast.success(`${definition.title} prompt reset to default.`);
    } catch {
      toast.error("Failed to reset the prompt.");
    }
  }

  return (
    <Card className="border-border/60 shadow-sm">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base font-medium">
              {definition.title}
            </CardTitle>
            <CardDescription>{definition.description}</CardDescription>
          </div>
          {isCustomized && (
            <Badge variant="secondary" className="shrink-0">
              Customized
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <IconLoader2 className="size-4 animate-spin" />
            Loading prompt…
          </div>
        ) : (
          <Textarea
            aria-label={`${definition.title} prompt`}
            value={value}
            onChange={(event) => setDraft(event.target.value)}
            rows={14}
            spellCheck={false}
            className="max-h-[28rem] font-mono text-xs leading-relaxed"
          />
        )}

        {loadError && (
          <p className="text-[11px] text-destructive">{loadError}</p>
        )}

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Placeholders filled in automatically:{" "}
          {definition.placeholders.map((name, index) => (
            <span key={name}>
              {index > 0 && " "}
              <code className="font-mono">{`{{${name}}}`}</code>
            </span>
          ))}
        </p>

        {!loading && missingPlaceholders.length > 0 && (
          <p className="rounded-md border border-orange-500/30 bg-orange-500/5 px-3 py-2 text-[11px] text-orange-700 dark:text-orange-300">
            Not used in this prompt, so the AI will not receive it:{" "}
            {missingPlaceholders.map((name) => `{{${name}}}`).join(", ")}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={handleSave} disabled={!isDirty}>
            <IconDeviceFloppy className="size-4" />
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleReset}
            disabled={!isCustomized && !isDirty}
          >
            <IconRestore className="size-4" />
            Reset to default
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function PromptsSettingsForm() {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <IconMessage2 className="size-4" />
        <span>
          Edit the prompts sent to the AI. Changes are stored in this browser
          only.
        </span>
      </div>
      {PROMPT_DEFINITIONS.map((definition) => (
        <PromptEditor key={definition.id} definition={definition} />
      ))}
    </div>
  );
}
