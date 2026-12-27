import { useState } from "react"
import { Chip, Typography } from "@mui/material"
import GroupsOutlined from "@mui/icons-material/GroupsOutlined"
import { useTranslation } from "react-i18next"
import {
  useDeleteGroupMutation,
  useListGroupsQuery,
  type Group,
  type GroupSortField,
} from "../../../entities/group"
import {
  AdminList,
  CardFooter,
  DeleteDialog,
  RowName,
  RowActions,
  useListPage,
} from "../../../shared/ui/admin-list"

const editPath = (item: Group) => `/groups/${String(item.id)}/edit`

export const GroupsPage = () => {
  const { t } = useTranslation()
  const controls = useListPage<GroupSortField>("id")
  const { page, limit, sort } = controls
  const query = useListGroupsQuery({ page, limit, ...sort })
  const [remove, { isLoading }] = useDeleteGroupMutation()
  const [target, setTarget] = useState<Group>()
  const labels = {
    id: "ID",
    name: t("groups.name"),
    description: t("groups.description"),
    is_builtin: t("groups.builtin"),
  }
  const title = (item: Group) => (
    <RowName to={editPath(item)} name={item.name} icon={<GroupsOutlined />} />
  )
  const actions = (item: Group) => (
    <RowActions
      to={editPath(item)}
      onDelete={
        item.is_builtin
          ? undefined
          : () => {
              setTarget(item)
            }
      }
    />
  )
  const detail = (item: Group) =>
    item.is_builtin ? (
      <Chip
        label={t("groups.builtin")}
        size="small"
        sx={{ color: "primary.main", bgcolor: "action.selected" }}
      />
    ) : (
      <Typography variant="body2" color="textSecondary">
        {t("groups.custom")}
      </Typography>
    )
  return (
    <>
      <AdminList<Group, GroupSortField>
        {...controls}
        query={query}
        keyOf={item => item.id}
        sortLabels={labels}
        title={t("groups.title")}
        empty={t("groups.empty")}
        loadError={t("groups.loadError")}
        createTo="/groups/create"
        actions={actions}
        columns={[
          { field: "id", label: "ID", width: 62, render: item => item.id },
          { field: "name", label: labels.name, width: "30%", render: title },
          {
            field: "description",
            label: labels.description,
            render: item => (
              <Typography variant="body2" color="textSecondary">
                {item.description ?? "—"}
              </Typography>
            ),
          },
          {
            field: "is_builtin",
            label: t("groups.type"),
            width: 150,
            render: detail,
          },
        ]}
        card={item => (
          <>
            {title(item)}
            <Typography variant="body2" color="textSecondary">
              {item.description ?? "—"}
            </Typography>
            <CardFooter>
              {detail(item)}
              {actions(item)}
            </CardFooter>
          </>
        )}
      />
      {target && (
        <DeleteDialog
          title={t("groups.deleteDialogTitle")}
          message={t("groups.deleteDialogBody", { name: target.name })}
          failure={t("groups.deleteError")}
          busy={isLoading}
          onClose={() => {
            setTarget(undefined)
          }}
          onDelete={() => remove(target.id).unwrap()}
        />
      )}
    </>
  )
}
