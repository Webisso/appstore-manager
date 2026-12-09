"use client";

import { useState } from "react";
import Link from "next/link";
import {
  getImageProviderOptions,
  resolveImageProvider,
  savePreferredImageProviderId,
  type ImageProviderConfig,
  type ImageProviderId,
  type ImageProviderOption,
} from "@/lib/screenshots/image-provider";
import { cn } from "@/lib/utils";

/**
 * Tracks which AI image provider a generation modal uses. Settings are read
 * while the modal is open so changes made in Settings show up on next open.
 */
export function useImageProvider(open: boolean): {
  options: ImageProviderOption[];
  provider: ImageProviderConfig | null;
  selectProvider: (id: ImageProviderId) => void;
} {
  const [selectedId, setSelectedId] = useState<ImageProviderId | null>(null);

  const options = open ? getImageProviderOptions() : [];
  const provider = resolveImageProvider(options, selectedId);

  function selectProvider(id: ImageProviderId) {
    setSelectedId(id);
    savePreferredImageProviderId(id);
  }

  return { options, provider, selectProvider };
}

interface ImageProviderPickerProps {
  options: ImageProviderOption[];
  provider: ImageProviderConfig | null;
  onSelect: (id: ImageProviderId) => void;
}

export function ImageProviderPicker({
  options,
  provider,
  onSelect,
}: ImageProviderPickerProps) {
  return (
    <div className="space-y-3 rounded-lg border border-border/60 bg-muted/10 p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        AI provider
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const selected = provider?.id === option.id;
          return (
            <button
              key={option.id}
              type="button"
              disabled={!option.config}
              aria-pressed={selected}
              onClick={() => onSelect(option.id)}
              className={cn(
                "min-w-0 rounded-md border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-foreground/40 bg-background shadow-sm"
                  : "border-border/60 hover:bg-muted/40",
                !option.config && "cursor-not-allowed opacity-60 hover:bg-transparent"
              )}
            >
              <span className="block text-sm font-medium">{option.label}</span>
              <span
                className={cn(
                  "block truncate text-[11px] text-muted-foreground",
                  option.config && "font-mono"
                )}
              >
                {option.config?.model ?? "Not configured"}
              </span>
            </button>
          );
        })}
      </div>
      {!provider && (
        <p className="text-[11px] text-destructive">
          Verify Wiro AI or Gemini and pick an image model in{" "}
          <Link href="/settings" className="underline underline-offset-2">
            Settings
          </Link>{" "}
          first.
        </p>
      )}
    </div>
  );
}
