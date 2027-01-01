import type { ReliquarySchema } from "./types"

export interface ReliquaryTemplate {
  id: string
  name: string
  description: string
  icon: string
  schema: ReliquarySchema
}

export const RELIQUARY_TEMPLATES: readonly ReliquaryTemplate[] = [
  {
    id: "blank",
    name: "Interactive Canvas",
    description: "Minimal reactive page with state, action button, and i18n dictionary starter.",
    icon: "IconSparkles",
    schema: {
      version: 2,
      meta: {
        title: "New Interactive Page",
        description: "Built with Reliquary v2",
        icon: "IconFileText",
      },
      config: {
        enabledProviders: [],
        showProviderComponents: false,
        maxWidth: "xl",
        padding: "page",
      },
      state: [
        { name: "count", type: "number", initialValue: 0, persist: "none" },
      ],
      queries: [],
      i18n: {
        defaultLocale: "en",
        enabledLocales: ["en"],
        messages: {
          en: {
            welcome: "Welcome to Reliquary",
            subtitle: "Toggle Edit Mode to inspect props, wire state, call Elysia APIs, and add translations.",
            increment: "Increment counter",
          },
        },
      },
      root: {
        id: "root",
        type: "Stack",
        props: { direction: "column", gap: "l" },
        children: [
          {
            id: "hero_header",
            type: "Header",
            props: { size: "l" },
            children: ["{{ t.welcome }}"],
          },
          {
            id: "hero_sub",
            type: "Text",
            props: { variant: "muted" },
            children: ["{{ t.subtitle }}"],
          },
          {
            id: "demo_card",
            type: "Card",
            children: [
              {
                id: "demo_card_header",
                type: "CardHeader",
                children: [
                  {
                    id: "demo_card_title",
                    type: "CardTitle",
                    children: ["Reactive State Demo"],
                  },
                  {
                    id: "demo_card_desc",
                    type: "CardDescription",
                    children: ["Current count: {{ state.count }}"],
                  },
                ],
              },
              {
                id: "demo_card_content",
                type: "CardContent",
                children: [
                  {
                    id: "demo_btn_stack",
                    type: "Stack",
                    props: { direction: "row", gap: "s", align: "center" },
                    children: [
                      {
                        id: "inc_btn",
                        type: "Button",
                        props: { variant: "primary" },
                        events: {
                          onClick: [
                            { id: "act_inc", kind: "setState", target: "count", valueExpr: "state.count + 1" },
                          ],
                        },
                        children: ["{{ t.increment }}"],
                      },
                      {
                        id: "reset_btn",
                        type: "Button",
                        props: { variant: "outline" },
                        events: {
                          onClick: [
                            { id: "act_reset", kind: "resetState", target: "count" },
                          ],
                        },
                        children: ["Reset"],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  },
  {
    id: "api-dashboard",
    name: "Elysia API Dashboard",
    description: "Pre-wired GET /apps discovery query displaying live NamelessLiberty services with $each.",
    icon: "IconLayoutGrid",
    schema: {
      version: 2,
      meta: {
        title: "Service Mesh Dashboard",
        description: "Live status of discovered NamelessLiberty apps",
        icon: "IconLayoutGrid",
      },
      config: {
        enabledProviders: [],
        showProviderComponents: false,
        maxWidth: "2xl",
        padding: "page",
      },
      state: [
        { name: "filter", type: "string", initialValue: "", persist: "none" },
      ],
      queries: [
        {
          id: "mesh",
          targetAppId: "eleuthia",
          method: "GET",
          path: "/apps",
          trigger: "onLoad",
        },
      ],
      i18n: {
        defaultLocale: "en",
        enabledLocales: ["en"],
        messages: {
          en: {
            heading: "Connected NamelessLiberty Apps",
            subheading: "Total online: {{ results.mesh.apps | length }}",
            refresh: "Refresh Services",
          },
        },
      },
      root: {
        id: "root",
        type: "Stack",
        props: { direction: "column", gap: "l" },
        children: [
          {
            id: "top_row",
            type: "Stack",
            props: { direction: "row", gap: "m", align: "center", justify: "between" },
            children: [
              {
                id: "titles",
                type: "Stack",
                props: { direction: "column", gap: "xs" },
                children: [
                  { id: "h", type: "Header", props: { size: "l" }, children: ["{{ t.heading }}"] },
                  { id: "sub", type: "Text", props: { variant: "muted" }, children: ["{{ t.subheading }}"] },
                ],
              },
              {
                id: "refresh_btn",
                type: "Button",
                props: { variant: "outline" },
                events: {
                  onClick: [
                    { id: "r1", kind: "runQuery", queryId: "mesh" },
                    { id: "r2", kind: "toast", message: "Mesh refreshed", priority: "low" },
                  ],
                },
                children: ["{{ t.refresh }}"],
              },
            ],
          },
          {
            id: "app_grid",
            type: "Grid",
            props: { columns: 3, gap: "m" },
            children: [
              {
                id: "app_card",
                type: "Card",
                $each: {
                  source: "results.mesh.apps",
                  as: "svc",
                  keyExpr: "svc.id",
                },
                children: [
                  {
                    id: "app_card_h",
                    type: "CardHeader",
                    children: [
                      { id: "app_card_t", type: "CardTitle", children: ["{{ svc.name }}"] },
                      { id: "app_card_d", type: "CardDescription", children: ["{{ svc.description | default('NamelessLiberty service') }}"] },
                    ],
                  },
                  {
                    id: "app_card_c",
                    type: "CardContent",
                    children: [
                      { id: "app_badge", type: "Badge", props: { variant: "secondary" }, children: ["v{{ svc.version | default('0.1.0') }}"] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  },
  {
    id: "docs-page",
    name: "Documentation Page",
    description: "Structured guide layout with callout banner, markdown content, and code block.",
    icon: "IconBook",
    schema: {
      version: 2,
      meta: {
        title: "Documentation Page",
        description: "Structured documentation with callouts and code",
        icon: "IconBook",
      },
      config: {
        enabledProviders: [],
        showProviderComponents: false,
        maxWidth: "lg",
        padding: "page",
      },
      state: [],
      queries: [],
      i18n: {
        defaultLocale: "en",
        enabledLocales: ["en"],
        messages: { en: {} },
      },
      root: {
        id: "root",
        type: "Stack",
        props: { direction: "column", gap: "l" },
        children: [
          { id: "doc_title", type: "Header", props: { size: "xl" }, children: ["Getting Started"] },
          {
            id: "doc_alert",
            type: "Alert",
            props: { priority: "low" },
            children: [
              { id: "doc_alert_h", type: "AlertHeader", children: ["Interactive Docs"] },
              { id: "doc_alert_b", type: "AlertBody", children: ["Combine rich documentation blocks with live Elysia API calls and reactive components."] },
            ],
          },
          {
            id: "doc_md",
            type: "Markdown",
            props: {
              content: "## Overview\n\nEdit this block directly in **Build Mode** to author guides, API references, or interactive runbooks.",
            },
          },
        ],
      },
    },
  },
]
