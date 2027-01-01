declare const process: { env?: Record<string, string | undefined> }

/**
 * Client-safe metadata allow-listed from root `reliquary.json` and inlined via `NEXT_PUBLIC_APP_CONFIG`.
 */
export interface PublicAppMeta {
  id: string
  name: string
  shortName: string
  version: string
  description: string
  gradient: string
}

const fallbackMeta: PublicAppMeta = {
  id: "reliquary",
  name: "Reliquary",
  shortName: "Rlqry",
  version: "0.1.0",
  description: "Self hosted documentation engine",
  gradient: "linear-gradient(135deg, #EAD9FF 0%, #B67CFF 30%, #7B1FD6 58%, #3F1A8C 82%, #1F0B4D 100%)",
}

function readAppMeta(): PublicAppMeta {
  const raw = typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_APP_CONFIG : undefined
  if (!raw) return fallbackMeta
  try {
    const parsed = JSON.parse(raw) as Partial<PublicAppMeta>
    // Never let a host app's NEXT_PUBLIC_APP_CONFIG overwrite this sibling library's identity
    if (parsed.id && parsed.id !== fallbackMeta.id) return fallbackMeta
    return {
      id: parsed.id ?? fallbackMeta.id,
      name: parsed.name ?? fallbackMeta.name,
      shortName: parsed.shortName ?? fallbackMeta.shortName,
      version: parsed.version ?? fallbackMeta.version,
      description: parsed.description ?? fallbackMeta.description,
      gradient: parsed.gradient ?? fallbackMeta.gradient,
    }
  } catch {
    return fallbackMeta
  }
}

export const appMeta: PublicAppMeta = readAppMeta()
