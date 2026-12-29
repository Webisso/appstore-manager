"use client";

import { useEffect, useState } from "react";
import { IconChevronDown, IconLoader2, IconRestore } from "@tabler/icons-react";
import { Accordion } from "radix-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PROMPT_DEFINITIONS, type PromptId } from "@/lib/prompts/definitions";
import { fetchDefaultPrompt, getPromptOverride } from "@/lib/prompts/storage";

interface RunPromptEditorProps {
  promptId: PromptId;
  /** The prompt edited for this run, or `undefined` when it is untouched. */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}

/**
 * Collapsed editor for the full AI prompt of one generation run. Edits live in
 * the modal only; the prompt saved in Settings is never changed.
 * Render with `key={promptId}` so switching prompts reloads the text.
 */
export function RunPromptEditor({
  promptId,
  value,
  onChange,
}: RunPromptEditorProps) {
  const [baseText, setBaseText] = useState<string | null>(
    () => getPromptOverride(promptId) ?? null
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (baseText !== null) return;
    let cancelled = false;
    fetchDefaultPrompt(promptId)
      .then((text) => {
        if (!cancelled) setBaseText(text);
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
  }, [promptId, baseText]);

  const text = value ?? baseText ?? "";
  const isEmpty = value !== undefined && !value.trim();
  const placeholders =
    PROMPT_DEFINITIONS.find((entry) => entry.id === promptId)?.placeholders ??
    [];
  const removedPlaceholders = placeholders
    .map((name) => `{{${name}}}`)
    .filter((token) => baseText?.includes(token) && !text.includes(token));

  return (
    <Accordion.Root
      type="single"
      collapsible
      className="rounded-lg border border-border/60 bg-muted/10"
    >
      <Accordion.Item value="prompt">
        <Accordion.Header>
          <Accordion.Trigger className="group flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="space-y-0.5">
              <span className="block text-sm font-medium">AI prompt</span>
              <span className="block text-[11px] text-muted-foreground">
                View or edit the full prompt for this run only.
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {value !== undefined && !isEmpty && (
                <Badge variant="secondary">Edited</Badge>
              )}
              <IconChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
            </span>
          </Accordion.Trigger>
        </Accordion.Header>
        <Accordion.Content className="space-y-2 px-3 pb-3">
          {baseText === null && !loadError ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <IconLoader2 className="size-4 animate-spin" />
              Loading prompt…
            </div>
          ) : (
            <Textarea
              aria-label="AI prompt for this run"
              value={text}
              onChange={(event) =>
                onChange(
                  event.target.value === baseText
                    ? undefined
                    : event.target.value
                )
              }
              rows={12}
              spellCheck={false}
              className="max-h-80 font-mono text-xs leading-relaxed"
            />
          )}

          {loadError && (
            <p className="text-[11px] text-destructive">{loadError}</p>
          )}

          {isEmpty ? (
            <p className="text-[11px] text-orange-700 dark:text-orange-300">
              The prompt is empty, so the saved prompt will be used.
            </p>
          ) : (
            removedPlaceholders.length > 0 && (
              <p className="text-[11px] text-orange-700 dark:text-orange-300">
                Removed, so the AI will not receive it:{" "}
                {removedPlaceholders.join(", ")}
              </p>
            )
          )}

          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Applied to every screenshot in this run.{" "}
              <code className="font-mono">{"{{…}}"}</code> values are filled in
              for each one. Your prompt in Settings does not change.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => onChange(undefined)}
              disabled={value === undefined}
            >
              <IconRestore className="size-4" />
              Undo edits
            </Button>
          </div>
        </Accordion.Content>
      </Accordion.Item>
    </Accordion.Root>
  );
}
