import { useState } from "react"
import { Chip, Typography } from "@mui/material"
import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined"
import { useTranslation } from "react-i18next"
import {
  useDeleteRoleMutation,
  useListRolesQuery,
  type Role,
  type RoleSortField,
} from "../../../entities/role"
import {
  AdminList,
  CardFooter,
  DeleteDialog,
  RowName,
  RowActions,
  useListPage,
} from "../../../shared/ui/admin-list"

const editPath = (item: Role) => `/roles/${String(item.id)}/edit`

export const RolesPage = () => {
  const { t } = useTranslation()
  const controls = useListPage<RoleSortField>("id")
  const { page, limit, sort } = controls
  const query = useListRolesQuery({ page, limit, ...sort })
  const [remove, { isLoading }] = useDeleteRoleMutation()
  const [target, setTarget] = useState<Role>()
  const labels = {
    id: "ID",
    name: t("roles.name"),
    description: t("roles.description"),
  }
  const system = (item: Role) => item.name === "admin" || item.name === "user"
  const title = (item: Role) => (
    <RowName
      to={editPath(item)}
      name={item.name}
      icon={<AdminPanelSettingsOutlined />}
      detail={
        system(item) ? (
          <Chip
            label={t("groups.builtin")}
            size="small"
            sx={{
              height: 19,
              bgcolor: "action.selected",
              color: "primary.main",
              fontSize: "0.6875rem",
            }}
          />
        ) : undefined
      }
    />
  )
  const actions = (item: Role) => (
    <RowActions
      to={editPath(item)}
      onDelete={
        system(item)
          ? undefined
          : () => {
              setTarget(item)
            }
      }
    />
  )
  const count = (item: Role) =>
    item.name === "admin"
      ? t("permissions.all")
      : Array.isArray(item.permissions)
        ? item.permissions.length
        : "—"
  const detail = (item: Role) => (
    <Typography variant="body2" color="textSecondary">
      {count(item)}
    </Typography>
  )
  return (
    <>
      <AdminList<Role, RoleSortField>
        {...controls}
        query={query}
        keyOf={item => item.id}
        sortLabels={labels}
        title={t("roles.title")}
        empty={t("roles.empty")}
        loadError={t("roles.loadError")}
        createTo="/roles/create"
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
          { label: t("permissions.count"), width: 110, render: detail },
        ]}
        card={item => (
          <>
            {title(item)}
            <Typography variant="body2" color="textSecondary">
              {item.description ?? "—"}
            </Typography>
            <CardFooter>
              <Typography variant="body2" color="textSecondary">
                {t("permissions.count")} · {count(item)}
              </Typography>
              {actions(item)}
            </CardFooter>
          </>
        )}
      />
      {target && (
        <DeleteDialog
          title={t("roles.deleteDialogTitle")}
          message={t("roles.deleteDialogBody", { name: target.name })}
          failure={t("roles.deleteError")}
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
