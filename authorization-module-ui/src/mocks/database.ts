import type { User } from "../entities/user"
import type { Group } from "../entities/group"
import type { LdapServer } from "../entities/ldap-server"
import type { Role } from "../entities/role"

export type MockUser = Omit<User, "groups" | "permissions" | "is_admin"> & {
  group_ids: number[]
  password: string
}
export type MockGroup = Group & { role_ids: number[] }
export const mockResources = [
  "auth",
  "users",
  "groups",
  "roles",
  "permissions",
  "ldap-servers",
] as const
export type MockResource = (typeof mockResources)[number]
export class MockApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    detail: string,
  ) {
    super(detail)
  }
}
export const fail = (status: number, code: string, detail: string): never => {
  throw new MockApiError(status, code, detail)
}
export const uniqueIds = (ids: number[]) => [...new Set(ids)]
export const requireItem = <T>(
  map: Map<number, T>,
  id: number,
  kind: string,
): T =>
  map.get(id) ??
  fail(404, `${kind}_not_found`, `Не найден ${kind}: ${String(id)}`)
export const validateIds = <T>(
  map: Map<number, T>,
  ids: number[],
  kind: string,
) => {
  ids.forEach(id => {
    requireItem(map, id, kind)
  })
  return uniqueIds(ids)
}
export const permissionNames = [
  "auth.users.view",
  "auth.users.edit",
  "auth.groups.view",
  "auth.groups.edit",
  "auth.roles.view",
  "auth.roles.edit",
  "auth.ldap-servers.view",
  "auth.ldap-servers.edit",
]

export const createMockDatabase = (sessionUserId: number | null = null) => {
  const roles = new Map<number, Role>([
    [
      1,
      { id: 1, name: "admin", description: "Администратор", permissions: [] },
    ],
    [
      2,
      {
        id: 2,
        name: "user",
        description: "Пользователь",
        permissions: ["auth.users.view"],
      },
    ],
    [
      3,
      {
        id: 3,
        name: "reader",
        description: "Просмотр",
        permissions: permissionNames.filter(name => name.endsWith(".view")),
      },
    ],
    [
      4,
      {
        id: 4,
        name: "editor",
        description: "Редактирование",
        permissions: [...permissionNames],
      },
    ],
  ])
  for (let id = 5; id <= 30; id += 1) {
    roles.set(id, {
      id,
      name: `role${String(id).padStart(2, "0")}`,
      description: `Тестовая роль ${String(id)}`,
      permissions: permissionNames.slice(0, 1 + (id % permissionNames.length)),
    })
  }
  const groups = new Map<number, MockGroup>(
    Array.from({ length: 50 }, (_, index) => {
      const id = index + 1
      return [
        id,
        {
          id,
          name:
            id === 1
              ? "users"
              : id === 2
                ? "admins"
                : `Подразделение ${String(id - 2).padStart(2, "0")}`,
          description:
            id === 1
              ? "Базовый доступ к системе"
              : id === 2
                ? "Администраторы системы"
                : `Сотрудники подразделения ${String(id - 2)}`,
          is_builtin: id <= 2,
          role_ids: [id === 1 ? 2 : id === 2 ? 1 : id % 2 === 0 ? 3 : 4],
        },
      ]
    }),
  )
  const firstNames = [
    "Александр",
    "Мария",
    "Дмитрий",
    "Анна",
    "Михаил",
    "Елена",
    "Иван",
    "Ольга",
  ]
  const lastNames = [
    "Петров",
    "Соколова",
    "Иванов",
    "Смирнова",
    "Кузнецов",
    "Попова",
    "Волков",
    "Морозова",
  ]
  const users = new Map<number, MockUser>(
    Array.from({ length: 100 }, (_, index) => {
      const id = index + 1
      return [
        id,
        {
          id,
          username: id === 1 ? "admin" : `user${String(id).padStart(3, "0")}`,
          password: id === 1 ? "admin" : "demo",
          full_name:
            id === 1
              ? "Администратор"
              : `${lastNames[index % 8]} ${firstNames[index % 8]} ${String(id)}`,
          email:
            id === 1 ? "admin@example.test" : `user${String(id)}@example.test`,
          mobile_phone:
            id % 3 === 0 ? null : `+7 900 000 ${String(id).padStart(4, "0")}`,
          ip_phone: id % 4 === 0 ? String(1000 + id) : null,
          messenger: null,
          company: id % 5 === 0 ? null : "Демо-компания",
          department: `Отдел ${String(1 + (index % 12))}`,
          position: id % 2 === 0 ? "Специалист" : "Менеджер",
          is_active: id === 1 || id % 13 !== 0,
          auth_method: id % 7 === 0 ? "ldap" : "local",
          created_at: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
          photo_updated_at: null,
          is_deleted: false,
          deleted_at: null,
          deleted_by: null,
          group_ids:
            id === 1
              ? [1, 2]
              : uniqueIds([
                  1,
                  3 + (index % 48),
                  ...(id % 4 === 0 ? [3 + ((index + 1) % 48)] : []),
                ]),
        },
      ]
    }),
  )
  const ldapServers = new Map<number, LdapServer>(
    Array.from({ length: 30 }, (_, index) => {
      const id = index + 1
      const branch = `branch${String(id).padStart(2, "0")}`
      return [
        id,
        {
          id,
          name: `LDAP ${String(id).padStart(2, "0")}`,
          host: `dc.${branch}.example.test`,
          port: id % 2 === 0 ? 636 : 389,
          domain: `${branch}.example.test`,
          base_dn: `DC=${branch},DC=example,DC=test`,
          use_ssl: id % 2 === 0,
          bind_username: `svc-ldap@${branch}.example.test`,
          search_filter: "(objectClass=person)",
          is_active: true,
          priority: id,
          auto_login_enabled: id % 3 !== 0,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-01T00:00:00.000Z",
        },
      ]
    }),
  )
  return {
    users,
    ldapServers,
    nextLdapServerId: 31,
    groups,
    roles,
    photos: new Map<number, Blob>(),
    sessionUserId,
    nextUserId: 101,
    nextGroupId: 51,
    nextRoleId: 31,
  }
}
export type MockDatabase = ReturnType<typeof createMockDatabase>
export const readGroup = (group: MockGroup): Group => ({
  id: group.id,
  name: group.name,
  description: group.description,
  is_builtin: group.is_builtin,
})
export const readUser = (db: MockDatabase, user: MockUser): User => {
  const groups = user.group_ids.flatMap(id => {
    const group = db.groups.get(id)
    return group ? [group] : []
  })
  const roles = groups.flatMap(group =>
    group.role_ids.flatMap(id => {
      const role = db.roles.get(id)
      return role ? [role] : []
    }),
  )
  const is_admin = roles.some(role => role.name === "admin")
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    full_name: user.full_name,
    mobile_phone: user.mobile_phone,
    ip_phone: user.ip_phone,
    messenger: user.messenger,
    company: user.company,
    department: user.department,
    position: user.position,
    is_active: user.is_active,
    auth_method: user.auth_method,
    created_at: user.created_at,
    photo_updated_at: user.photo_updated_at,
    is_deleted: user.is_deleted,
    deleted_at: user.deleted_at,
    deleted_by: user.deleted_by,
    groups: groups.map(readGroup),
    is_admin,
    permissions: is_admin
      ? [...permissionNames]
      : [...new Set(roles.flatMap(role => role.permissions))],
  }
}
export const paginate = <T extends { id: number }>(items: T[], url: URL) => {
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1)
  const limit = Math.min(
    100,
    Math.max(1, Number(url.searchParams.get("limit")) || 20),
  )
  const field = url.searchParams.get("sort_by") ?? "id"
  const direction = url.searchParams.get("sort_order") === "desc" ? -1 : 1
  const sorted = [...items].sort((a, b) => {
    const left = field in a ? a[field as keyof T] : a.id
    const right = field in b ? b[field as keyof T] : b.id
    const comparison =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left ?? "").localeCompare(String(right ?? ""), "ru", {
            numeric: true,
          })
    return direction * (comparison || a.id - b.id)
  })
  return {
    items: sorted.slice((page - 1) * limit, page * limit),
    total: items.length,
    page,
    limit,
    pages: Math.ceil(items.length / limit),
  }
}
