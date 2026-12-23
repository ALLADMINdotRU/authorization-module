import { handleLdap } from "./ldap"
import {
  createMockDatabase,
  fail,
  MockApiError,
  mockResources,
  paginate,
  permissionNames,
  readGroup,
  readUser,
  requireItem,
  uniqueIds,
  validateIds,
} from "./database"
import type { MockDatabase, MockResource, MockUser } from "./database"

type Payload = Record<string, unknown>
const ids = (value: unknown): number[] => {
  if (
    !Array.isArray(value) ||
    !value.every(id => typeof id === "number" && Number.isInteger(id))
  )
    return fail(422, "validation_error", "Ожидается список числовых ID")
  return value as number[]
}
const text = (value: unknown): string =>
  typeof value === "string" && value.trim()
    ? value.trim()
    : fail(422, "validation_error", "Заполните обязательные поля")
const done = () => new Response(null, { status: 204 })
const json = (value: unknown, status = 200) => Response.json(value, { status })
export const parseResources = (value?: string): MockResource[] => {
  const names =
    value === undefined
      ? [...mockResources]
      : value
          .split(",")
          .map(name => name.trim())
          .filter(Boolean)
  for (const name of names)
    if (!mockResources.includes(name as MockResource))
      throw new Error(`Unknown mock resource: ${name}`)
  return [...new Set(names)] as MockResource[]
}
const updateProfile = (user: MockUser, body: Payload) => {
  for (const field of [
    "email",
    "full_name",
    "mobile_phone",
    "ip_phone",
    "messenger",
    "company",
    "department",
    "position",
  ] as const) {
    if (field in body) {
      const value = body[field]
      if (value !== null && typeof value !== "string")
        fail(422, "validation_error", `Некорректное поле: ${field}`)
      user[field] = value as string | null
    }
  }
  if ("auth_method" in body) user.auth_method = text(body.auth_method)
  if (typeof body.is_active === "boolean") user.is_active = body.is_active
  if (typeof body.password === "string" && body.password)
    user.password = body.password
}
const assertUniqueUser = (db: MockDatabase, body: Payload, except?: number) => {
  if (
    [...db.users.values()].some(
      user =>
        user.id !== except &&
        ((typeof body.username === "string" &&
          user.username === body.username.trim()) ||
          (body.email && user.email === body.email)),
    )
  )
    fail(
      400,
      "user_already_exists",
      "Пользователь с таким логином или email уже существует",
    )
}

const checkAdminRoles = (db: MockDatabase, changes: Map<number, number[]>) => {
  const admin = [...db.roles.values()].find(role => role.name === "admin")
  if (
    admin &&
    ![...db.users.values()].some(
      user =>
        !user.is_deleted &&
        user.is_active &&
        (changes.get(user.id) ?? user.role_ids).includes(admin.id),
    )
  ) {
    fail(
      400,
      "cannot_remove_last_admin",
      "Нельзя снять роль у последнего активного администратора",
    )
  }
}
const profileOnly = (db: MockDatabase, user: MockUser) => {
  const profile: Partial<ReturnType<typeof readUser>> = readUser(db, user)
  delete profile.groups
  delete profile.roles
  return profile
}
export const createMockApi = (
  db: MockDatabase = createMockDatabase(),
  resources: readonly MockResource[] = mockResources,
  onSessionChange?: (id: number | null) => void,
) => {
  const enabled = new Set(resources)
  const session = (id: number | null) => {
    db.sessionUserId = id
    onSessionChange?.(id)
  }
  const execute = async (request: Request): Promise<Response | undefined> => {
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method
    const auth = /\/auth\/(login|logout|refresh|me)$/.exec(path)
    if (auth && enabled.has("auth")) {
      if (auth[1] === "login" && method === "POST") {
        const body = new URLSearchParams(await request.text())
        const user = [...db.users.values()].find(
          user =>
            user.username === body.get("username") &&
            user.password === body.get("password") &&
            user.auth_method === "local",
        )
        if (!user || user.is_deleted || !user.is_active)
          return fail(401, "unauthorized", "Неверный логин или пароль")
        session(user.id)
        return json({ message: "Mock login successful" })
      }
      if (auth[1] === "logout" && method === "POST") {
        session(null)
        return done()
      }
      const user =
        db.sessionUserId === null ? undefined : db.users.get(db.sessionUserId)
      if (!user || user.is_deleted || !user.is_active)
        return fail(401, "unauthorized", "Сессия истекла")
      if (auth[1] === "me" && method === "GET") return json(readUser(db, user))
      if (auth[1] === "refresh" && method === "POST")
        return json({ message: "Mock session refreshed" })
      return fail(405, "method_not_allowed", "Метод не поддерживается")
    }
    const photo = /\/auth\/users\/(\d+)\/photo$/.exec(path)
    if (photo && enabled.has("users")) {
      const blob = db.photos.get(Number(photo[1]))
      return blob
        ? new Response(blob, { headers: { "Content-Type": blob.type } })
        : json(
            {
              detail: "Фото не найдено",
              code: "photo_not_found",
              type: "MockApiError",
            },
            404,
          )
    }
    const match =
      /\/auth\/admin\/rest\/(users|groups|roles|permissions|ldap-servers)(?:\/(\d+))?(?:\/(.*))?$/.exec(
        path,
      )
    if (!match || !enabled.has(match[1] as MockResource)) return undefined
    if (enabled.has("auth")) {
      const current =
        db.sessionUserId === null ? undefined : db.users.get(db.sessionUserId)
      if (!current || current.is_deleted || !current.is_active)
        return fail(401, "unauthorized", "Сессия истекла")
      if (!readUser(db, current).is_admin)
        return fail(403, "forbidden", "Недостаточно прав")
    }
    const [, resource, rawId, action] = match
    const id = rawId ? Number(rawId) : undefined
    if (resource === "permissions" && id === undefined && method === "GET")
      return json(
        permissionNames.map((name, index) => {
          const [namespace, entity, operation] = name.split(".")
          return {
            id: index + 1,
            name,
            namespace,
            resource: entity,
            action: operation,
            method: operation === "view" ? "GET" : "PATCH",
            path: `/auth/admin/rest/${entity}`,
            is_builtin: true,
          }
        }),
      )
    if (
      resource === "users" &&
      action === "photo" &&
      method === "POST" &&
      id !== undefined
    ) {
      const user = requireItem(db.users, id, "user")
      const body = await request.formData()
      const file = body.get("file")
      if (!(file instanceof Blob))
        return fail(422, "validation_error", "Выберите фотографию")
      db.photos.set(id, file)
      user.photo_updated_at = new Date().toISOString()
      return json({ has_photo: true, url: `/auth/users/${String(id)}/photo` })
    }
    const parsed: unknown =
      ["POST", "PATCH", "PUT"].includes(method) &&
      request.headers.get("content-type")?.includes("application/json")
        ? ((await request.json()) as Payload)
        : {}
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return fail(422, "validation_error", "Ожидается JSON-объект")
    const body = parsed as Payload
    if (resource === "ldap-servers") {
      return (
        handleLdap(db, url, method, id, action, body) ??
        fail(501, "mock_not_implemented", "LDAP-запрос не реализован в моках")
      )
    }
    if (resource === "users") {
      if (id === undefined) {
        if (method === "GET")
          return json(
            paginate(
              [...db.users.values()]
                .filter(
                  user =>
                    url.searchParams.get("include_deleted") === "true" ||
                    !user.is_deleted,
                )
                .map(user => readUser(db, user)),
              url,
            ),
          )
        if (method === "POST") {
          const username = text(body.username)
          assertUniqueUser(db, { ...body, username })
          const group_ids = validateIds(
            db.groups,
            body.group_ids == null ? [] : ids(body.group_ids),
            "group",
          )
          const role_ids = validateIds(
            db.roles,
            body.role_ids == null ? [] : ids(body.role_ids),
            "role",
          )
          const user: MockUser = {
            id: db.nextUserId,
            username,
            password: "demo",
            email: null,
            full_name: null,
            mobile_phone: null,
            ip_phone: null,
            messenger: null,
            company: null,
            department: null,
            position: null,
            is_active: true,
            auth_method: "local",
            created_at: new Date().toISOString(),
            photo_updated_at: null,
            is_deleted: false,
            deleted_at: null,
            deleted_by: null,
            group_ids: uniqueIds([1, ...group_ids]),
            role_ids: uniqueIds([2, ...role_ids]),
          }
          updateProfile(user, body)
          db.users.set(user.id, user)
          db.nextUserId++
          return json(readUser(db, user), 201)
        }
      } else {
        const user = requireItem(db.users, id, "user")
        if (action === "restore" && method === "POST") {
          Object.assign(user, {
            is_deleted: false,
            is_active: true,
            deleted_at: null,
            deleted_by: null,
          })
          return json(readUser(db, user))
        }
        if (action === "roles") {
          if (method === "PUT") {
            const roles = validateIds(db.roles, ids(body.role_ids), "role")
            checkAdminRoles(db, new Map([[id, roles]]))
            user.role_ids = roles
          }
          if (method === "GET" || method === "PUT")
            return json({ roles: readUser(db, user).roles })
        }
        if (action === "groups") {
          if (method === "PUT")
            user.group_ids = validateIds(
              db.groups,
              ids(body.group_ids),
              "group",
            )
          if (method === "GET" || method === "PUT")
            return json({ groups: readUser(db, user).groups })
        }
        if (!action) {
          if (method === "GET") return json(readUser(db, user))
          if (method === "PATCH") {
            assertUniqueUser(db, body, id)
            const groupIds =
              "group_ids" in body
                ? validateIds(db.groups, ids(body.group_ids), "group")
                : user.group_ids
            const roleIds =
              "role_ids" in body
                ? validateIds(db.roles, ids(body.role_ids), "role")
                : user.role_ids
            if ("role_ids" in body)
              checkAdminRoles(db, new Map([[id, roleIds]]))
            const draft = { ...user, group_ids: groupIds, role_ids: roleIds }
            if ("username" in body) draft.username = text(body.username)
            updateProfile(draft, body)
            db.users.set(id, draft)
            return json(profileOnly(db, draft))
          }
          if (method === "DELETE") {
            if (id === db.sessionUserId)
              return fail(
                400,
                "user_self_delete",
                "Нельзя удалить собственную учётную запись",
              )
            if (user.username === "admin")
              return fail(
                400,
                "user_builtin",
                "Нельзя удалить встроенного администратора",
              )
            if (
              readUser(db, user).is_admin &&
              ![...db.users.values()].some(
                other =>
                  other.id !== id &&
                  other.is_active &&
                  !other.is_deleted &&
                  readUser(db, other).is_admin,
              )
            )
              return fail(
                400,
                "last_admin",
                "Нельзя удалить последнего администратора",
              )
            Object.assign(user, {
              is_deleted: true,
              is_active: false,
              deleted_at: new Date().toISOString(),
              deleted_by: db.sessionUserId,
            })
            return done()
          }
        }
      }
    }
    if (resource === "groups" || resource === "roles") {
      const isGroup = resource === "groups"
      if (id === undefined && method === "GET")
        return json(
          isGroup
            ? paginate([...db.groups.values()].map(readGroup), url)
            : paginate([...db.roles.values()], url),
        )
      if (id === undefined && method === "POST") {
        const name = text(body.name)
        const entries = isGroup
          ? [...db.groups.values()]
          : [...db.roles.values()]
        if (entries.some(item => item.name === name))
          return fail(
            400,
            isGroup ? "group_already_exists" : "role_already_exists",
            "Имя уже занято",
          )
        const description =
          typeof body.description === "string" ? body.description : null
        if (isGroup) {
          const group = {
            id: db.nextGroupId++,
            name,
            description,
            is_builtin: false,
          }
          db.groups.set(group.id, group)
          return json(readGroup(group), 201)
        }
        const role = {
          id: db.nextRoleId++,
          name,
          description,
          permissions: Array.isArray(body.permissions)
            ? body.permissions.filter(
                (value): value is string => typeof value === "string",
              )
            : [],
        }
        db.roles.set(role.id, role)
        return json(role, 201)
      }
      if (id !== undefined && isGroup) {
        const group = requireItem(db.groups, id, "group")
        if (action === "users") {
          if (method === "PUT") {
            const selected = new Set(
              validateIds(db.users, ids(body.user_ids), "user"),
            )
            db.users.forEach(user => {
              user.group_ids = uniqueIds([
                ...user.group_ids.filter(groupId => groupId !== id),
                ...(selected.has(user.id) ? [id] : []),
              ])
            })
          }
          if (method === "GET" || method === "PUT")
            return json({
              users: [...db.users.values()]
                .filter(user => user.group_ids.includes(id))
                .map(user => readUser(db, user)),
            })
        }
        if (!action) {
          if (method === "GET") return json(readGroup(group))
          if (
            (method === "DELETE" || (method === "PATCH" && "name" in body)) &&
            group.is_builtin
          )
            return fail(
              400,
              "group_builtin",
              "Системную группу нельзя удалить или переименовать",
            )
          if (method === "DELETE") {
            db.groups.delete(id)
            db.users.forEach(user => {
              user.group_ids = user.group_ids.filter(groupId => groupId !== id)
            })
            return done()
          }
          if (method === "PATCH") {
            const name = "name" in body ? text(body.name) : group.name
            if (
              [...db.groups.values()].some(
                other => other.id !== id && other.name === name,
              )
            )
              return fail(400, "group_already_exists", "Имя группы уже занято")
            group.name = name
            if ("description" in body)
              group.description =
                typeof body.description === "string" ? body.description : null
            return json(readGroup(group))
          }
        }
      }
      if (id !== undefined && !isGroup && action === "users") {
        requireItem(db.roles, id, "role")
        if (method === "PUT") {
          const selected = new Set(
            validateIds(db.users, ids(body.user_ids), "user"),
          )
          const changes = new Map(
            [...db.users.values()].map(user => [
              user.id,
              uniqueIds([
                ...user.role_ids.filter(roleId => roleId !== id),
                ...(selected.has(user.id) ? [id] : []),
              ]),
            ]),
          )
          checkAdminRoles(db, changes)
          db.users.forEach(user => {
            user.role_ids = changes.get(user.id) ?? user.role_ids
          })
        }
        if (method === "GET" || method === "PUT")
          return json({
            users: [...db.users.values()]
              .filter(user => user.role_ids.includes(id))
              .map(user => profileOnly(db, user)),
          })
      }
      if (id !== undefined && !isGroup && !action) {
        const role = requireItem(db.roles, id, "role")
        if (method === "GET") return json(role)
        if (method === "DELETE") {
          if (id <= 2)
            return fail(400, "role_builtin", "Нельзя удалить системную роль")
          if ([...db.users.values()].some(user => user.role_ids.includes(id)))
            return fail(400, "role_in_use", "Роль назначена пользователям")
          db.roles.delete(id)
          return done()
        }
        if (method === "PATCH") {
          const name = "name" in body ? text(body.name) : role.name
          if (
            [...db.roles.values()].some(
              other => other.id !== id && other.name === name,
            )
          )
            return fail(400, "role_already_exists", "Имя роли уже занято")
          if (id <= 2 && name !== role.name)
            return fail(
              400,
              "role_builtin",
              "Нельзя переименовать системную роль",
            )
          role.name = name
          if ("description" in body)
            role.description =
              typeof body.description === "string" ? body.description : null
          if (Array.isArray(body.permissions))
            role.permissions = body.permissions.filter(
              (value): value is string => typeof value === "string",
            )
          return json(role)
        }
      }
    }
    return fail(
      resource === "groups" && action === "roles" ? 404 : 501,
      resource === "groups" && action === "roles"
        ? "not_found"
        : "mock_not_implemented",
      "Этот запрос выбранного mock-раздела пока не реализован",
    )
  }
  return async (request: Request): Promise<Response | undefined> => {
    try {
      return await execute(request)
    } catch (error) {
      if (error instanceof MockApiError)
        return json(
          { detail: error.message, type: "MockApiError", code: error.code },
          error.status,
        )
      if (error instanceof SyntaxError)
        return json(
          {
            detail: "Некорректный JSON",
            type: "ValidationError",
            code: "validation_error",
          },
          422,
        )
      throw error
    }
  }
}
