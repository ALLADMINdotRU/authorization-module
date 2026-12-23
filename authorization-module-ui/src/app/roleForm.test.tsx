import { fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { RoleFormPage } from "../pages/roles"
import i18n from "./i18n"
import { makeStore } from "./store"

vi.hoisted(() => {
  vi.stubEnv("VITE_API_BASE_URL", "http://localhost:8000")
})

const usersView = "auth.users.view"
const usersEdit = "auth.users.edit"
const ldapView = "auth.ldap-servers.view"
const legacyPermission = "auth.legacy.view"
const rolesPath = "/auth/admin/rest/roles"

beforeEach(async () => {
  await i18n.changeLanguage("en")
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const renderRoleForm = (path: string) => {
  const fetchMock = vi.fn((request: Request) => {
    const url = new URL(request.url)

    if (url.pathname === "/auth/admin/rest/permissions") {
      return Promise.resolve(
        Response.json(
          [usersView, usersEdit, ldapView, usersView].map(name => ({ name })),
        ),
      )
    }

    if (request.method === "GET" && url.pathname === `${rolesPath}/7`) {
      return Promise.resolve(
        Response.json({
          id: 7,
          name: "operator",
          description: null,
          permissions: [usersView, usersEdit, legacyPermission],
        }),
      )
    }

    return Promise.resolve(
      Response.json({ id: 7, name: "operator", permissions: [] }),
    )
  })
  vi.stubGlobal("fetch", fetchMock)

  render(
    <Provider store={makeStore()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/roles/create" element={<RoleFormPage />} />
          <Route path="/roles/:id/edit" element={<RoleFormPage />} />
          <Route path="/roles" element={<h1>Roles list</h1>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )

  return fetchMock
}

it("creates the role with the selected group in a single request", async () => {
  const fetchMock = renderRoleForm("/roles/create")
  const group = await screen.findByRole("checkbox", {
    name: "Select all permissions for auth.users",
  })
  const expand = screen.getByRole("button", { name: "Expand auth.users" })
  expect(expand).toHaveAttribute("aria-expanded", "false")
  expect(screen.queryByRole("checkbox", { name: usersView })).toBeNull()
  fireEvent.click(expand)
  expect(expand).toHaveAttribute("aria-expanded", "true")

  const view = await screen.findByRole("checkbox", { name: usersView })
  const edit = screen.getByRole("checkbox", { name: usersEdit })

  fireEvent.click(view)
  expect(group).toBePartiallyChecked()
  fireEvent.click(group)
  expect(group).toBeChecked()
  expect(view).toBeChecked()
  expect(edit).toBeChecked()

  fireEvent.click(screen.getByRole("button", { name: "Collapse auth.users" }))
  expect(screen.queryByRole("checkbox", { name: usersView })).toBeNull()
  expect(group).toBeChecked()
  fireEvent.click(
    screen.getByRole("button", { name: "Expand auth.ldap-servers" }),
  )
  expect(
    await screen.findByRole("checkbox", { name: ldapView }),
  ).not.toBeChecked()

  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "operator" },
  })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(
    await screen.findByRole("heading", { name: "Roles list" }),
  ).toBeVisible()

  const requests = fetchMock.mock.calls.map(([request]) => request)
  const writes = requests.filter(request => request.method !== "GET")
  expect(writes).toHaveLength(1)
  expect(writes[0].method).toBe("POST")
  expect(new URL(writes[0].url).pathname).toBe(rolesPath)
  expect(await writes[0].json()).toEqual({
    name: "operator",
    description: null,
    permissions: [usersEdit, usersView],
  })
})

it("loads the role rights and saves a cleared group with PATCH", async () => {
  const fetchMock = renderRoleForm("/roles/7/edit")
  const group = await screen.findByRole("checkbox", {
    name: "Select all permissions for auth.users",
  })
  fireEvent.click(screen.getByRole("button", { name: "Expand auth.legacy" }))
  const legacy = await screen.findByRole("checkbox", { name: legacyPermission })
  expect(group).toBeChecked()
  expect(legacy).toBeChecked()

  fireEvent.click(group)
  fireEvent.click(screen.getByRole("button", { name: "Expand auth.users" }))
  expect(
    await screen.findByRole("checkbox", { name: usersView }),
  ).not.toBeChecked()
  expect(screen.getByRole("checkbox", { name: usersEdit })).not.toBeChecked()
  expect(legacy).toBeChecked()
  fireEvent.click(legacy)
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(
    await screen.findByRole("heading", { name: "Roles list" }),
  ).toBeVisible()

  const roleRequests = fetchMock.mock.calls
    .map(([request]) => request)
    .filter(request => new URL(request.url).pathname.startsWith(rolesPath))
  expect(roleRequests.map(request => request.method)).toEqual([
    "GET",
    "PATCH",
    "GET",
  ])
  const patch = roleRequests[1]
  expect(new URL(patch.url).pathname).toBe(`${rolesPath}/7`)
  expect(await patch.json()).toEqual({
    name: "operator",
    description: null,
    permissions: [],
  })
})
