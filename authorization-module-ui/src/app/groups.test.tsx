import { createTheme, ThemeProvider } from "@mui/material"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { GroupFormPage, GroupsPage } from "../pages/groups"
import i18n from "./i18n"
import { makeStore } from "./store"

vi.hoisted(() => {
  vi.stubEnv("VITE_API_BASE_URL", "http://localhost:8000")
})

const root = "/auth/admin/rest"
const group = {
  id: 7,
  name: "team",
  description: "Team description",
  is_builtin: false,
}
const member = { id: 10, username: "ivan", full_name: "Ivan" }
type Write = { method: string; path: string; body: unknown }

beforeEach(async () => {
  await i18n.changeLanguage("en")
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const openForm = (
  options: {
    create?: boolean
    builtin?: boolean
    failUsersOnce?: boolean
    failMembership?: boolean
    failCatalog?: boolean
    duplicate?: boolean
  } = {},
) => {
  const writes: Write[] = []
  const reads: string[] = []
  let users = options.create ? [] : [member]
  let currentGroup = { ...group, is_builtin: options.builtin ?? false }
  let userAttempts = 0
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url)
    const path = url.pathname
    if (request.method !== "GET") {
      const body = (await request.json()) as Record<string, unknown>
      writes.push({ method: request.method, path, body })
      if (options.duplicate && request.method === "POST")
        return Response.json(
          { detail: "Group already exists" },
          { status: 400 },
        )
      if (path.endsWith("/users")) {
        userAttempts++
        if (options.failUsersOnce && userAttempts === 1)
          return Response.json({ detail: "Members not saved" }, { status: 503 })
        users = (body.user_ids as number[]).map(id => ({ ...member, id }))
        return Response.json({ users })
      }
      currentGroup = { ...currentGroup, ...body }
      return Response.json(currentGroup)
    }
    reads.push(`${path}?${url.searchParams.toString()}`)
    if (path === `${root}/groups/7/users`) {
      if (options.failMembership)
        return Response.json(
          { detail: "Membership unavailable" },
          { status: 503 },
        )
      return Response.json({ users })
    }
    if (path === `${root}/groups/7`) return Response.json(currentGroup)
    if (options.failCatalog)
      return Response.json({ detail: "Catalog unavailable" }, { status: 503 })
    const page = Number(url.searchParams.get("page"))
    return Response.json({
      items: page === 2 ? [{ id: 21, username: "anna" }] : [member],
      page,
      total: 21,
      pages: 2,
      limit: 20,
    })
  })
  render(
    <Provider store={makeStore()}>
      <MemoryRouter
        initialEntries={[options.create ? "/groups/create" : "/groups/7/edit"]}
      >
        <Routes>
          <Route path="/groups/create" element={<GroupFormPage />} />
          <Route path="/groups/:id/edit" element={<GroupFormPage />} />
          <Route path="/groups" element={<h1>Saved</h1>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )
  return {
    writes,
    reads,
    save: () => fireEvent.click(screen.getByRole("button", { name: "Save" })),
  }
}

it("creates a group and retries only the failed assignment without creating it again", async () => {
  const form = openForm({ create: true, failUsersOnce: true })
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: " New team " },
  })
  fireEvent.click(await screen.findByRole("checkbox", { name: "ivan" }))
  form.save()
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Some changes have been saved",
  )
  expect(screen.getByRole("checkbox", { name: "ivan" })).toBeChecked()
  expect(screen.getByRole("checkbox", { name: "ivan" })).toBeEnabled()
  form.save()
  await screen.findByText("Saved")
  expect(form.writes).toEqual([
    {
      method: "POST",
      path: `${root}/groups`,
      body: { name: "New team", description: null },
    },
    { method: "PUT", path: `${root}/groups/7/users`, body: { user_ids: [10] } },
    { method: "PUT", path: `${root}/groups/7/users`, body: { user_ids: [10] } },
  ])
})

it("prevents renaming a built-in group and clears its description without sending name", async () => {
  const form = openForm({ builtin: true })
  expect(await screen.findByRole("textbox", { name: "Name" })).toBeDisabled()
  fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
    target: { value: "" },
  })
  form.save()
  await screen.findByText("Saved")
  expect(form.reads.every(path => !path.includes("/roles"))).toBe(true)
  expect(form.writes).toEqual([
    { method: "PATCH", path: `${root}/groups/7`, body: { description: "" } },
  ])
})

it("replaces memberships with explicit empty arrays when all selections are removed", async () => {
  const form = openForm()
  fireEvent.click(await screen.findByRole("checkbox", { name: "ivan" }))
  form.save()
  await screen.findByText("Saved")
  expect(form.writes).toEqual([
    { method: "PUT", path: `${root}/groups/7/users`, body: { user_ids: [] } },
  ])
})

it("keeps existing members when adding one from another catalog page", async () => {
  const form = openForm()
  expect(await screen.findByRole("checkbox", { name: "ivan" })).toBeChecked()
  fireEvent.click(await screen.findByRole("button", { name: "Go to page 2" }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "anna" }))
  expect(
    screen.queryByRole("checkbox", { name: "ivan" }),
  ).not.toBeInTheDocument()
  expect(screen.queryByText("Selected")).not.toBeInTheDocument()
  form.save()
  await screen.findByText("Saved")
  expect(form.writes).toEqual([
    {
      method: "PUT",
      path: `${root}/groups/7/users`,
      body: { user_ids: [10, 21] },
    },
  ])
  expect(form.reads.some(path => path.includes("page=2"))).toBe(true)
})

it("keeps checkboxes in sync when returning to a page and removing a member", async () => {
  const form = openForm()
  fireEvent.click(await screen.findByRole("button", { name: "Go to page 2" }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "anna" }))
  fireEvent.click(screen.getByRole("button", { name: "Go to page 1" }))
  const ivan = await screen.findByRole("checkbox", { name: "ivan" })
  expect(ivan).toBeChecked()
  fireEvent.click(ivan)
  expect(ivan).not.toBeChecked()
  fireEvent.click(screen.getByRole("button", { name: "Go to page 2" }))
  expect(await screen.findByRole("checkbox", { name: "anna" })).toBeChecked()
  form.save()
  await screen.findByText("Saved")
  expect(form.writes[0].body).toEqual({ user_ids: [21] })
})

it("does not offer saving when current membership failed to load", async () => {
  const form = openForm({ failMembership: true })
  await screen.findByText("Membership unavailable")
  expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument()
  expect(form.writes).toEqual([])
})

it("can edit details when catalogs fail without clearing assigned members", async () => {
  const form = openForm({ failCatalog: true })
  fireEvent.change(await screen.findByRole("textbox", { name: "Name" }), {
    target: { value: "renamed" },
  })
  await screen.findAllByText("Catalog unavailable")
  expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled()
  form.save()
  await screen.findByText("Saved")
  expect(form.writes).toEqual([
    { method: "PATCH", path: `${root}/groups/7`, body: { name: "renamed" } },
  ])
})

it("shows duplicate-name errors and retains the entered form", async () => {
  const form = openForm({ create: true, duplicate: true })
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "duplicate" },
  })
  form.save()
  await screen.findByText("Group already exists")
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("duplicate")
  expect(form.writes).toHaveLength(1)
})

it.each([false, true])(
  "hides deletion for built-in groups and confirms ordinary group deletion (mobile: %s)",
  async mobile => {
    vi.stubGlobal("matchMedia", () => ({
      matches: mobile,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    let deleted = false
    const fetchMock = vi.fn((request: Request) => {
      if (request.method === "DELETE") {
        deleted = true
        return Promise.resolve(new Response(null, { status: 204 }))
      }
      const items = [
        { ...group, id: 1, name: "admins", is_builtin: true },
        ...(deleted ? [] : [group]),
      ]
      return Promise.resolve(
        Response.json({
          items,
          page: 1,
          pages: 1,
          total: items.length,
          limit: 20,
        }),
      )
    })
    vi.stubGlobal("fetch", fetchMock)
    render(
      <Provider store={makeStore()}>
        <ThemeProvider theme={createTheme()}>
          <MemoryRouter>
            <GroupsPage />
          </MemoryRouter>
        </ThemeProvider>
      </Provider>,
    )
    await screen.findByText("admins")
    expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(1)
    expect(screen.getAllByRole("link", { name: "Edit" })).toHaveLength(2)
    fireEvent.click(screen.getByRole("button", { name: "Delete" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/Users will remain/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }))
    await waitFor(() =>
      expect(screen.queryByText("team")).not.toBeInTheDocument(),
    )
    expect(
      fetchMock.mock.calls
        .filter(([request]) => request.method === "DELETE")
        .map(([request]) => new URL(request.url).pathname),
    ).toEqual([`${root}/groups/7`])
  },
)
