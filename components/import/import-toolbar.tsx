"use client";

import type { ReactNode } from "react";
import {
  IconArchive,
  IconDownload,
  IconFileText,
  IconLanguage,
  IconSparkles,
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface ImportToolbarProps {
  canEditWhatsNew?: boolean;
  onPrivacyPolicyImport: () => void;
  onAutoTranslate: () => void;
  onNewVersionNotes: () => void;
  onAutoImageGeneration: () => void;
  onScreenshotBackup: () => void;
}

function IconToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={onClick}
          aria-label={label}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function ImportToolbar({
  canEditWhatsNew = false,
  onPrivacyPolicyImport,
  onAutoTranslate,
  onNewVersionNotes,
  onAutoImageGeneration,
  onScreenshotBackup,
}: ImportToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
        <IconToolbarButton label="Privacy Policy" onClick={onPrivacyPolicyImport}>
          <IconDownload className="size-3.5" />
        </IconToolbarButton>
        <IconToolbarButton label="Auto Translate" onClick={onAutoTranslate}>
          <IconLanguage className="size-3.5" />
        </IconToolbarButton>
        {canEditWhatsNew && (
          <IconToolbarButton label="New Version Notes" onClick={onNewVersionNotes}>
            <IconFileText className="size-3.5" />
          </IconToolbarButton>
        )}
        <IconToolbarButton
          label="Auto Image Generation"
          onClick={onAutoImageGeneration}
        >
          <IconSparkles className="size-3.5" />
        </IconToolbarButton>
        <IconToolbarButton label="Screenshot Backup" onClick={onScreenshotBackup}>
          <IconArchive className="size-3.5" />
        </IconToolbarButton>
      </div>
  );
}
