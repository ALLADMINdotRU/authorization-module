import { useState } from "react"
import {
  Alert,
  Box,
  Checkbox,
  FormControlLabel,
  IconButton,
  Stack,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material"
import RestoreRounded from "@mui/icons-material/RestoreRounded"
import { useTranslation } from "react-i18next"
import {
  useDeleteUserMutation,
  useListUsersQuery,
  useRestoreUserMutation,
  type User,
  type UserSortField,
} from "../../../entities/user"
import {
  AdminList,
  CardFooter,
  DeleteDialog,
  RowActions,
  useListPage,
} from "../../../shared/ui/admin-list"
import { Identity, Status } from "./UserList"

export const UsersPage = () => {
  const { t } = useTranslation()
  const [showDeleted, setShowDeleted] = useState(false)
  const controls = useListPage<UserSortField>("id")
  const { page, limit, sort, setPage } = controls
  const query = useListUsersQuery({
    include_deleted: showDeleted,
    page,
    limit,
    ...sort,
  })
  const [deleteUser, { isLoading: isDeleting }] = useDeleteUserMutation()
  const [restore, { isLoading: isRestoring, isError: restoreError }] =
    useRestoreUserMutation()
  const [target, setTarget] = useState<User>()
  const narrow = useMediaQuery(theme => theme.breakpoints.down(1280))
  const sortLabels: Record<UserSortField, string> = {
    id: "ID",
    username: t("common.username"),
    full_name: t("common.fullName"),
    email: t("common.email"),
    company: t("common.company"),
    department: t("common.department"),
    position: t("common.position"),
    is_active: t("common.active"),
    deleted_at: t("users.deletedAt"),
    mobile_phone: t("userForm.mobilePhone"),
    ip_phone: t("userForm.ipPhone"),
    messenger: t("userForm.messenger"),
    auth_method: t("userForm.authMethod"),
    created_at: t("common.createdAt"),
    is_deleted: t("common.deleted"),
  }

  const actions = (user: User) => (
    <RowActions
      to={`/users/${String(user.id)}/edit`}
      onDelete={
        user.is_deleted
          ? undefined
          : () => {
              setTarget(user)
            }
      }
    >
      {user.is_deleted && (
        <Tooltip title={t("common.restore")}>
          <Box component="span">
            <IconButton
              aria-label={t("common.restore")}
              disabled={isRestoring}
              onClick={() => {
                void restore(user.id)
              }}
              sx={{ color: "success.main" }}
            >
              <RestoreRounded fontSize="small" />
            </IconButton>
          </Box>
        </Tooltip>
      )}
    </RowActions>
  )

  return (
    <>
      <AdminList<User, UserSortField>
        {...controls}
        query={query}
        keyOf={user => user.id}
        sortLabels={sortLabels}
        title={t("users.title")}
        empty={t("users.empty")}
        loadError={t("users.loadError")}
        createTo="/users/create"
        notice={
          restoreError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {t("users.restoreError")}
            </Alert>
          )
        }
        toolbar={
          <FormControlLabel
            sx={{ m: 0, ml: -1 }}
            label={t("users.showDeleted")}
            slotProps={{ typography: { variant: "body2" } }}
            control={
              <Checkbox
                size="small"
                checked={showDeleted}
                onChange={(_, checked) => {
                  setShowDeleted(checked)
                  setPage(1)
                }}
              />
            }
          />
        }
        columns={[
          { field: "id", label: "ID", width: 62, render: user => user.id },
          {
            field: "full_name",
            label: t("users.person"),
            width: narrow ? "34%" : "29%",
            render: user => <Identity user={user} showEmail={narrow} />,
          },
          ...(narrow
            ? []
            : [
                {
                  field: "email" as const,
                  label: t("common.email"),
                  width: "23%",
                  render: (user: User) => user.email ?? "—",
                },
              ]),
          {
            field: "company",
            label: t("common.company"),
            width: narrow ? "23%" : "19%",
            render: user => (
              <>
                {user.company ?? "—"}
                <Typography
                  variant="body2"
                  color="textSecondary"
                  sx={{ fontSize: "0.8125rem" }}
                >
                  {user.department}
                </Typography>
                {narrow && (
                  <Typography variant="body2" color="textSecondary">
                    {user.position}
                  </Typography>
                )}
              </>
            ),
          },
          ...(narrow
            ? []
            : [
                {
                  field: "position" as const,
                  label: t("common.position"),
                  width: "16%",
                  render: (user: User) => user.position ?? "—",
                },
              ]),
          {
            field: "is_active",
            label: t("users.status"),
            width: 126,
            render: user => <Status user={user} />,
          },
        ]}
        actions={actions}
        card={user => (
          <>
            <Stack
              direction="row"
              sx={{
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
              }}
            >
              <Identity user={user} />
              <Typography variant="caption" color="textSecondary">
                #{user.id}
              </Typography>
            </Stack>
            <Box>
              <Typography variant="body2">{user.email ?? "—"}</Typography>
              <Typography variant="body2" color="textSecondary">
                {[user.company, user.department, user.position]
                  .filter(Boolean)
                  .join(" · ")}
              </Typography>
            </Box>
            <CardFooter>
              <Status user={user} />
              {actions(user)}
            </CardFooter>
          </>
        )}
      />
      {target && (
        <DeleteDialog
          title={t("users.deleteDialogTitle")}
          message={t("users.deleteDialogBody", { username: target.username })}
          failure={t("users.deleteError")}
          busy={isDeleting}
          onClose={() => {
            setTarget(undefined)
          }}
          onDelete={() => deleteUser(target.id).unwrap()}
        />
      )}
    </>
  )
}
