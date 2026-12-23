import type { Role } from "../../role/model/types"
import type { ListSort } from "../../../shared/api/types"
import type { Group } from "../../group/model/types"
export type { Group } from "../../group/model/types"

export type UserProfile = {
  id: number
  username: string
  email: string | null
  full_name: string | null
  mobile_phone: string | null
  ip_phone: string | null
  messenger: string | null
  company: string | null
  department: string | null
  position: string | null
  is_active: boolean
  auth_method: string
  created_at: string
  photo_updated_at?: string | null
  permissions?: string[]
  is_admin?: boolean
}

export type User = UserProfile & {
  roles?: Role[]
  groups?: Group[]
  is_deleted: boolean
  deleted_at: string | null
  deleted_by: number | null
}

export type UserCreate = {
  role_ids?: number[] | null
  group_ids?: number[] | null
  username: string
  password?: string | null
  email?: string | null
  full_name?: string | null
  mobile_phone?: string | null
  ip_phone?: string | null
  messenger?: string | null
  company?: string | null
  department?: string | null
  position?: string | null
  auth_method?: string
  is_active?: boolean
}

export type UserUpdate = Partial<Omit<UserCreate, "group_ids" | "role_ids">> & {
  role_ids?: number[]
  group_ids?: number[]
}

export type UserSortField = Exclude<
  keyof User,
  | "roles"
  | "deleted_by"
  | "photo_updated_at"
  | "permissions"
  | "is_admin"
  | "groups"
>

export type ListUsersArgs = Partial<ListSort<UserSortField>> & {
  include_deleted: boolean
  page?: number
  limit?: number
}

export type { Page } from "../../../shared/api/types"
