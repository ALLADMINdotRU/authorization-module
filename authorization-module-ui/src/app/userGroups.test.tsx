import { fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { UserFormPage } from "../pages/users"
import i18n from "./i18n"
import { makeStore } from "./store"

vi.hoisted(() => {
  vi.stubEnv("VITE_API_BASE_URL", "http://localhost:8000")
})

const userPath = "/auth/admin/rest/users/7"
const catalogPath = "/auth/admin/rest/groups"
const users = { id: 2, name: "users" }
const auditors = { id: 104, name: "auditors" }

beforeEach(async () => {
  await i18n.changeLanguage("en")
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const openForm = async (failFirstSave = false) => {
  const requests: string[] = []
  const bodies: unknown[] = []
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url)
    requests.push(`${request.method} ${url.pathname}`)
    if (url.pathname === catalogPath) {
      const page = Number(url.searchParams.get("page"))
      return Response.json({
        items: page === 1 ? [users] : [auditors],
        page,
        pages: 2,
      })
    }
    if (request.method === "PATCH") {
      bodies.push(await request.json())
      if (failFirstSave && bodies.length === 1) {
        return Response.json({ detail: "Group not found" }, { status: 404 })
      }
    }
    return Response.json({
      id: 7,
      username: "test.user",
      auth_method: "local",
      is_active: true,
      groups: [users],
    })
  })

  render(
    <Provider store={makeStore()}>
      <MemoryRouter initialEntries={["/users/7/edit"]}>
        <Routes>
          <Route path="/users/:id/edit" element={<UserFormPage />} />
          <Route path="/users" element={<h1>Saved</h1>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )

  fireEvent.click(await screen.findByRole("tab", { name: "Groups" }))
  const current = await screen.findByRole("checkbox", { name: "users" })
  expect(current).toBeChecked()
  const other = screen.getByRole("checkbox", { name: "auditors" })
  expect(other).not.toBeChecked()
  const save = () =>
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
  const rename = () => {
    fireEvent.click(screen.getByRole("tab", { name: "Details" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), {
      target: { value: "New name" },
    })
    fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  }
  return { requests, bodies, current, other, save, rename }
}

it("loads membership with the user and saves profile and groups in one PATCH", async () => {
  const form = await openForm()
  form.rename()
  fireEvent.click(form.other)
  form.save()
  await screen.findByText("Saved")
  expect(form.requests).toEqual([
    `GET ${userPath}`,
    `GET ${catalogPath}`,
    `GET ${catalogPath}`,
    `PATCH ${userPath}`,
    `GET ${userPath}`,
  ])
  expect(form.bodies).toEqual([{ full_name: "New name", group_ids: [2, 104] }])
})

it("omits group_ids after restoring the original selection", async () => {
  const form = await openForm()
  fireEvent.click(form.current)
  fireEvent.click(form.current)
  form.rename()
  form.save()
  await screen.findByText("Saved")
  expect(form.bodies).toEqual([{ full_name: "New name" }])
})

it("preserves an explicit empty selection on retry", async () => {
  const form = await openForm(true)
  fireEvent.click(form.current)
  form.save()
  await screen.findByText("Failed to save")
  expect(form.current).not.toBeChecked()
  form.save()
  await screen.findByText("Saved")
  expect(form.bodies).toEqual([{ group_ids: [] }, { group_ids: [] }])
})

it("preserves edited details and groups across tabs and saves from Details", async () => {
  const form = await openForm()
  expect(screen.getByRole("list", { name: "Groups" })).toBeVisible()
  fireEvent.click(form.other)
  form.rename()
  fireEvent.click(screen.getByRole("tab", { name: "Details" }))
  expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue(
    "New name",
  )
  expect(
    screen.queryByRole("checkbox", { name: "auditors" }),
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  expect(screen.getByRole("checkbox", { name: "auditors" })).toBeChecked()
  fireEvent.click(screen.getByRole("tab", { name: "Details" }))
  form.save()
  await screen.findByText("Saved")
  expect(form.bodies).toEqual([{ full_name: "New name", group_ids: [2, 104] }])
})

it.each(["typed", "generated"])(
  "sends a %s password when editing a user",
  async mode => {
    const form = await openForm()
    fireEvent.click(screen.getByRole("tab", { name: "Details" }))
    if (mode === "generated") {
      fireEvent.click(screen.getByRole("button", { name: "Generate password" }))
    } else {
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "NewPass23" },
      })
    }
    const password = screen.getByLabelText<HTMLInputElement>("Password").value
    form.save()
    await screen.findByText("Saved")
    expect(form.bodies).toEqual([{ password }])
  },
)

it("does not send an emptied password while saving other changes", async () => {
  const form = await openForm()
  form.rename()
  fireEvent.click(screen.getByRole("tab", { name: "Details" }))
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "Temporary23" },
  })
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "" } })
  form.save()
  await screen.findByText("Saved")
  expect(form.bodies).toEqual([{ full_name: "New name" }])
})

it("keeps the changed password in a retry from the Groups tab", async () => {
  const form = await openForm(true)
  fireEvent.click(screen.getByRole("tab", { name: "Details" }))
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "RetryPass23" },
  })
  fireEvent.click(screen.getByRole("tab", { name: "Groups" }))
  form.save()
  await screen.findByText("Failed to save")
  form.save()
  await screen.findByText("Saved")
  expect(form.bodies).toEqual([
    { password: "RetryPass23" },
    { password: "RetryPass23" },
  ])
})
