import type { ListSort } from "../../../shared/api/types"

export type Group = {
  id: number
  name: string
  description: string | null
  is_builtin: boolean
}

export type GroupCreate = Pick<Group, "name" | "description">
export type GroupUpdate = Partial<GroupCreate>
export type GroupSortField = keyof Group
export type ListGroupsArgs = Partial<ListSort<GroupSortField>> & {
  page?: number
  limit?: number
}
