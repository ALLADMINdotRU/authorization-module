import GroupsOutlined from "@mui/icons-material/GroupsOutlined"
import {
  FormLayout,
  FormSection,
  FormActions,
  formColumns,
} from "../../../shared/ui/form"
import { useRef, useState } from "react"
import type { SubmitEvent } from "react"
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  TextField,
  Stack,
} from "@mui/material"
import { skipToken } from "@reduxjs/toolkit/query"
import { useTranslation } from "react-i18next"
import { useNavigate, useParams } from "react-router-dom"
import {
  useCreateGroupMutation,
  useGetGroupQuery,
  useGetGroupRolesQuery,
  useGetGroupUsersQuery,
  useSetGroupRolesMutation,
  useSetGroupUsersMutation,
  useUpdateGroupMutation,
} from "../../../entities/group"
import type { Group, GroupUpdate } from "../../../entities/group"
import type { Role } from "../../../entities/role"
import type { UserProfile } from "../../../entities/user"
import {
  getApiErrorDetail,
  isForbiddenError,
} from "../../../shared/api/baseApi"
import { AccessDenied } from "../../../shared/ui/access-denied"
import { SaveErrorAlert } from "../../../shared/ui/save-error-alert"
import { GroupRolesPicker, GroupUsersPicker } from "./GroupAssignments"

const sameIds = (left: Set<number>, right: Set<number>) =>
  left.size === right.size && Array.from(left).every(id => right.has(id))

const GroupForm = ({
  group,
  roles = [],
  users = [],
}: {
  group?: Group
  roles?: Role[]
  users?: UserProfile[]
}) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [name, setName] = useState(group?.name ?? "")
  const [description, setDescription] = useState(group?.description ?? "")
  const [roleIds, setRoleIds] = useState(new Set(roles.map(role => role.id)))
  const [userIds, setUserIds] = useState(new Set(users.map(user => user.id)))
  const [error, setError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [savedPart, setSavedPart] = useState(false)
  // Each endpoint commits separately. Retain successful steps so retries do not
  // create a second group or overwrite an already saved assignment.
  const saved = useRef({ group, roleIds, userIds })
  const [createGroup] = useCreateGroupMutation()
  const [updateGroup] = useUpdateGroupMutation()
  const [setGroupRoles] = useSetGroupRolesMutation()
  const [setGroupUsers] = useSetGroupUsersMutation()

  const onSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving || !name.trim()) return
    setIsSaving(true)
    setError(null)
    try {
      let previous = saved.current.group
      if (previous) {
        const data: GroupUpdate = {}
        if (!previous.is_builtin && name.trim() !== previous.name)
          data.name = name.trim()
        // The current backend ignores null on PATCH; an empty string clears it.
        if (description.trim() !== (previous.description ?? ""))
          data.description = description.trim()
        if (Object.keys(data).length > 0) {
          previous = await updateGroup({
            id: previous.id,
            data,
          }).unwrap()
          setSavedPart(true)
        }
      } else {
        previous = await createGroup({
          name: name.trim(),
          description: description.trim() || null,
        }).unwrap()
        setSavedPart(true)
      }
      saved.current.group = previous
      const id = previous.id
      if (!sameIds(roleIds, saved.current.roleIds)) {
        await setGroupRoles({ id, role_ids: Array.from(roleIds) }).unwrap()
        saved.current.roleIds = new Set(roleIds)
        setSavedPart(true)
      }
      if (!sameIds(userIds, saved.current.userIds)) {
        await setGroupUsers({ id, user_ids: Array.from(userIds) }).unwrap()
        saved.current.userIds = new Set(userIds)
        setSavedPart(true)
      }
      await navigate("/groups")
    } catch (error) {
      setError(
        getApiErrorDetail(
          typeof error === "object" && error !== null && "data" in error
            ? error.data
            : undefined,
        ) ?? t("common.saveError"),
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <FormLayout
      onSubmit={event => {
        void onSubmit(event)
      }}
    >
      <Box sx={formColumns}>
        <FormSection title={t("common.details")} icon={<GroupsOutlined />}>
          <Stack spacing={2}>
            {group?.is_builtin && (
              <Alert severity="info" sx={{ borderRadius: 2 }}>
                {t("groups.builtinHint")}
              </Alert>
            )}
            <TextField
              size="small"
              fullWidth
              label={t("groups.name")}
              value={name}
              onChange={event => {
                setName(event.target.value)
              }}
              required
              disabled={isSaving || group?.is_builtin}
              error={name.length > 0 && !name.trim()}
              helperText={
                name.length > 0 && !name.trim()
                  ? t("roleForm.nameRequired")
                  : undefined
              }
            />
            <TextField
              size="small"
              fullWidth
              label={t("groups.description")}
              value={description}
              onChange={event => {
                setDescription(event.target.value)
              }}
              multiline
              minRows={3}
              disabled={isSaving}
            />
          </Stack>
        </FormSection>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <GroupRolesPicker
            assigned={roles}
            selected={roleIds}
            onChange={setRoleIds}
            disabled={isSaving}
          />
          <GroupUsersPicker
            assigned={users}
            selected={userIds}
            onChange={setUserIds}
            disabled={isSaving}
          />
        </Stack>
      </Box>
      <FormActions backTo="/groups" saving={isSaving} disabled={!name.trim()}>
        {error && (
          <SaveErrorAlert>
            {savedPart && <>{t("groups.partialSave")} </>}
            {error}
          </SaveErrorAlert>
        )}
      </FormActions>
    </FormLayout>
  )
}

export const GroupFormPage = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const queryId = id === undefined ? skipToken : Number(id)
  const group = useGetGroupQuery(queryId)
  const roles = useGetGroupRolesQuery(queryId)
  const users = useGetGroupUsersQuery(queryId)
  const ready =
    id === undefined ||
    (group.currentData && roles.currentData && users.currentData)
  const error = !ready ? (group.error ?? roles.error ?? users.error) : undefined

  if (!ready && [group.error, roles.error, users.error].some(isForbiddenError))
    return <AccessDenied />
  if (error)
    return (
      <Alert
        severity="error"
        sx={{ m: 2 }}
        action={
          <Button
            color="inherit"
            onClick={() => {
              if (group.error) void group.refetch()
              if (roles.error) void roles.refetch()
              if (users.error) void users.refetch()
            }}
          >
            {t("userForm.retry")}
          </Button>
        }
      >
        {getApiErrorDetail("data" in error ? error.data : undefined) ??
          t("groups.loadError")}
      </Alert>
    )
  if (
    id !== undefined &&
    (!group.currentData || !roles.currentData || !users.currentData)
  )
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
        <CircularProgress aria-label={t("common.loading")} />
      </Box>
    )
  return (
    <GroupForm
      key={id ?? "create"}
      group={group.currentData}
      roles={roles.currentData?.roles}
      users={users.currentData?.users}
    />
  )
}
