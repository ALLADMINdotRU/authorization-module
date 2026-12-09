import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { LdapServerFormPage } from "../pages/ldap-servers"
import { RoleFormPage } from "../pages/roles"
import { UserFormPage } from "../pages/users"
import i18n from "./i18n"
import { makeStore } from "./store"

vi.hoisted(() => {
  vi.stubEnv("VITE_API_BASE_URL", "http://localhost:8000")
})

beforeEach(async () => {
  await i18n.changeLanguage("en")
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each([
  {
    name: "user creation",
    path: "/users/create",
    method: "POST",
    apiPath: "/auth/admin/rest/users",
    fields: [["Username", "new-user"]],
  },
  {
    name: "user editing",
    path: "/users/7/edit",
    method: "PATCH",
    apiPath: "/auth/admin/rest/users/7",
    fields: [["Username", "changed-user"]],
  },
  {
    name: "role creation",
    path: "/roles/create",
    method: "POST",
    apiPath: "/auth/admin/rest/roles",
    fields: [["Name", "operator"]],
  },
  {
    name: "LDAP server creation",
    path: "/ldap-servers/create",
    method: "POST",
    apiPath: "/auth/admin/rest/ldap-servers",
    fields: [
      ["Name", "DC01"],
      ["Host", "ldap.test"],
    ],
  },
] as const)(
  "$name keeps the save error below the buttons throughout a retry",
  async ({ path, method, apiPath, fields }) => {
    let attempts = 0
    let finishRetry!: (response: Response) => void
    const retryResponse = new Promise<Response>(resolve => {
      finishRetry = resolve
    })
    const fetchMock = vi.fn((request: Request) => {
      const url = new URL(request.url)
      if (request.method === method && url.pathname === apiPath) {
        attempts += 1
        return attempts === 1
          ? Promise.resolve(
              Response.json({ detail: "Already exists" }, { status: 400 }),
            )
          : retryResponse
      }
      if (url.pathname === "/auth/admin/rest/permissions") {
        return Promise.resolve(Response.json([]))
      }
      if (url.pathname === "/auth/admin/rest/users/7") {
        return Promise.resolve(
          Response.json({
            id: 7,
            username: "existing-user",
            auth_method: "ldap",
            is_active: true,
          }),
        )
      }
      return Promise.resolve(
        Response.json({
          items: [],
          total: 0,
          page: 1,
          limit: 1,
          pages: 0,
        }),
      )
    })
    vi.stubGlobal("fetch", fetchMock)

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/users/create" element={<UserFormPage />} />
            <Route path="/users/:id/edit" element={<UserFormPage />} />
            <Route path="/roles/create" element={<RoleFormPage />} />
            <Route
              path="/ldap-servers/create"
              element={<LdapServerFormPage />}
            />
            <Route path="*" element={<h1>Saved</h1>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    )

    for (const [label, value] of fields) {
      fireEvent.change(await screen.findByRole("textbox", { name: label }), {
        target: { value },
      })
    }
    const save = screen.getByRole("button", { name: "Save" })
    await waitFor(() => {
      expect(save).toBeEnabled()
    })
    fireEvent.click(save)

    const message = await screen.findByText("Failed to save")
    expect(save.compareDocumentPosition(message)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    await waitFor(() => {
      expect(save).toBeEnabled()
    })
    fireEvent.click(save)
    await waitFor(() => {
      expect(attempts).toBe(2)
    })

    expect(save).toBeDisabled()
    expect(screen.getByText("Failed to save")).toBeVisible()
    expect(screen.getByRole("button", { name: "Save" })).toBe(save)
    for (const [label, value] of fields) {
      expect(screen.getByRole("textbox", { name: label })).toHaveValue(value)
    }

    finishRetry(Response.json({ id: 7, name: "Saved", permissions: [] }))
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeVisible()
    expect(attempts).toBe(2)
  },
)
