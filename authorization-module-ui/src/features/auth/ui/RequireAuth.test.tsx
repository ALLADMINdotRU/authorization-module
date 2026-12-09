import { render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, expect, it, vi } from "vitest"
import { makeStore } from "../../../app/store"
import { useGetRoleQuery } from "../../../entities/role"
import { clearUser, setUser } from "../model/authSlice"
import { RequireAuth } from "./RequireAuth"

vi.hoisted(() => {
  vi.stubEnv("VITE_API_BASE_URL", "http://localhost:8000")
})

const RolePage = () => {
  useGetRoleQuery(1)
  return <h1>Role details</h1>
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it("redirects an expired session to login when the API and refresh both return 401", async () => {
  const fetchMock = vi
    .fn()
    .mockImplementation(() =>
      Response.json({ detail: "Unauthorized" }, { status: 401 }),
    )
  vi.stubGlobal("fetch", fetchMock)
  const store = makeStore()
  store.dispatch(
    setUser({
      id: 1,
      username: "test-user",
      email: null,
      full_name: null,
      company: null,
      department: null,
      position: null,
      mobile_phone: null,
      ip_phone: null,
      messenger: null,
      auth_method: "local",
      created_at: "2026-11-20T00:00:00Z",
      is_active: true,
    }),
  )

  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/roles/1"]}>
        <Routes>
          <Route path="/" element={<h1>Sign in</h1>} />
          <Route
            path="/roles/:id"
            element={
              <RequireAuth>
                <RolePage />
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )

  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible()
  expect(screen.queryByRole("heading", { name: "Role details" })).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(sessionStorage.getItem("auth_user")).toBeNull()
  expect(store.getState().notifications.current).toBeNull()
  store.dispatch(clearUser())
})
