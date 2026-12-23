import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { UserFormPage } from "../pages/users"
import { RoleFormPage } from "../pages/roles"
import { createMockApi } from "../mocks/api"
import { createMockDatabase } from "../mocks/database"
import i18n from "./i18n"
import { makeStore } from "./store"

vi.hoisted(() => {
  vi.stubEnv("VITE_API_BASE_URL", "http://localhost:8000")
})
beforeEach(async () => {
  await i18n.changeLanguage("en")
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const open = (path: string, failAssignment = false) => {
  const db = createMockDatabase(1)
  const api = createMockApi(db, ["users", "groups", "roles", "permissions"])
  const writes: { path: string; body: Record<string, unknown> }[] = []
  let failed = false
  vi.stubGlobal("fetch", async (request: Request) => {
    const path = new URL(request.url).pathname
    if (request.method !== "GET") {
      writes.push({
        path,
        body: (await request.clone().json()) as Record<string, unknown>,
      })
      if (failAssignment && !failed && request.method === "PUT") {
        failed = true
        return Response.json(
          { detail: "Assignment unavailable" },
          { status: 503 },
        )
      }
    }
    const response = await api(request)
    if (!response) throw new Error(`Unexpected request: ${path}`)
    return response
  })
  render(
    <Provider store={makeStore()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/users/create" element={<UserFormPage />} />
          <Route path="/users/:id/edit" element={<UserFormPage />} />
          <Route path="/roles/create" element={<RoleFormPage />} />
          <Route path="/roles/:id/edit" element={<RoleFormPage />} />
          <Route path="/users" element={<h1>Saved</h1>} />
          <Route path="/roles" element={<h1>Saved</h1>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )
  return { db, writes }
}
const tab = async (name: string) => {
  fireEvent.click(await screen.findByRole("tab", { name }))
}
const save = () => {
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
}

it("creates a user with default membership and role plus roles selected across tabs", async () => {
  const { db, writes } = open("/users/create")
  fireEvent.change(await screen.findByRole("textbox", { name: "Username" }), {
    target: { value: "new.operator" },
  })
  await tab("Groups")
  expect(await screen.findByRole("checkbox", { name: "users" })).toBeChecked()
  await tab("Roles")
  const base = await screen.findByRole("checkbox", { name: "user" })
  await waitFor(() => {
    expect(base).toBeChecked()
    expect(base).toBeDisabled()
  })
  fireEvent.click(await screen.findByRole("checkbox", { name: "reader" }))
  await tab("Details")
  await tab("Roles")
  expect(await screen.findByRole("checkbox", { name: "reader" })).toBeChecked()
  save()
  await screen.findByText("Saved")
  expect(db.users.get(101)?.role_ids).toEqual([2, 3])
  expect(db.users.get(101)?.group_ids).toContain(1)
  expect(writes).toHaveLength(1)
  expect(writes[0].body.role_ids).toEqual([2, 3])
})

it("clears roles with explicit role_ids without changing groups", async () => {
  const { db, writes } = open("/users/10/edit")
  const groups = [...(db.users.get(10)?.group_ids ?? [])]
  await tab("Roles")
  fireEvent.click(await screen.findByRole("checkbox", { name: "user" }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "reader" }))
  await tab("Groups")
  save()
  await screen.findByText("Saved")
  expect(writes[0].body).toEqual({ role_ids: [] })
  expect(db.users.get(10)?.role_ids).toEqual([])
  expect(db.users.get(10)?.group_ids).toEqual(groups)
})

it("shows the last-admin error and retains the selection", async () => {
  open("/users/1/edit")
  await tab("Roles")
  fireEvent.click(await screen.findByRole("checkbox", { name: "admin" }))
  save()
  await screen.findByText(/Нельзя снять роль у последнего/)
  expect(screen.getByRole("checkbox", { name: "admin" })).not.toBeChecked()
  expect(screen.getByRole("checkbox", { name: "user" })).toBeChecked()
})

it("assigns role users across catalog pages and preserves their other roles", async () => {
  const { db } = open("/roles/5/edit")
  const original = [...(db.users.get(10)?.role_ids ?? [])]
  await tab("Users")
  fireEvent.click(await screen.findByRole("checkbox", { name: "user010" }))
  fireEvent.click(screen.getByRole("button", { name: "Go to page 2" }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "user021" }))
  await tab("Details")
  await tab("Users")
  expect(await screen.findByRole("checkbox", { name: "user010" })).toBeChecked()
  save()
  await screen.findByText("Saved")
  expect(db.users.get(10)?.role_ids).toEqual([...original, 5])
  expect(db.users.get(21)?.role_ids).toContain(5)
})

it("retries role creation membership without creating a duplicate role", async () => {
  const { db, writes } = open("/roles/create", true)
  fireEvent.change(await screen.findByRole("textbox", { name: "Name" }), {
    target: { value: "new.role" },
  })
  await tab("Users")
  fireEvent.click(await screen.findByRole("checkbox", { name: "user010" }))
  save()
  await screen.findByText(/Assignment unavailable/)
  expect(screen.getByRole("checkbox", { name: "user010" })).toBeChecked()
  save()
  await screen.findByText("Saved")
  expect(db.roles.size).toBe(31)
  expect(db.users.get(10)?.role_ids).toContain(31)
  expect(
    writes.filter(write => write.path === "/auth/admin/rest/roles"),
  ).toHaveLength(1)
})

it("omits role_ids when the original role selection is restored", async () => {
  const { writes } = open("/users/10/edit")
  await tab("Roles")
  fireEvent.click(await screen.findByRole("checkbox", { name: "reader" }))
  fireEvent.click(screen.getByRole("checkbox", { name: "reader" }))
  await tab("Details")
  fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), {
    target: { value: "Updated name" },
  })
  save()
  await screen.findByText("Saved")
  expect(writes[0].body).toEqual({ full_name: "Updated name" })
})

it("removes every user from a role using an explicit empty array", async () => {
  const { db, writes } = open("/roles/5/edit")
  const member = db.users.get(10)
  if (!member) throw new Error("Missing fixture")
  member.role_ids.push(5)
  await tab("Users")
  const checkbox = await screen.findByRole("checkbox", { name: "user010" })
  expect(checkbox).toBeChecked()
  fireEvent.click(checkbox)
  save()
  await screen.findByText("Saved")
  expect(writes.at(-1)?.body).toEqual({ user_ids: [] })
  expect(db.users.get(10)?.role_ids).not.toContain(5)
})
