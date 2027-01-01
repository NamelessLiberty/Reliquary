"use client"

import * as React from "react"
import {
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconCode,
  IconDeviceFloppy,
  IconEdit,
  IconLayoutSidebarRight,
  IconPlayerPlay,
  IconTool,
  IconX,
  cn,
} from "@NamelessLiberty/hephaestus"
import type { ReliquaryEditSubMode } from "../engine/types"

export interface InlineEditToolbarProps {
  title?: string
  leadingSlot?: React.ReactNode
  trailingSlot?: React.ReactNode
  canEdit: boolean
  isEditing: boolean
  isAcquiringEdit?: boolean
  isSaving?: boolean
  editDisabled?: boolean
  editDisabledReason?: string
  subMode: ReliquaryEditSubMode
  inspectorOpen: boolean
  dirty: boolean
  canUndo: boolean
  canRedo: boolean
  activeLocale: string
  availableLocales: string[]
  onToggleEdit: (checked: boolean) => void
  onSubModeChange: (mode: ReliquaryEditSubMode) => void
  onToggleInspector: () => void
  onLocaleChange: (locale: string) => void
  onUndo: () => void
  onRedo: () => void
  onOpenJson: () => void
  onDiscard: () => void
  onSave: () => void
}

export function InlineEditToolbar({
  title,
  leadingSlot,
  trailingSlot,
  canEdit,
  isEditing,
  isAcquiringEdit,
  isSaving,
  editDisabled,
  editDisabledReason,
  subMode,
  inspectorOpen,
  dirty,
  canUndo,
  canRedo,
  activeLocale,
  availableLocales,
  onToggleEdit,
  onSubModeChange,
  onToggleInspector,
  onLocaleChange,
  onUndo,
  onRedo,
  onOpenJson,
  onDiscard,
  onSave,
}: InlineEditToolbarProps) {
  return (
    <header className="gap-2 px-3 py-2 sm:px-4 sticky top-0 z-30 flex flex-wrap items-center justify-between border-b border-border bg-background/85 backdrop-blur-xl">
      <div className="gap-2 flex min-w-0 items-center">
        {leadingSlot}
        {title && (
          <h1 className="text-sm font-semibold tracking-tight truncate">{title}</h1>
        )}
        {isEditing && dirty && (
          <Badge variant="warning" size="s">
            Unsaved
          </Badge>
        )}
      </div>

      <div className="gap-1.5 sm:gap-2 flex flex-wrap items-center">
        {isEditing && (
          <>
            {/* Build vs Interact toggle right next to Edit Switch */}
            <div
              role="group"
              aria-label="Edit mode behavior"
              className="gap-0.5 p-0.5 flex items-center rounded-xl border border-border bg-surface/60"
            >
              <button
                type="button"
                onClick={() => onSubModeChange("build")}
                className={cn(
                  "gap-1.5 px-2.5 h-7 flex cursor-pointer items-center rounded-lg text-xs font-medium transition-colors",
                  subMode === "build"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <IconTool className="size-3.5" aria-hidden="true" />
                <span>Build</span>
              </button>
              <button
                type="button"
                onClick={() => onSubModeChange("interact")}
                className={cn(
                  "gap-1.5 px-2.5 h-7 flex cursor-pointer items-center rounded-lg text-xs font-medium transition-colors",
                  subMode === "interact"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <IconPlayerPlay className="size-3.5" aria-hidden="true" />
                <span>Interact</span>
              </button>
            </div>

            {availableLocales.length > 1 && (
              <Select value={activeLocale} onValueChange={onLocaleChange}>
                <SelectTrigger size="s" className="w-24 h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableLocales.map((loc) => (
                    <SelectItem key={loc} value={loc}>
                      {loc}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <div className="gap-0.5 flex items-center">
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="s"
                    iconOnly
                    disabled={!canUndo}
                    onClick={onUndo}
                    aria-label="Undo"
                  >
                    <IconArrowBackUp className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Undo (Ctrl+Z)</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="s"
                    iconOnly
                    disabled={!canRedo}
                    onClick={onRedo}
                    aria-label="Redo"
                  >
                    <IconArrowForwardUp className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Redo (Ctrl+Shift+Z)</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="s"
                    iconOnly
                    onClick={onOpenJson}
                    aria-label="Edit schema JSON"
                  >
                    <IconCode className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Schema JSON</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant={inspectorOpen ? "dim" : "ghost"}
                    size="s"
                    iconOnly
                    onClick={onToggleInspector}
                    aria-label="Toggle inspector"
                  >
                    <IconLayoutSidebarRight className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Toggle Inspector</TooltipContent>
              </Tooltip>
            </div>

            <Button
              type="button"
              variant="outline"
              size="s"
              onClick={onDiscard}
              disabled={isSaving}
              startIcon={<IconX className="size-3.5" aria-hidden="true" />}
            >
              Discard
            </Button>
            <Button
              type="button"
              variant="primary"
              size="s"
              loading={isSaving}
              onClick={onSave}
              startIcon={<IconDeviceFloppy className="size-3.5" aria-hidden="true" />}
            >
              Save
            </Button>
          </>
        )}

        {trailingSlot}

        {canEdit && (
          <Tooltip>
            <TooltipTrigger>
              <label
                className={cn(
                  "gap-1.5 px-2.5 h-8 flex cursor-pointer items-center rounded-xl border border-border bg-surface/50 text-xs font-medium select-none",
                  (editDisabled || isAcquiringEdit) && "opacity-50 pointer-events-none",
                )}
              >
                <IconEdit className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Edit</span>
                <Switch
                  checked={isEditing}
                  disabled={editDisabled || isAcquiringEdit}
                  onCheckedChange={(checked) => onToggleEdit(Boolean(checked))}
                />
              </label>
            </TooltipTrigger>
            <TooltipContent>
              {editDisabled && editDisabledReason
                ? editDisabledReason
                : isEditing
                  ? "Exit edit mode"
                  : "Toggle in-page edit mode"}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </header>
  )
}
