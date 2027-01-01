import { Suspense } from "react"
import { SpacesDirectory } from "../components/SpacesDirectory"

export default function Home() {
  return (
    <Suspense>
      <SpacesDirectory />
    </Suspense>
  )
}
