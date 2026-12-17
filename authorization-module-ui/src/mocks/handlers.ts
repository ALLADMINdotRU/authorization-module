import { delay, http, passthrough } from "msw"
import { createMockApi } from "./api"
import type { MockDatabase, MockResource } from "./database"

export const createMockHandlers = (
  db: MockDatabase,
  resources: MockResource[],
  baseUrl = "",
  latency = 150,
  onSessionChange?: (id: number | null) => void,
) => {
  const handle = createMockApi(db, resources, onSessionChange)
  return [
    http.all(`${baseUrl.replace(/\/$/, "")}/auth/*`, async ({ request }) => {
      const response = await handle(request)
      if (!response) return passthrough()
      if (latency > 0) await delay(latency)
      return response
    }),
  ]
}
