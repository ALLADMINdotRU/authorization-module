import type { LdapServer, LdapUser } from "../entities/ldap-server"
import type { MockDatabase, MockUser } from "./database"
import { fail, paginate, readUser, requireItem } from "./database"

const domainUsers = (db: MockDatabase, server: LdapServer) =>
  Array.from({ length: 40 }, (_, index) => {
    const username = `ldap${String(index + 1).padStart(3, "0")}@${server.domain ?? `ldap${String(server.id)}.example.test`}`
    const imported = [...db.users.values()].find(
      user => user.username === username,
    )
    return {
      id: index + 1,
      username,
      full_name: `Сотрудник домена ${String(index + 1)}`,
      email: username,
      thumbnail: null,
      in_db: imported !== undefined && !imported.is_deleted,
      is_active: imported?.is_active ?? true,
    }
  })
const update = (server: LdapServer, body: Record<string, unknown>) => {
  const result = { ...server }
  for (const field of ["name", "host", "search_filter"] as const) {
    if (field in body) {
      const value = body[field]
      if (typeof value !== "string" || !value.trim())
        return fail(
          422,
          "validation_error",
          "Заполните обязательные поля сервера",
        )
      result[field] = value.trim()
    }
  }
  for (const field of ["domain", "base_dn", "bind_username"] as const) {
    if (field in body) {
      const value = body[field]
      if (value !== null && typeof value !== "string")
        return fail(422, "validation_error", "Некорректные данные сервера")
      result[field] = value
    }
  }
  for (const field of ["port", "priority"] as const) {
    if (field in body) {
      const value = body[field]
      if (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 1 ||
        (field === "port" && value > 65535)
      )
        return fail(422, "validation_error", "Некорректный порт или приоритет")
      result[field] = value
    }
  }
  for (const field of ["use_ssl", "is_active", "auto_login_enabled"] as const)
    if (typeof body[field] === "boolean") result[field] = body[field]
  result.updated_at = new Date().toISOString()
  return result
}

export const handleLdap = (
  db: MockDatabase,
  url: URL,
  method: string,
  id: number | undefined,
  action: string | undefined,
  body: Record<string, unknown>,
): Response | undefined => {
  if (id === undefined) {
    if (method === "GET")
      return Response.json(paginate([...db.ldapServers.values()], url))
    if (method === "POST") {
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        typeof body.host !== "string" ||
        !body.host.trim()
      )
        return fail(422, "validation_error", "Укажите имя и хост")
      if (
        [...db.ldapServers.values()].some(
          server => server.name === String(body.name).trim(),
        )
      )
        return fail(400, "ldap_server_already_exists", "Имя сервера уже занято")
      const now = new Date().toISOString()
      const server = update(
        {
          id: db.nextLdapServerId,
          name: "",
          host: "",
          port: 389,
          domain: null,
          base_dn: null,
          use_ssl: false,
          bind_username: null,
          search_filter: "(objectClass=person)",
          is_active: true,
          priority: 1,
          auto_login_enabled: true,
          created_at: now,
          updated_at: now,
        },
        body,
      )
      db.ldapServers.set(server.id, server)
      db.nextLdapServerId++
      return Response.json(server, { status: 201 })
    }
    return undefined
  }
  const server = requireItem(db.ldapServers, id, "ldap_server")
  if (action === "test" && method === "POST")
    return Response.json({
      success: server.is_active,
      message: server.is_active
        ? "Mock: подключение успешно (симуляция)"
        : "Mock: сервер отключён",
    })
  if (action === "users" && method === "GET") {
    const page = paginate(domainUsers(db, server), url)
    return Response.json({
      ...page,
      items: page.items.map(
        user =>
          ({
            username: user.username,
            full_name: user.full_name,
            email: user.email,
            thumbnail: user.thumbnail,
            in_db: user.in_db,
            is_active: user.is_active,
          }) satisfies LdapUser,
      ),
    })
  }
  if (action === "import" && method === "POST") {
    const entry = domainUsers(db, server).find(
      user => user.username === body.username,
    )
    if (!entry)
      return fail(
        404,
        "user_not_found",
        "Пользователь не найден в тестовом домене",
      )
    let user = [...db.users.values()].find(
      user => user.username === entry.username,
    )
    if (user) {
      user.is_active =
        typeof body.is_active === "boolean" ? body.is_active : true
      user.is_deleted = false
      user.deleted_at = null
      user.deleted_by = null
    } else {
      user = {
        id: db.nextUserId++,
        username: entry.username,
        password: "",
        email: entry.email,
        full_name: entry.full_name,
        mobile_phone: null,
        ip_phone: null,
        messenger: null,
        company: "LDAP-демо",
        department: server.name,
        position: null,
        is_active: typeof body.is_active === "boolean" ? body.is_active : true,
        auth_method: "ldap",
        created_at: new Date().toISOString(),
        photo_updated_at: null,
        is_deleted: false,
        deleted_at: null,
        deleted_by: null,
        role_ids: [2],
        group_ids: [1],
      } satisfies MockUser
      db.users.set(user.id, user)
    }
    return Response.json(readUser(db, user))
  }
  if (!action) {
    if (method === "GET") return Response.json(server)
    if (method === "DELETE") {
      db.ldapServers.delete(id)
      return new Response(null, { status: 204 })
    }
    if (method === "PATCH") {
      const changed = update(server, body)
      if (
        [...db.ldapServers.values()].some(
          other => other.id !== id && other.name === changed.name,
        )
      )
        return fail(400, "ldap_server_already_exists", "Имя сервера уже занято")
      db.ldapServers.set(id, changed)
      return Response.json(changed)
    }
  }
  return undefined
}
