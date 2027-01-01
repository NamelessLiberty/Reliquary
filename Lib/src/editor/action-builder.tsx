"use client"

import * as React from "react"
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  IconPlus,
  IconTrash,
} from "@NamelessLiberty/hephaestus"
import { createNodeId } from "../engine/ast-utils"
import type { ReliquaryActionStep, ReliquaryApiQuery, ReliquaryStateVar } from "../engine/types"

export interface ActionBuilderProps {
  eventName: string
  steps: ReliquaryActionStep[]
  stateVars: ReliquaryStateVar[]
  queries: ReliquaryApiQuery[]
  onChange: (steps: ReliquaryActionStep[]) => void
}

const ACTION_KINDS: Array<{ value: ReliquaryActionStep["kind"]; label: string }> = [
  { value: "setState", label: "Set State" },
  { value: "toggleState", label: "Toggle Boolean State" },
  { value: "resetState", label: "Reset State" },
  { value: "runQuery", label: "Call Elysia API Query" },
  { value: "toast", label: "Show Toast" },
  { value: "copy", label: "Copy to Clipboard" },
  { value: "navigate", label: "Navigate URL" },
]

function createDefaultStep(kind: ReliquaryActionStep["kind"], stateVars: ReliquaryStateVar[], queries: ReliquaryApiQuery[]): ReliquaryActionStep {
  const id = createNodeId("act")
  const firstState = stateVars[0]?.name ?? ""
  const firstQuery = queries[0]?.id ?? ""
  switch (kind) {
    case "setState":
      return { id, kind, target: firstState, valueExpr: "$event.value" }
    case "toggleState":
      return { id, kind, target: firstState }
    case "resetState":
      return { id, kind, target: firstState || undefined }
    case "runQuery":
      return { id, kind, queryId: firstQuery }
    case "toast":
      return { id, kind, message: "Action completed", priority: "low" }
    case "copy":
      return { id, kind, valueExpr: "state." + (firstState || "value") }
    case "navigate":
      return { id, kind, hrefExpr: "/", external: false }
    case "if":
      return { id, kind, conditionExpr: "true", thenSteps: [] }
  }
}

export function ActionBuilder({ eventName, steps, stateVars, queries, onChange }: ActionBuilderProps) {
  const updateStep = (idx: number, next: ReliquaryActionStep) => {
    const copy = [...steps]
    copy[idx] = next
    onChange(copy)
  }

  const removeStep = (idx: number) => {
    const copy = [...steps]
    copy.splice(idx, 1)
    onChange(copy)
  }

  return (
    <div className="gap-2 p-2.5 flex flex-col rounded-xl border border-border bg-surface/40">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold font-mono text-primary">{eventName}</span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          startIcon={<IconPlus className="size-3" aria-hidden="true" />}
          onClick={() => onChange([...steps, createDefaultStep("setState", stateVars, queries)])}
        >
          Add Step
        </Button>
      </div>

      {steps.length === 0 && (
        <p className="text-xs text-muted-foreground">No actions configured.</p>
      )}

      {steps.map((step, idx) => (
        <div key={step.id} className="gap-2 p-2 flex flex-col rounded-lg border border-border/70 bg-background/70">
          <div className="gap-1.5 flex items-center">
            <Select
              value={step.kind}
              onValueChange={(nextKind) =>
                updateStep(idx, createDefaultStep(nextKind as ReliquaryActionStep["kind"], stateVars, queries))
              }
            >
              <SelectTrigger size="s" className="flex-1 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTION_KINDS.map((k) => (
                  <SelectItem key={k.value} value={k.value}>
                    {k.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Tooltip>
              <TooltipTrigger>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  iconOnly
                  onClick={() => removeStep(idx)}
                  aria-label="Remove action step"
                >
                  <IconTrash className="size-3.5 text-destructive" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Remove action step</TooltipContent>
            </Tooltip>
          </div>

          {step.kind === "setState" && (
            <div className="gap-1.5 flex flex-col">
              <Label className="text-[11px] text-muted-foreground">Target State</Label>
              {stateVars.length > 0 ? (
                <Select value={step.target} onValueChange={(v) => updateStep(idx, { ...step, target: v })}>
                  <SelectTrigger size="s" className="text-xs">
                    <SelectValue placeholder="Choose state var" />
                  </SelectTrigger>
                  <SelectContent>
                    {stateVars.map((s) => (
                      <SelectItem key={s.name} value={s.name}>
                        state.{s.name} ({s.type})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  size="s"
                  value={step.target}
                  placeholder="stateVarName"
                  onChange={(e) => updateStep(idx, { ...step, target: e.target.value })}
                />
              )}
              <Label className="text-[11px] text-muted-foreground">Value Expression (zero-eval AST)</Label>
              <Input
                size="s"
                className="font-mono text-xs"
                value={step.valueExpr}
                placeholder="state.count + 1 or $event.value"
                onChange={(e) => updateStep(idx, { ...step, valueExpr: e.target.value })}
              />
            </div>
          )}

          {(step.kind === "toggleState" || step.kind === "resetState") && (
            <div className="gap-1.5 flex flex-col">
              <Label className="text-[11px] text-muted-foreground">Target State</Label>
              <Input
                size="s"
                value={step.target ?? ""}
                placeholder={step.kind === "resetState" ? "(blank resets all)" : "stateVarName"}
                onChange={(e) => updateStep(idx, { ...step, target: e.target.value || "" })}
              />
            </div>
          )}

          {step.kind === "runQuery" && (
            <div className="gap-1.5 flex flex-col">
              <Label className="text-[11px] text-muted-foreground">API Query</Label>
              {queries.length > 0 ? (
                <Select value={step.queryId} onValueChange={(v) => updateStep(idx, { ...step, queryId: v })}>
                  <SelectTrigger size="s" className="text-xs">
                    <SelectValue placeholder="Choose query" />
                  </SelectTrigger>
                  <SelectContent>
                    {queries.map((q) => (
                      <SelectItem key={q.id} value={q.id}>
                        {q.method} {q.id} ({q.targetAppId}:{q.path})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  size="s"
                  value={step.queryId}
                  placeholder="queryId"
                  onChange={(e) => updateStep(idx, { ...step, queryId: e.target.value })}
                />
              )}
            </div>
          )}

          {step.kind === "toast" && (
            <div className="gap-1.5 flex flex-col">
              <Label className="text-[11px] text-muted-foreground">Message (supports {"{{ ... }}"})</Label>
              <Input
                size="s"
                value={typeof step.message === "string" ? step.message : ""}
                placeholder="Saved {{ results.item.title }}!"
                onChange={(e) => updateStep(idx, { ...step, message: e.target.value })}
              />
            </div>
          )}

          {step.kind === "copy" && (
            <div className="gap-1.5 flex flex-col">
              <Label className="text-[11px] text-muted-foreground">Expression to Copy</Label>
              <Input
                size="s"
                className="font-mono text-xs"
                value={step.valueExpr}
                placeholder="results.item.id"
                onChange={(e) => updateStep(idx, { ...step, valueExpr: e.target.value })}
              />
            </div>
          )}

          {step.kind === "navigate" && (
            <div className="gap-1.5 flex flex-col">
              <Label className="text-[11px] text-muted-foreground">URL / Path (http, https, or relative)</Label>
              <Input
                size="s"
                className="font-mono text-xs"
                value={step.hrefExpr}
                placeholder="/spaces/docs or https://..."
                onChange={(e) => updateStep(idx, { ...step, hrefExpr: e.target.value })}
              />
              <label className="gap-2 flex items-center text-xs">
                <Switch
                  checked={Boolean(step.external)}
                  onCheckedChange={(checked) => updateStep(idx, { ...step, external: Boolean(checked) })}
                />
                <span>Open in new tab</span>
              </label>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
