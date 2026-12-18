import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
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
  vi.unstubAllGlobals()
})

const users = { id: 2, name: "users", is_builtin: true }
const sales = { id: 104, name: "sales", is_builtin: false }
const openCreate = (failSave = false, failCatalog = false) => {
  const writes: { method: string; body: Record<string, unknown> }[] = []
  const pages: number[] = []
  let catalogAttempts = 0
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url)
    if (url.pathname.endsWith("/groups")) {
      catalogAttempts++
      if (failCatalog && catalogAttempts === 1)
        return Response.json({ detail: "Catalog unavailable" }, { status: 503 })
      const page = Number(url.searchParams.get("page"))
      pages.push(page)
      return Response.json({
        items: page === 1 ? [users] : [sales],
        page,
        pages: 2,
      })
    }
    if (request.method !== "GET") {
      const body = (await request.json()) as Record<string, unknown>
      writes.push({ method: request.method, body })
      if (failSave && writes.length === 1)
        return Response.json(
          { detail: "Group not found", code: "group_not_found" },
          { status: 404 },
        )
      return Response.json({ id: 7, ...body, groups: [users, sales] })
    }
    return Response.json({ items: [], pages: 0 })
  })
  render(
    <Provider store={makeStore()}>
      <MemoryRouter initialEntries={["/users/create"]}>
        <Routes>
          <Route path="/users/create" element={<UserFormPage />} />
          <Route path="/users" element={<h1>Saved</h1>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )
  return { writes, pages }
}

it("creates the user and chosen groups in one POST using all catalog pages", async () => {
  const form = openCreate()
  fireEvent.change(await screen.findByRole("textbox", { name: "Username" }), {
    target: { value: "new.user" },
  })
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  const base = await screen.findByRole("checkbox", {
    name: "users",
  })
  expect(base).toBeChecked()
  expect(base).toBeDisabled()
  fireEvent.click(screen.getByRole("checkbox", { name: "sales" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Saved")
  expect(form.pages).toEqual([1, 2])
  expect(form.writes).toHaveLength(1)
  expect(form.writes[0]).toMatchObject({
    method: "POST",
    body: { username: "new.user", group_ids: [2, 104] },
  })
})

it("omits group_ids when no additional groups are selected", async () => {
  const form = openCreate()
  fireEvent.change(await screen.findByRole("textbox", { name: "Username" }), {
    target: { value: "basic.user" },
  })
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  await screen.findByRole("checkbox", { name: "sales" })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Saved")
  expect(form.writes).toHaveLength(1)
  expect(form.writes[0].body).not.toHaveProperty("group_ids")
})

it("generates a visible password and saves it after hiding and switching tabs", async () => {
  const form = openCreate()
  fireEvent.change(await screen.findByRole("textbox", { name: "Username" }), {
    target: { value: "generated.user" },
  })
  fireEvent.click(screen.getByRole("button", { name: "Generate password" }))
  const password = screen.getByLabelText<HTMLInputElement>("Password")
  const generated = password.value
  expect(generated).toHaveLength(8)
  expect(generated).toMatch(/[a-z]/)
  expect(generated).toMatch(/[A-Z]/)
  expect(generated).toMatch(/[0-9]/)
  expect(generated).toMatch(
    /^[abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/,
  )
  expect(password).toHaveAttribute("type", "text")
  expect(
    password.closest(".MuiFormControl-root")?.querySelector("label"),
  ).toHaveAttribute("data-shrink", "true")
  fireEvent.click(screen.getByRole("button", { name: "Hide password" }))
  expect(password).toHaveAttribute("type", "password")
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  await screen.findByRole("checkbox", { name: "sales" })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Saved")
  expect(form.writes[0].body.password).toBe(generated)
})

it("shows the server error and preserves the fields and group selection on retry", async () => {
  const form = openCreate(true)
  fireEvent.change(await screen.findByRole("textbox", { name: "Username" }), {
    target: { value: "retry.user" },
  })
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "sales" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText(/Group not found/)
  fireEvent.click(screen.getByRole("tab", { name: "Details" }))
  expect(screen.getByRole("textbox", { name: "Username" })).toHaveValue(
    "retry.user",
  )
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  expect(screen.getByRole("checkbox", { name: "sales" })).toBeChecked()
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Saved")
  expect(form.writes).toHaveLength(2)
  expect(form.writes[0]).toEqual(form.writes[1])
})

it("retries catalog loading before allowing additional groups to be selected", async () => {
  openCreate(false, true)
  fireEvent.click(await screen.findByRole("tab", { name: "Groups" }))
  await screen.findByText("Catalog unavailable")
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(await screen.findByRole("checkbox", { name: "users" })).toBeChecked()
  expect(screen.getByRole("checkbox", { name: "sales" })).not.toBeChecked()
})

it("preserves fields and groups when switching tabs and saves from Details", async () => {
  const form = openCreate()
  fireEvent.change(await screen.findByRole("textbox", { name: "Username" }), {
    target: { value: "tabs.user" },
  })
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  expect(
    screen.queryByRole("textbox", { name: "Username" }),
  ).not.toBeInTheDocument()
  expect(await screen.findByRole("list", { name: "Groups" })).toBeVisible()
  fireEvent.click(await screen.findByRole("checkbox", { name: "sales" }))
  fireEvent.click(screen.getByRole("tab", { name: "Details" }))
  expect(screen.getByRole("textbox", { name: "Username" })).toHaveValue(
    "tabs.user",
  )
  expect(
    screen.queryByRole("checkbox", { name: "sales" }),
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  expect(screen.getByRole("checkbox", { name: "sales" })).toBeChecked()
  fireEvent.click(screen.getByRole("tab", { name: "Details" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Saved")
  expect(form.writes).toHaveLength(1)
  expect(form.writes[0].body).toMatchObject({
    username: "tabs.user",
    group_ids: [2, 104],
  })
})

it("returns to Details and focuses an invalid field when saving from Groups", async () => {
  const form = openCreate()
  fireEvent.click(await screen.findByRole("tab", { name: "Groups" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByText("Enter username")
  expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
    "aria-selected",
    "true",
  )
  await waitFor(() => {
    expect(screen.getByRole("textbox", { name: "Username" })).toHaveFocus()
  })
  expect(form.writes).toHaveLength(0)
})
