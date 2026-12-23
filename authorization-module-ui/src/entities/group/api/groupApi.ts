import { baseApi } from "../../../shared/api/baseApi"
import type { Page } from "../../../shared/api/types"
import type { UserProfile } from "../../user"
import type {
  Group,
  GroupCreate,
  GroupUpdate,
  ListGroupsArgs,
} from "../model/types"

const groupsListTag = { type: "Groups", id: "LIST" } as const

export const groupApi = baseApi.injectEndpoints({
  endpoints: build => ({
    listGroups: build.query<Page<Group>, ListGroupsArgs>({
      query: ({ page = 1, limit = 20, sort_by, sort_order }) => ({
        url: "/auth/admin/rest/groups",
        params: { page, limit, sort_by, sort_order },
      }),
      providesTags: [groupsListTag],
    }),
    getGroup: build.query<Group, number>({
      query: id => `/auth/admin/rest/groups/${String(id)}`,
      keepUnusedDataFor: 0,
      providesTags: (_result, _error, id) => [{ type: "Groups", id }],
    }),
    createGroup: build.mutation<Group, GroupCreate>({
      query: body => ({ url: "/auth/admin/rest/groups", method: "POST", body }),
      invalidatesTags: (_result, error) => (error ? [] : [groupsListTag]),
    }),
    updateGroup: build.mutation<Group, { id: number; data: GroupUpdate }>({
      query: ({ id, data }) => ({
        url: `/auth/admin/rest/groups/${String(id)}`,
        method: "PATCH",
        body: data,
      }),
      invalidatesTags: (_result, error, { id }) =>
        error ? [] : [groupsListTag, { type: "Groups", id }, "Users"],
    }),
    deleteGroup: build.mutation<undefined, number>({
      query: id => ({
        url: `/auth/admin/rest/groups/${String(id)}`,
        method: "DELETE",
      }),
      invalidatesTags: (_result, error, id) =>
        error
          ? []
          : [groupsListTag, { type: "Groups", id }, "Users", "Profile"],
    }),
    getGroupUsers: build.query<{ users: UserProfile[] }, number>({
      query: id => `/auth/admin/rest/groups/${String(id)}/users`,
      keepUnusedDataFor: 0,
      providesTags: (_result, _error, id) => [
        { type: "Groups", id: `users-${String(id)}` },
        "Users",
      ],
    }),
    setGroupUsers: build.mutation<
      { users: UserProfile[] },
      { id: number; user_ids: number[] }
    >({
      query: ({ id, user_ids }) => ({
        url: `/auth/admin/rest/groups/${String(id)}/users`,
        method: "PUT",
        body: { user_ids },
      }),
      invalidatesTags: (_result, error, { id }) =>
        error
          ? []
          : [{ type: "Groups", id: `users-${String(id)}` }, "Users", "Profile"],
    }),
  }),
})

export const {
  useListGroupsQuery,
  useGetGroupQuery,
  useCreateGroupMutation,
  useUpdateGroupMutation,
  useDeleteGroupMutation,
  useGetGroupUsersQuery,
  useSetGroupUsersMutation,
} = groupApi
