import { createTheme, ThemeProvider } from "@mui/material"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LdapServersPage, LdapUsersPage } from "../pages/ldap-servers"
import { RolesPage } from "../pages/roles"
import { GroupsPage } from "../pages/groups"
import { UsersPage } from "../pages/users"
import { NotificationSnackbar } from "../shared/notifications/ui/NotificationSnackbar"
import i18n from "./i18n"
import { makeStore } from "./store"

vi.hoisted(() => {
  vi.stubEnv("VITE_API_BASE_URL", "http://localhost:8000")
})

const theme = createTheme()

beforeEach(async () => {
  await i18n.changeLanguage("en")
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderList = (
  page: React.ReactElement,
  response: Response,
  isMobile: boolean,
  initialEntry = "/",
) => {
  vi.stubGlobal("matchMedia", () => ({
    matches: isMobile,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  const fetchMock = vi.fn().mockResolvedValueOnce(response)
  vi.stubGlobal("fetch", fetchMock)

  render(
    <Provider store={makeStore()}>
      <ThemeProvider theme={theme}>
        <MemoryRouter initialEntries={[initialEntry]}>{page}</MemoryRouter>
        <NotificationSnackbar />
      </ThemeProvider>
    </Provider>,
  )

  return fetchMock
}

it("requests just the selected users page and resets it when showing deleted users", async () => {
  const firstPage = {
    items: [{ id: 1, username: "first", is_active: true }],
    total: 101,
    page: 1,
    pages: 6,
    limit: 20,
  }
  const fetchMock = renderList(<UsersPage />, Response.json(firstPage), false)
  fetchMock
    .mockResolvedValueOnce(
      Response.json({
        ...firstPage,
        page: 2,
        items: [{ id: 21, username: "next" }],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ...firstPage,
        items: [{ id: 2, username: "removed", is_deleted: true }],
      }),
    )

  fireEvent.click(await screen.findByRole("button", { name: "Next page" }))
  expect(await screen.findByText("next")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("checkbox", { name: "Show deleted users" }))
  expect(await screen.findByText("removed")).toBeInTheDocument()
  const requests = fetchMock.mock.calls.map(([request]) => {
    const params = new URL((request as Request).url).searchParams
    return [
      params.get("page"),
      params.get("limit"),
      params.get("include_deleted"),
    ]
  })
  expect(requests).toEqual([
    ["1", "20", "false"],
    ["2", "20", "false"],
    ["1", "20", "true"],
  ])
})

it.each([false, true])(
  "keeps the LDAP menu actions tied to the selected server (mobile: %s)",
  async mobile => {
    const items = [1, 2].map(id => ({
      id,
      name: "Server " + String(id),
      host: "dc.test",
      port: 636,
      priority: id,
      is_active: true,
      use_ssl: true,
    }))
    const fetchMock = renderList(
      <LdapServersPage />,
      Response.json({ items, total: 2, page: 1, limit: 20, pages: 1 }),
      mobile,
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, message: "Connected" }),
    )
    const menu = await screen.findByRole("button", {
      name: "Actions for Server 2",
    })
    expect(screen.getAllByRole("link", { name: "Users" })[1]).toHaveAttribute(
      "href",
      "/ldap-servers/2/users",
    )
    fireEvent.click(menu)
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Test connection" }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Server 2 · Connected",
    )
    const request = fetchMock.mock.calls[1][0] as Request
    expect(request.method).toBe("POST")
    expect(new URL(request.url).pathname).toBe(
      "/auth/admin/rest/ldap-servers/2/test",
    )
    fireEvent.click(menu)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("Server 2")
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(fetchMock).toHaveBeenCalledTimes(2)
  },
)

describe.each([false, true])("user deletion (mobile: %s)", isMobile => {
  it.each([
    {
      status: 400,
      detail: "Cannot delete your own account",
      message: "Cannot delete your own account",
    },
    { status: 403, detail: "Forbidden", message: "Insufficient permissions" },
    {
      status: 503,
      detail: "Service unavailable",
      message: "Service unavailable",
    },
    { status: 500, detail: undefined, message: "Failed to delete user" },
  ])(
    "closes before the response and shows one notification for $status",
    async ({ status, detail, message }) => {
      const fetchMock = renderList(
        <UsersPage />,
        Response.json({
          items: [{ id: 7, username: "test.user", is_active: true }],
          total: 1,
          page: 1,
          limit: 20,
          pages: 1,
        }),
        isMobile,
      )
      let finish!: (response: Response) => void
      fetchMock.mockImplementationOnce(
        () =>
          new Promise<Response>(resolve => {
            finish = resolve
          }),
      )
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }))
      const dialog = await screen.findByRole("dialog")
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }))
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      )
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })
      const request = fetchMock.mock.calls[1][0] as Request
      expect(request.method).toBe("DELETE")
      expect(new URL(request.url).pathname).toBe("/auth/admin/rest/users/7")
      finish(Response.json({ detail }, { status }))
      expect(await screen.findByRole("alert")).toHaveTextContent(message)
      expect(screen.getAllByRole("alert")).toHaveLength(1)
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      expect(screen.getByRole("link", { name: "Edit" })).toBeInTheDocument()
    },
  )
})

describe.each([
  {
    name: "users",
    Page: UsersPage,
    item: { id: 1, username: "test.user", is_active: true },
  },
  { name: "roles", Page: RolesPage, item: { id: 1, name: "Test role" } },
  {
    name: "groups",
    Page: GroupsPage,
    item: { id: 1, name: "Test group", is_builtin: false },
  },
  {
    name: "LDAP servers",
    Page: LdapServersPage,
    item: { id: 1, name: "Test server", host: "ldap.test", port: 389 },
  },
])("$name list", ({ name, Page, item }) => {
  describe.each([
    { viewport: "desktop", isMobile: false },
    { viewport: "mobile", isMobile: true },
  ])("$viewport", ({ isMobile }) => {
    const listControl = isMobile ? "article" : "table"

    it("hides the list and actions while loading and after access is denied", async () => {
      const detail = "Недостаточно прав (требуется роль admin)"
      renderList(<Page />, Response.json({ detail }, { status: 403 }), isMobile)

      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
      expect(screen.queryByRole(listControl)).not.toBeInTheDocument()
      expect(
        screen.queryByRole("link", { name: "Create" }),
      ).not.toBeInTheDocument()

      expect(
        await screen.findByRole("img", { name: "Insufficient permissions" }),
      ).toBeInTheDocument()
      expect(screen.queryByText(detail)).not.toBeInTheDocument()
      expect(screen.getAllByRole("alert")).toHaveLength(1)
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Insufficient permissions",
      )
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
      expect(
        screen.queryByText(`Failed to load ${name}`),
      ).not.toBeInTheDocument()
      expect(screen.queryByRole(listControl)).not.toBeInTheDocument()
      expect(
        screen.queryByRole("link", { name: "Create" }),
      ).not.toBeInTheDocument()
    })

    it("shows the list and actions after a successful response", async () => {
      renderList(
        <Page />,
        Response.json({
          items: [item],
          total: 1,
          page: 1,
          limit: 20,
          pages: 1,
        }),
        isMobile,
      )

      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
      expect(await screen.findByRole(listControl)).toBeInTheDocument()
      expect(screen.queryByText("Sort by")).not.toBeInTheDocument()
      expect(screen.getByRole("link", { name: "Create" })).toBeInTheDocument()
    })

    it("keeps the error details for failures other than 403", async () => {
      const detail = "Service unavailable"
      renderList(<Page />, Response.json({ detail }, { status: 503 }), isMobile)

      expect(await screen.findByText(detail)).toBeInTheDocument()
      expect(
        screen.queryByRole("img", { name: "Insufficient permissions" }),
      ).not.toBeInTheDocument()
    })
  })
})

it.each([false, true])(
  "shows the 403 placeholder for domain users with one notification (mobile: %s)",
  async isMobile => {
    const detail = "Forbidden"
    renderList(
      <Routes>
        <Route path="/ldap-servers/:id/users" element={<LdapUsersPage />} />
      </Routes>,
      Response.json({ detail }, { status: 403 }),
      isMobile,
      "/ldap-servers/1/users",
    )

    expect(
      await screen.findByRole("img", { name: "Insufficient permissions" }),
    ).toBeInTheDocument()
    expect(screen.queryByText(detail)).not.toBeInTheDocument()
    expect(screen.getAllByRole("alert")).toHaveLength(1)
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Insufficient permissions",
    )
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Add" }),
    ).not.toBeInTheDocument()
  },
)

it("shows progress when sorting a loaded list", async () => {
  const firstPage = {
    items: [{ id: 1, name: "First role" }],
    total: 1,
    page: 1,
    limit: 20,
    pages: 1,
  }
  const fetchMock = renderList(<RolesPage />, Response.json(firstPage), false)
  fetchMock.mockResolvedValueOnce(
    Response.json({ ...firstPage, items: [{ id: 2, name: "Second role" }] }),
  )

  expect(await screen.findByText("First role")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "ID" }))

  expect(screen.getByRole("progressbar")).toBeInTheDocument()
  expect(screen.getByText("First role")).toBeInTheDocument()
  expect(await screen.findByText("Second role")).toBeInTheDocument()
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
})
