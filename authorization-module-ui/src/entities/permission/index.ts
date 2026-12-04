import { baseApi } from "../../shared/api/baseApi"

export type Permission = {
  id: number
  namespace: string
  resource: string
  action: string
  method: string
  path: string
  protected: boolean
  is_builtin: boolean
  name: string
}

const permissionApi = baseApi.injectEndpoints({
  endpoints: build => ({
    listPermissions: build.query<Permission[], undefined>({
      query: () => "/auth/admin/rest/permissions",
    }),
  }),
})

export const { useListPermissionsQuery } = permissionApi
