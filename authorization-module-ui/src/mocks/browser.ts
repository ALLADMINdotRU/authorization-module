import { setupWorker } from "msw/browser"
import { createMockDatabase } from "./database"
import { parseResources } from "./api"
import { createMockHandlers } from "./handlers"

export const startMocks = async () => {
  const resources = parseResources(
    import.meta.env.VITE_MOCK_RESOURCES as string | undefined,
  )
  const sessionKey = "auth-module-mock-session"
  let userId: number | null = null
  try {
    const stored = sessionStorage.getItem(sessionKey)
    if (stored) userId = Number(stored) || null
  } catch {
    /* Storage is optional for mock sessions. */
  }
  const db = createMockDatabase(userId)
  const persistSession = (id: number | null) => {
    try {
      if (id === null) sessionStorage.removeItem(sessionKey)
      else sessionStorage.setItem(sessionKey, String(id))
    } catch {
      /* The in-memory session still works. */
    }
  }
  const latency = Math.max(
    0,
    Number(import.meta.env.VITE_MOCK_DELAY_MS ?? 150) || 0,
  )
  const worker = setupWorker(
    ...createMockHandlers(
      db,
      resources,
      import.meta.env.VITE_API_BASE_URL,
      latency,
      persistSession,
    ),
  )
  await worker.start({ onUnhandledRequest: "bypass" })
  console.info(
    `[mock API] ${resources.join(", ")}; 100 users, 50 groups, 30 roles, 30 LDAP servers. Other resources use the real API.`,
  )
}
