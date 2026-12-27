import { useId, useState } from "react"
import {
  Box,
  CircularProgress,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material"
import MoreVertRounded from "@mui/icons-material/MoreVertRounded"
import PeopleOutlineRounded from "@mui/icons-material/PeopleOutlineRounded"
import DnsOutlined from "@mui/icons-material/DnsOutlined"
import LockOutlined from "@mui/icons-material/LockOutlined"
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded"
import NetworkCheckRounded from "@mui/icons-material/NetworkCheckRounded"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useAppDispatch } from "../../../app/hooks"
import {
  useDeleteLdapServerMutation,
  useListLdapServersQuery,
  useTestLdapServerMutation,
  type LdapServer,
  type LdapServerSortField,
} from "../../../entities/ldap-server"
import {
  getApiErrorDetail,
  isForbiddenError,
} from "../../../shared/api/baseApi"
import { showNotification } from "../../../shared/notifications"
import {
  AdminList,
  CardFooter,
  DeleteDialog,
  RowActions,
  RowName,
  StatusChip,
  useListPage,
} from "../../../shared/ui/admin-list"

const serverPath = (server: LdapServer) => `/ldap-servers/${String(server.id)}`

function ServerActions({
  server,
  testing,
  onTest,
  onDelete,
}: {
  server: LdapServer
  testing?: number
  onTest: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const id = useId()
  const close = () => {
    setAnchor(null)
  }
  const more = t("ldapServers.more", { name: server.name })
  return (
    <RowActions to={serverPath(server) + "/edit"}>
      <Tooltip title={t("navigation.users")}>
        <IconButton
          component={Link}
          to={serverPath(server) + "/users"}
          aria-label={t("navigation.users")}
          sx={{ color: "text.secondary" }}
        >
          <PeopleOutlineRounded fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title={more}>
        <IconButton
          aria-label={more}
          aria-haspopup="menu"
          aria-controls={anchor ? id : undefined}
          aria-expanded={Boolean(anchor)}
          onClick={event => {
            setAnchor(event.currentTarget)
          }}
          sx={{ color: "text.secondary" }}
        >
          {testing === server.id ? (
            <CircularProgress size={18} />
          ) : (
            <MoreVertRounded fontSize="small" />
          )}
        </IconButton>
      </Tooltip>
      <Menu
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={close}
        slotProps={{ list: { id, "aria-label": more } }}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <MenuItem
          disabled={testing !== undefined}
          onClick={() => {
            close()
            onTest()
          }}
        >
          <ListItemIcon>
            <NetworkCheckRounded fontSize="small" />
          </ListItemIcon>
          {t("ldapServers.testConnection")}
        </MenuItem>
        <MenuItem
          onClick={() => {
            close()
            onDelete()
          }}
          sx={{ color: "error.main" }}
        >
          <ListItemIcon sx={{ color: "inherit" }}>
            <DeleteOutlineRounded fontSize="small" />
          </ListItemIcon>
          {t("common.delete")}
        </MenuItem>
      </Menu>
    </RowActions>
  )
}

export const LdapServersPage = () => {
  const { t } = useTranslation()
  const dispatch = useAppDispatch()
  const controls = useListPage<LdapServerSortField>("id")
  const { page, limit, sort } = controls
  const query = useListLdapServersQuery({ page, limit, ...sort })
  const [remove, { isLoading }] = useDeleteLdapServerMutation()
  const [testServer, test] = useTestLdapServerMutation()
  const [target, setTarget] = useState<LdapServer>()
  const narrow = useMediaQuery(theme => theme.breakpoints.down(1320))
  const sortLabels: Record<LdapServerSortField, string> = {
    id: "ID",
    name: t("ldapServers.name"),
    host: t("ldapServers.host"),
    port: t("ldapServers.port"),
    use_ssl: t("ldapServers.ssl"),
    priority: t("ldapServers.priority"),
    is_active: t("common.active"),
    domain: t("ldapServerForm.domain"),
    base_dn: t("ldapServerForm.baseDn"),
    bind_username: t("ldapServerForm.bindUsername"),
    search_filter: t("ldapServerForm.searchFilter"),
    auto_login_enabled: t("ldapServerForm.autoLogin"),
    created_at: t("common.createdAt"),
    updated_at: t("common.updatedAt"),
  }

  const handleTest = async (server: LdapServer) => {
    const { data, error } = await testServer(server.id)
    if (isForbiddenError(error)) return
    const success = data?.success === true
    const detail = getApiErrorDetail(error && "data" in error && error.data)
    const message =
      detail ??
      (data?.message?.trim()
        ? data.message
        : t(success ? "ldapServers.testSuccess" : "ldapServers.testFailure"))
    dispatch(
      showNotification({
        message: server.name + " · " + message,
        severity: success ? "success" : "error",
      }),
    )
  }
  const actions = (server: LdapServer) => (
    <ServerActions
      server={server}
      testing={test.isLoading ? test.originalArgs : undefined}
      onTest={() => {
        void handleTest(server)
      }}
      onDelete={() => {
        setTarget(server)
      }}
    />
  )
  const endpoint = (server: LdapServer) => (
    <Box component="span" sx={{ overflowWrap: "anywhere" }}>
      {server.host}
      <Box
        component="span"
        sx={{ color: "text.secondary", whiteSpace: "nowrap" }}
      >
        :{server.port}
      </Box>
    </Box>
  )
  const title = (server: LdapServer) => (
    <RowName
      to={serverPath(server) + "/edit"}
      name={server.name}
      icon={<DnsOutlined />}
      detail={
        narrow ? (
          <>
            {endpoint(server)}
            {server.use_ssl && (
              <LockOutlined
                color="success"
                aria-label="LDAPS"
                sx={{ verticalAlign: "middle", ml: 0.5, fontSize: 15 }}
              />
            )}
          </>
        ) : (
          server.domain
        )
      }
    />
  )
  const status = (server: LdapServer) => (
    <StatusChip
      label={t(server.is_active ? "common.active" : "common.inactive")}
      color={server.is_active ? "success" : "default"}
    />
  )
  const protocol = (server: LdapServer) => (server.use_ssl ? "LDAPS" : "LDAP")
  return (
    <>
      <AdminList<LdapServer, LdapServerSortField>
        {...controls}
        query={query}
        keyOf={server => server.id}
        sortLabels={sortLabels}
        title={t("ldapServers.title")}
        empty={t("ldapServers.empty")}
        loadError={t("ldapServers.loadError")}
        createTo="/ldap-servers/create"
        actions={actions}
        actionsWidth={150}
        columns={[
          { field: "id", label: "ID", width: 62, render: server => server.id },
          {
            field: "name",
            label: t("ldapServers.server"),
            width: narrow ? undefined : "22%",
            render: title,
          },
          ...(narrow
            ? []
            : [
                {
                  field: "host" as const,
                  label: t("ldapServers.address"),
                  render: endpoint,
                },
                {
                  field: "use_ssl" as const,
                  label: t("ldapServers.protocol"),
                  width: 110,
                  render: (server: LdapServer) => (
                    <Stack
                      direction="row"
                      sx={{ alignItems: "center", gap: 0.5 }}
                    >
                      {protocol(server)}
                      {server.use_ssl && (
                        <LockOutlined color="success" sx={{ fontSize: 16 }} />
                      )}
                    </Stack>
                  ),
                },
              ]),
          {
            field: "priority",
            label: sortLabels.priority,
            width: 120,
            render: server => server.priority,
          },
          {
            field: "is_active",
            label: t("users.status"),
            width: 130,
            render: status,
          },
        ]}
        card={server => (
          <>
            {title(server)}
            <Typography color="textSecondary" variant="body2">
              {protocol(server)} · {t("ldapServers.priority")} {server.priority}
            </Typography>
            <CardFooter>
              {status(server)}
              {actions(server)}
            </CardFooter>
          </>
        )}
      />
      {target && (
        <DeleteDialog
          title={t("ldapServers.deleteDialogTitle")}
          message={t("ldapServers.deleteDialogBody", { name: target.name })}
          failure={t("ldapServers.deleteError")}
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
