import type { LdapServer, LdapUser } from "../entities/ldap-server"
// @vitest-environment node
import { createServer } from "node:http"
import { setupServer } from "msw/node"
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest"
import type { Group } from "../entities/group"
import type { Role } from "../entities/role"
import type { User } from "../entities/user"
import type { Page } from "../shared/api/types"
import { createMockDatabase } from "./database"
import { parseResources } from "./api"
import { createMockHandlers } from "./handlers"

const origin = "http://mock.test"
const server = setupServer()
let db = createMockDatabase()
const call = (path: string, method = "GET", body?: unknown) =>
  fetch(`${origin}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  })
const read = async <T>(response: Response) => (await response.json()) as T
const login = () =>
  fetch(`${origin}/auth/login`, {
    method: "POST",
    body: new URLSearchParams({ username: "admin", password: "admin" }),
  })
const users = "/auth/admin/rest/users"
const groups = "/auth/admin/rest/groups"
const roles = "/auth/admin/rest/roles"

beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" })
})
afterAll(() => {
  server.close()
})
afterEach(() => {
  server.resetHandlers()
})
beforeEach(async () => {
  db = createMockDatabase()
  server.use(...createMockHandlers(db, parseResources(), origin, 0))
  await login()
})

it("seeds 100 users, 50 groups and 30 roles with stable pagination and sorting", async () => {
  const page = await read<Page<User>>(
    await call(`${users}?page=2&limit=20&sort_by=id&sort_order=desc`),
  )
  expect(page).toMatchObject({ total: 100, page: 2, limit: 20, pages: 5 })
  expect(page.items[0].id).toBe(80)
  expect(page.items[19].id).toBe(61)
  expect(page.items[0]).not.toHaveProperty("password")
  expect(
    await read<Page<Group>>(await call(`${groups}?page=3&limit=20`)),
  ).toMatchObject({ total: 50, pages: 3 })
  expect(
    (await read<Page<Group>>(await call(`${groups}?page=3&limit=20`))).items,
  ).toHaveLength(10)
  const rolePage = await read<Page<Role>>(
    await call(`${roles}?page=2&limit=20&sort_by=id&sort_order=asc`),
  )
  expect(rolePage).toMatchObject({ total: 30, page: 2, pages: 2 })
  expect(rolePage.items.map(role => role.id)).toEqual([
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
  ])
})

it("creates users atomically, adds users membership and rejects unknown groups", async () => {
  const rejected = await call(users, "POST", {
    username: "new.user",
    group_ids: [999],
  })
  expect(rejected.status).toBe(404)
  expect(await rejected.json()).toMatchObject({ code: "group_not_found" })
  expect(db.users.size).toBe(100)
  const created = await read<User>(
    await call(users, "POST", {
      username: "new.user",
      full_name: "New User",
      group_ids: [1, 3, 3],
    }),
  )
  expect(created.id).toBe(101)
  expect(created.groups?.map(group => group.id)).toEqual([1, 3])
  expect((await call(users, "POST", { username: "new.user" })).status).toBe(400)
  expect(
    (
      await read<User>(
        await call(users, "POST", { username: "basic", group_ids: null }),
      )
    ).groups?.map(group => group.id),
  ).toEqual([1])
})

it("updates memberships consistently from both user and group endpoints", async () => {
  expect(
    (await call(`${users}/5`, "PATCH", { full_name: "Changed", group_ids: [] }))
      .status,
  ).toBe(200)
  expect((await read<User>(await call(`${users}/5`))).groups).toEqual([])
  await call(`${groups}/3/users`, "PUT", { user_ids: [5, 6] })
  const members = await read<{ users: User[] }>(await call(`${groups}/3/users`))
  expect(members.users.map(user => user.id)).toEqual([5, 6])
  expect(
    (await read<User>(await call(`${users}/5`))).groups?.map(group => group.id),
  ).toEqual([3])
  await call(`${users}/5/groups`, "PUT", { group_ids: [1] })
  expect(
    (await read<{ users: User[] }>(await call(`${groups}/3/users`))).users.map(
      user => user.id,
    ),
  ).toEqual([6])
})

it("soft deletes and restores users without losing groups", async () => {
  const previous = await read<User>(await call(`${users}/10`))
  expect((await call(`${users}/10`, "DELETE")).status).toBe(204)
  expect((await read<Page<User>>(await call(users))).total).toBe(99)
  expect(
    (await read<Page<User>>(await call(`${users}?include_deleted=true`))).total,
  ).toBe(100)
  const restored = await read<User>(await call(`${users}/10/restore`, "POST"))
  expect(restored).toMatchObject({
    is_active: true,
    is_deleted: false,
    deleted_at: null,
  })
  expect(restored.groups).toEqual(previous.groups)
  expect((await call(`${users}/1`, "DELETE")).status).toBe(400)
})

it("supports group and role CRUD and removes associations on deletion", async () => {
  const created = await read<Group>(
    await call(groups, "POST", { name: "New group" }),
  )
  const role = await read<{ id: number }>(
    await call(roles, "POST", {
      name: "custom",
      permissions: ["auth.users.view"],
    }),
  )
  expect(role.id).toBe(31)
  expect(await read<Role>(await call(`${roles}/30`))).toMatchObject({
    name: "role30",
  })
  await call(`${users}/10/roles`, "PUT", {
    role_ids: [role.id],
  })
  await call(`${groups}/${String(created.id)}/users`, "PUT", { user_ids: [10] })
  await call(`${groups}/${String(created.id)}`, "PATCH", {
    name: "Renamed",
    description: "Updated",
  })
  expect(
    await read<Group>(await call(`${groups}/${String(created.id)}`)),
  ).toMatchObject({ name: "Renamed", description: "Updated" })
  await call(`${roles}/${String(role.id)}`, "PATCH", {
    permissions: ["auth.groups.edit"],
  })
  expect((await read<User>(await call(`${users}/10`))).permissions).toContain(
    "auth.groups.edit",
  )
  expect((await call(`${roles}/${String(role.id)}`, "DELETE")).status).toBe(400)
  await call(`${users}/10/roles`, "PUT", { role_ids: [] })
  expect((await call(`${roles}/${String(role.id)}`, "DELETE")).status).toBe(204)
  expect((await call(`${groups}/${String(created.id)}`, "DELETE")).status).toBe(
    204,
  )
  expect(
    (await read<User>(await call(`${users}/10`))).groups?.some(
      group => group.id === created.id,
    ),
  ).toBe(false)
  expect(
    (await call(`${groups}/1`, "PATCH", { name: "cannot rename" })).status,
  ).toBe(400)
  expect((await call(`${groups}/1`, "DELETE")).status).toBe(400)
})

it("models login, refresh, logout and forbidden access", async () => {
  expect(await read<User>(await call("/auth/me"))).toMatchObject({
    username: "admin",
    is_admin: true,
  })
  expect((await call("/auth/refresh", "POST")).status).toBe(200)
  await call("/auth/logout", "POST")
  expect((await call(users)).status).toBe(401)
  expect((await call("/auth/refresh", "POST")).status).toBe(401)
  await fetch(`${origin}/auth/login`, {
    method: "POST",
    body: new URLSearchParams({ username: "user002", password: "demo" }),
  })
  expect((await call(users)).status).toBe(403)
})

it("stores uploaded photos and serves the same binary data", async () => {
  const data = new FormData()
  data.set("file", new Blob(["demo photo"], { type: "image/png" }), "photo.png")
  expect(
    (await fetch(`${origin}${users}/10/photo`, { method: "POST", body: data }))
      .status,
  ).toBe(200)
  const photo = await call("/auth/users/10/photo")
  expect(await photo.text()).toBe("demo photo")
  expect(
    (await read<User>(await call(`${users}/10`))).photo_updated_at,
  ).toBeTruthy()
})

it("passes unselected resources to a real HTTP server while selected resources stay mocked", async () => {
  const backend = createServer((_request, response) => {
    response.setHeader("Content-Type", "application/json")
    response.end(JSON.stringify({ source: "real backend" }))
  })
  await new Promise<void>(resolve => {
    backend.listen(0, "127.0.0.1", resolve)
  })
  try {
    const address = backend.address()
    if (!address || typeof address === "string")
      throw new Error("Missing test port")
    const base = `http://127.0.0.1:${String(address.port)}`
    server.use(...createMockHandlers(db, ["users"], base, 0))
    expect(await (await fetch(`${base}${groups}`)).json()).toEqual({
      source: "real backend",
    })
    expect((await read<Page<User>>(await fetch(`${base}${users}`))).total).toBe(
      100,
    )
    expect((await fetch(`${base}${users}/1/unknown-operation`)).status).toBe(
      501,
    )
  } finally {
    await new Promise<void>((resolve, reject) => {
      backend.close(error => {
        if (error) reject(error)
        else resolve()
      })
    })
  }
})

it("validates resource configuration", () => {
  expect(parseResources(" users,groups,users ")).toEqual(["users", "groups"])
  expect(() => parseResources("uers")).toThrow("Unknown mock resource")
})

const ldap = "/auth/admin/rest/ldap-servers"
it("seeds 30 LDAP servers and supports server CRUD without exposing credentials", async () => {
  const page = await read<Page<LdapServer>>(
    await call(`${ldap}?page=2&limit=20`),
  )
  expect(page).toMatchObject({ total: 30, pages: 2 })
  expect(page.items).toHaveLength(10)
  const created = await read<LdapServer>(
    await call(ldap, "POST", {
      name: "Custom LDAP",
      host: "dc.example.test",
      bind_password: "test-only",
    }),
  )
  expect(created.id).toBe(31)
  expect(created).not.toHaveProperty("bind_password")
  expect(
    (
      await call(`${ldap}/${String(created.id)}`, "PATCH", {
        port: 636,
        use_ssl: true,
      })
    ).status,
  ).toBe(200)
  expect(
    await read<LdapServer>(await call(`${ldap}/${String(created.id)}`)),
  ).toMatchObject({ port: 636, use_ssl: true })
  expect((await call(`${ldap}/${String(created.id)}`, "DELETE")).status).toBe(
    204,
  )
  expect((await call(`${ldap}/${String(created.id)}`)).status).toBe(404)
  expect(
    (await call(ldap, "POST", { name: "Invalid", host: "test", port: 99999 }))
      .status,
  ).toBe(422)
})

it("simulates LDAP connection tests for active and disabled servers", async () => {
  expect(
    await read<{ success: boolean }>(await call(`${ldap}/1/test`, "POST")),
  ).toMatchObject({ success: true })
  await call(`${ldap}/1`, "PATCH", { is_active: false })
  expect(
    await read<{ success: boolean }>(await call(`${ldap}/1/test`, "POST")),
  ).toMatchObject({ success: false })
})

it("paginates domain users and imports, blocks and unblocks them without duplicates", async () => {
  const page = await read<Page<LdapUser>>(
    await call(`${ldap}/1/users?page=2&limit=20`),
  )
  expect(page).toMatchObject({ total: 40, pages: 2 })
  expect(page.items).toHaveLength(20)
  const entry = page.items[0]
  expect(entry.in_db).toBe(false)
  const imported = await read<User>(
    await call(`${ldap}/1/import`, "POST", {
      username: entry.username,
      is_active: true,
    }),
  )
  expect(imported).toMatchObject({ auth_method: "ldap", is_active: true })
  expect(imported.groups?.map(group => group.id)).toEqual([1])
  expect(db.users.size).toBe(101)
  const blocked = await read<User>(
    await call(`${ldap}/1/import`, "POST", {
      username: entry.username,
      is_active: false,
    }),
  )
  expect(blocked).toMatchObject({ id: imported.id, is_active: false })
  expect(
    (await read<Page<LdapUser>>(await call(`${ldap}/1/users?page=2&limit=20`)))
      .items[0],
  ).toMatchObject({ in_db: true, is_active: false })
  const enabled = await read<User>(
    await call(`${ldap}/1/import`, "POST", {
      username: entry.username,
      is_active: true,
    }),
  )
  expect(enabled).toMatchObject({ id: imported.id, is_active: true })
  expect(db.users.size).toBe(101)
})

it("assigns direct roles in both directions without changing other roles or groups", async () => {
  const before = await read<User>(await call(`${users}/10`))
  await call(`${users}/10/roles`, "PUT", { role_ids: [2, 5] })
  const members = await read<{ users: User[] }>(await call(`${roles}/5/users`))
  expect(members.users.map(user => user.id)).toContain(10)
  await call(`${roles}/5/users`, "PUT", { user_ids: [11] })
  const ten = await read<User>(await call(`${users}/10`))
  expect(ten.roles?.map(role => role.id)).toEqual([2])
  expect(ten.groups).toEqual(before.groups)
  expect(
    (await read<User>(await call(`${users}/11`))).roles?.some(
      role => role.id === 5,
    ),
  ).toBe(true)
  await call(`${users}/10/groups`, "PUT", { group_ids: [] })
  expect((await read<User>(await call(`${users}/10`))).roles).toEqual(ten.roles)
})

it("validates roles atomically and protects the last active admin via all assignment endpoints", async () => {
  for (const [path, method, body] of [
    [`${users}/1/roles`, "PUT", { role_ids: [] }],
    [`${users}/1`, "PATCH", { full_name: "Must not change", role_ids: [] }],
    [`${roles}/1/users`, "PUT", { user_ids: [] }],
  ] as const) {
    const response = await call(path, method, body)
    expect(response.status).toBe(400)
    expect(await read(response)).toMatchObject({
      code: "cannot_remove_last_admin",
    })
  }
  expect((await read<User>(await call(`${users}/1`))).full_name).not.toBe(
    "Must not change",
  )
  expect(
    (await call(users, "POST", { username: "badroles", role_ids: [999] }))
      .status,
  ).toBe(404)
  expect(
    (
      await call(`${users}/10`, "PATCH", {
        full_name: "Must not change",
        role_ids: [999],
      })
    ).status,
  ).toBe(404)
  expect(
    (await call(`${roles}/5/users`, "PUT", { user_ids: [10, 999] })).status,
  ).toBe(404)
})

it("adds the default role on creation and respects absent and empty role_ids on PATCH", async () => {
  const user = await read<User>(
    await call(users, "POST", { username: "roleuser", role_ids: [5] }),
  )
  expect(user.roles?.map(role => role.id)).toEqual([2, 5])
  const response = await read<Record<string, unknown>>(
    await call(`${users}/${String(user.id)}`, "PATCH", {
      full_name: "Updated",
    }),
  )
  expect(response).not.toHaveProperty("roles")
  expect(response).not.toHaveProperty("groups")
  expect(
    (await read<User>(await call(`${users}/${String(user.id)}`))).roles,
  ).toEqual(user.roles)
  await call(`${users}/${String(user.id)}`, "PATCH", { role_ids: [] })
  expect(
    (await read<User>(await call(`${users}/${String(user.id)}`))).roles,
  ).toEqual([])
  expect((await call(`${groups}/7/roles`)).status).toBe(404)
})
