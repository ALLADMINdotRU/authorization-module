import { useState } from "react"
import { useTranslation } from "react-i18next"
import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined"
import PeopleOutlineRounded from "@mui/icons-material/PeopleOutlineRounded"
import { type Role, useListRolesQuery } from "../../../entities/role"
import {
  type UserProfile,
  getUserIdentity,
  getUserPhotoUrl,
  useListUsersQuery,
} from "../../../entities/user"
import { UserAvatar } from "../UserAvatar"
import { AssignmentPicker, type Selection } from "./AssignmentPicker"
export { AssignmentPicker }

export function RolesPicker(props: Selection<Role>) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const query = useListRolesQuery({
    page,
    limit: 20,
    sort_by: "id",
    sort_order: "asc",
  })
  return (
    <AssignmentPicker<Role>
      {...props}
      title={t("roles.title")}
      icon={<AdminPanelSettingsOutlined />}
      options={query.currentData?.items ?? []}
      total={query.data?.total}
      describe={role => ({
        label: role.name,
        name: role.name,
        description: role.description,
      })}
      pagination={{ page, pages: query.data?.pages ?? page, setPage }}
      loading={query.isFetching}
      error={query.error}
      onRetry={() => {
        void query.refetch()
      }}
    />
  )
}

export function UsersPicker({
  title,
  ...props
}: Selection<UserProfile> & { title?: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const query = useListUsersQuery({
    include_deleted: false,
    page,
    limit: 20,
    sort_by: "id",
    sort_order: "asc",
  })
  return (
    <AssignmentPicker<UserProfile>
      {...props}
      title={title ?? t("groups.members")}
      icon={<PeopleOutlineRounded />}
      options={query.currentData?.items ?? []}
      total={query.data?.total}
      describe={user => {
        const { displayName, initials } = getUserIdentity(user)
        return {
          label: user.username,
          name: displayName,
          description:
            displayName === user.username ? user.email : user.username,
          avatar: (
            <UserAvatar
              id={user.id}
              size={33}
              src={getUserPhotoUrl(user, "avatar")}
              initials={initials}
            />
          ),
        }
      }}
      pagination={{ page, pages: query.data?.pages ?? page, setPage }}
      loading={query.isFetching}
      error={query.error}
      onRetry={() => {
        void query.refetch()
      }}
    />
  )
}
