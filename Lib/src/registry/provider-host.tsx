"use client"

import * as React from "react"
import { Alert, AlertBody, AlertControls, AlertHeader, Button, Spinner } from "@NamelessLiberty/hephaestus"
import type { ReliquaryProviderRegistration } from "./registry-runtime"

export interface ReliquaryProviderHostProps {
  enabledProviders: string[]
  providerRegistry?: ReliquaryProviderRegistration[]
  children: React.ReactNode
}

export function ReliquaryProviderHost({
  enabledProviders,
  providerRegistry = [],
  children,
}: ReliquaryProviderHostProps) {
  const [loadedProviders, setLoadedProviders] = React.useState<
    Array<{ appId: string; Component: React.ComponentType<{ children: React.ReactNode }> }>
  >([])
  const [loading, setLoading] = React.useState(false)

  const key = enabledProviders.slice().sort().join(",")

  React.useEffect(() => {
    let cancelled = false
    const matching = providerRegistry.filter((p) => enabledProviders.includes(p.appId))
    if (matching.length === 0) {
      setLoadedProviders([])
      setLoading(false)
      return
    }
    setLoading(true)
    Promise.all(
      matching.map(async (reg) => ({
        appId: reg.appId,
        Component: await reg.loader(),
      })),
    )
      .then((list) => {
        if (!cancelled) setLoadedProviders(list)
      })
      .catch((err) => {
        console.error("[Reliquary] Failed to load page provider:", err)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [key, providerRegistry])

  if (loading && loadedProviders.length === 0 && enabledProviders.length > 0) {
    return (
      <div className="gap-2 p-6 flex items-center justify-center text-sm text-muted-foreground">
        <Spinner size="s" />
        <span>Loading page providers…</span>
      </div>
    )
  }

  return loadedProviders.reduceRight<React.ReactNode>(
    (acc, { appId, Component }) => <Component key={appId}>{acc}</Component>,
    children,
  )
}

export interface ReliquaryNodeErrorBoundaryProps {
  nodeType: string
  sourceApp?: string
  isEditing?: boolean
  onEnableProvider?: (appId: string) => void
  children: React.ReactNode
}

interface BoundaryState {
  error: Error | null
}

export class ReliquaryNodeErrorBoundary extends React.Component<
  ReliquaryNodeErrorBoundaryProps,
  BoundaryState
> {
  constructor(props: ReliquaryNodeErrorBoundaryProps) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  componentDidUpdate(prevProps: ReliquaryNodeErrorBoundaryProps) {
    if (prevProps.nodeType !== this.props.nodeType && this.state.error) {
      this.setState({ error: null })
    }
  }

  render() {
    if (!this.state.error) return this.props.children

    const msg = this.state.error.message || "Render error"
    const looksLikeProviderMissing =
      /Provider|context|Context|must be used within/i.test(msg) &&
      this.props.sourceApp &&
      this.props.sourceApp !== "hephaestus"

    return (
      <Alert priority="high" className="my-1">
        <AlertHeader>Failed to render {this.props.nodeType}</AlertHeader>
        <AlertBody className="text-xs">{msg}</AlertBody>
        {this.props.isEditing && (
          <AlertControls>
            {looksLikeProviderMissing && this.props.onEnableProvider && this.props.sourceApp && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  this.props.onEnableProvider?.(this.props.sourceApp!)
                  this.setState({ error: null })
                }}
              >
                Enable {this.props.sourceApp} Provider
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => this.setState({ error: null })}
            >
              Retry
            </Button>
          </AlertControls>
        )}
      </Alert>
    )
  }
}
