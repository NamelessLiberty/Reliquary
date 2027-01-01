import { Suspense } from "react"
import { SpacePageWorkspace } from "../../../../components/SpacePageWorkspace"

async function SpaceRouteLoader({
  params,
}: {
  params: Promise<{ spaceSlug: string; pageSlug?: string[] }>
}) {
  const { spaceSlug, pageSlug } = await params
  return <SpacePageWorkspace spaceSlug={spaceSlug} pageSlug={pageSlug?.[0]} />
}

export default function SpaceRoutePage({
  params,
}: {
  params: Promise<{ spaceSlug: string; pageSlug?: string[] }>
}) {
  return (
    <Suspense>
      <SpaceRouteLoader params={params} />
    </Suspense>
  )
}
