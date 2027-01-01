"use client"

import * as React from "react"
import {
  Alert,
  AlertBody,
  AlertHeader,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Textarea,
} from "@NamelessLiberty/hephaestus"
import { validateReliquarySchema } from "../engine/ast-utils"
import type { ReliquarySchema } from "../engine/types"

export interface JsonEditorDialogProps {
  open: boolean
  schema: ReliquarySchema
  onOpenChange: (open: boolean) => void
  onApply: (next: ReliquarySchema) => void
}

export function JsonEditorDialog({ open, schema, onOpenChange, onApply }: JsonEditorDialogProps) {
  const [text, setText] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (open) {
      setText(JSON.stringify(schema, null, 2))
      setError(null)
    }
  }, [open, schema])

  const handleApply = () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid JSON syntax.")
      return
    }
    const check = validateReliquarySchema(parsed)
    if (!check.ok) {
      setError(check.error)
      return
    }
    onApply(check.schema)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="l" className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Reliquary Schema JSON</DialogTitle>
          <DialogDescription>
            Edit, import, or export the validated v2 JSON schema. Expressions, forbidden props, URLs, and API rules are checked before applying.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert priority="high" className="mb-2">
            <AlertHeader>Schema Validation Failed</AlertHeader>
            <AlertBody className="font-mono text-xs">{error}</AlertBody>
          </Alert>
        )}

        <Textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            if (error) setError(null)
          }}
          className="h-96 font-mono text-xs"
          spellCheck={false}
        />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" variant="primary" onClick={handleApply}>
            Validate &amp; Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
