import { useState } from "react"
import {
  Alert,
  Avatar,
  Box,
  Button,
  Stack,
  Typography,
  useMediaQuery,
} from "@mui/material"
import PersonAddAltOutlined from "@mui/icons-material/PersonAddAltOutlined"
import LockOpenOutlined from "@mui/icons-material/LockOpenOutlined"
import BlockOutlined from "@mui/icons-material/BlockOutlined"
import InfoOutlined from "@mui/icons-material/InfoOutlined"
import { getUserIdentity } from "../../../entities/user"
import {
  AdminList,
  StatusChip,
  CardFooter,
} from "../../../shared/ui/admin-list"
import { getApiErrorDetail } from "../../../shared/api/baseApi"
import { useTranslation } from "react-i18next"
import { Navigate, useParams } from "react-router-dom"
import {
  useImportLdapUserMutation,
  useListLdapUsersQuery,
} from "../../../entities/ldap-server"
import type { LdapUser } from "../../../entities/ldap-server"
const getStatus = ({ in_db, is_active }: LdapUser) => {
  if (!in_db) return "notImported"
  return is_active ? "active" : "blocked"
}

const statuses = {
  notImported: {
    label: "ldapUsers.notImported",
    color: "default",
    action: "ldapUsers.add",
    actionColor: "primary",
  },
  active: {
    label: "common.active",
    color: "success",
    action: "ldapUsers.block",
    actionColor: "error",
  },
  blocked: {
    label: "ldapUsers.blocked",
    color: "error",
    action: "ldapUsers.unblock",
    actionColor: "primary",
  },
} as const

const LdapUsersList = ({ serverId }: { serverId: number }) => {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const query = useListLdapUsersQuery(
    { serverId, page, limit },
    { refetchOnMountOrArgChange: true },
  )
  const [importUser, { error, isLoading, reset }] = useImportLdapUserMutation()
  const narrow = useMediaQuery(theme => theme.breakpoints.down("lg"))
  const identity = (user: LdapUser) => {
    const { displayName, initials } = getUserIdentity(user)
    return (
      <Stack
        direction="row"
        sx={{ gap: 1.5, alignItems: "center", minWidth: 0 }}
      >
        <Avatar
          aria-hidden
          src={
            user.thumbnail
              ? `data:image/jpeg;base64,${user.thumbnail}`
              : undefined
          }
          sx={{
            width: 38,
            height: 38,
            color: "primary.main",
            bgcolor: "action.selected",
            fontSize: "0.8125rem",
            fontWeight: 600,
          }}
        >
          {initials}
        </Avatar>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {displayName}
          </Typography>
          {displayName !== user.username &&
            (narrow || user.username !== user.email) && (
              <Typography variant="body2" color="textSecondary">
                {user.username}
              </Typography>
            )}
          {narrow && user.email && user.email !== user.username && (
            <Typography variant="body2" color="textSecondary">
              {user.email}
            </Typography>
          )}
        </Box>
      </Stack>
    )
  }
  const status = (user: LdapUser) => {
    const config = statuses[getStatus(user)]
    return <StatusChip label={t(config.label)} color={config.color} />
  }
  const actions = (user: LdapUser) => {
    const state = getStatus(user)
    const config = statuses[state]
    return (
      <Button
        color={config.actionColor}
        size="small"
        disabled={isLoading || query.isFetching}
        startIcon={
          state === "active" ? (
            <BlockOutlined />
          ) : state === "blocked" ? (
            <LockOpenOutlined />
          ) : (
            <PersonAddAltOutlined />
          )
        }
        onClick={() => {
          void importUser({
            serverId,
            username: user.username,
            is_active: state !== "active",
          })
        }}
      >
        {t(config.action)}
      </Button>
    )
  }
  return (
    <AdminList<LdapUser, never>
      query={query}
      page={page}
      setPage={value => {
        reset()
        setPage(value)
      }}
      limit={limit}
      setLimit={setLimit}
      keyOf={user => user.username}
      title={t("ldapUsers.title")}
      empty={t("ldapUsers.empty")}
      loadError={t("ldapUsers.loadError")}
      busy={isLoading}
      notice={
        error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {getApiErrorDetail("data" in error ? error.data : undefined) ??
              t("ldapUsers.actionError")}
          </Alert>
        )
      }
      toolbar={
        <Stack direction="row" sx={{ alignItems: "center", gap: 1.5 }}>
          <InfoOutlined color="primary" fontSize="small" />
          <Typography variant="body2" color="textSecondary">
            {t("ldapUsers.defaultRoleHint")}
          </Typography>
        </Stack>
      }
      columns={[
        { label: t("users.person"), render: identity },
        ...(narrow
          ? []
          : [
              {
                label: t("common.email"),
                width: "30%",
                render: (user: LdapUser) => user.email ?? "—",
              },
            ]),
        { label: t("users.status"), width: 164, render: status },
      ]}
      card={user => (
        <>
          {identity(user)}
          <CardFooter>
            {status(user)}
            {actions(user)}
          </CardFooter>
        </>
      )}
      actions={actions}
      actionsWidth={195}
    />
  )
}
export const LdapUsersPage = () => {
  const { id } = useParams()
  const serverId = Number(id)

  if (
    !id ||
    !/^\d+$/.test(id) ||
    !Number.isSafeInteger(serverId) ||
    serverId < 1
  ) {
    return <Navigate to="/ldap-servers" replace />
  }

  return <LdapUsersList key={serverId} serverId={serverId} />
}
