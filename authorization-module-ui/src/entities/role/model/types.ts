import type { ListSort } from "../../../shared/api/types"

export type Role = {
  id: number
  name: string
  description: string | null
  permissions: string[]
}

export type RoleCreate = {
  name: string
  description?: string | null
  permissions?: string[]
}

export type RoleUpdate = Partial<RoleCreate>

export type RoleSortField = Exclude<keyof Role, "permissions">

export type ListRolesArgs = Partial<ListSort<RoleSortField>> & {
  page?: number
  limit?: number
}
