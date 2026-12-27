import PeopleOutlineRounded from "@mui/icons-material/PeopleOutlineRounded"
import type { UserProfile } from "../../../entities/user"
import { UsersPicker } from "../../../shared/ui/assignments"
import {
  useGetRoleUsersQuery,
  useSetRoleUsersMutation,
} from "../../../entities/role"
import BadgeOutlined from "@mui/icons-material/BadgeOutlined"
import SecurityOutlined from "@mui/icons-material/SecurityOutlined"
import {
  FormLayout,
  FormTabs,
  FormSection,
  FormActions,
  formColumns,
} from "../../../shared/ui/form"
import { useId, useMemo, useRef, useState } from "react"
import type { SubmitEvent } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  Alert,
  Box,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from "@mui/material"
import { skipToken } from "@reduxjs/toolkit/query"
import { Controller, useForm } from "react-hook-form"
import { useNavigate, useParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { z } from "zod"
import type { TFunction } from "i18next"
import { useListPermissionsQuery } from "../../../entities/permission"
import {
  useCreateRoleMutation,
  useGetRoleQuery,
  useUpdateRoleMutation,
} from "../../../entities/role"
import type { Role, RoleCreate } from "../../../entities/role"
import { getApiErrorDetail } from "../../../shared/api/baseApi"
import { ListProgress } from "../../../shared/ui/list-sort"
import { SaveErrorAlert } from "../../../shared/ui/save-error-alert"
import { RolePermissionsEditor } from "./RolePermissionsEditor"

const buildRoleSchema = (t: TFunction) =>
  z.object({
    name: z.string().min(1, t("roleForm.nameRequired")),
    description: z.string(),
    permissions: z.array(z.string()),
  })

type RoleFormValues = z.infer<ReturnType<typeof buildRoleSchema>>

const toNullable = (value?: string | null) =>
  value?.trim() ? value.trim() : null

const RoleForm = ({ role }: { role?: Role }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isAdminRole = role?.name === "admin"
  const { data: permissions, error: permissionsError } =
    useListPermissionsQuery(undefined, { skip: isAdminRole })
  const [createRole, { isLoading: isCreating }] = useCreateRoleMutation()
  const [updateRole, { isLoading: isUpdating }] = useUpdateRoleMutation()
  const [submitError, setSubmitError] = useState(false)

  const tabsId = useId()
  const [activeTab, setActiveTab] = useState(0)
  const [selection, setSelection] = useState<UserProfile[]>()
  const selectedUsers = selection && new Set(selection.map(user => user.id))
  const [savedRole, setSavedRole] = useState(role)
  const usersQuery = useGetRoleUsersQuery(role?.id ?? skipToken, {
    skip: activeTab !== 1,
  })
  const [setRoleUsers] = useSetRoleUsersMutation()
  const savedUsers = useRef<Set<number> | undefined>(undefined)
  const [savingUsers, setSavingUsers] = useState(false)
  const [errorDetail, setErrorDetail] = useState<string>()
  const builtin = isAdminRole || role?.name === "user"
  const schema = useMemo(() => buildRoleSchema(t), [t])

  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RoleFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: role?.name ?? "",
      description: role?.description ?? "",
      permissions: role?.permissions ?? [],
    },
  })

  const isSubmitting = isCreating || isUpdating || savingUsers
  const canSubmit = !isSubmitting && (isAdminRole || permissions !== undefined)

  const onSubmit = async (values: RoleFormValues) => {
    if (!canSubmit) return

    const data: RoleCreate = {
      name: values.name.trim(),
      description: toNullable(values.description),
      permissions: [...new Set(values.permissions)].sort(),
    }
    try {
      setSavingUsers(true)
      const payload = builtin
        ? { description: data.description, permissions: data.permissions }
        : data
      const result = savedRole
        ? await updateRole({ id: savedRole.id, data: payload }).unwrap()
        : await createRole(data).unwrap()
      setSavedRole(result)
      if (
        selectedUsers &&
        (savedUsers.current?.size !== selectedUsers.size ||
          Array.from(selectedUsers).some(id => !savedUsers.current?.has(id)))
      ) {
        await setRoleUsers({
          id: result.id,
          user_ids: Array.from(selectedUsers),
        }).unwrap()
        savedUsers.current = new Set(selectedUsers)
      }
      await navigate("/roles")
    } catch (error) {
      setErrorDetail(
        getApiErrorDetail(
          typeof error === "object" && error !== null && "data" in error
            ? error.data
            : undefined,
        ),
      )
      setSubmitError(true)
    } finally {
      setSavingUsers(false)
    }
  }

  const handleFormSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    void handleSubmit(onSubmit, () => {
      setActiveTab(0)
    })(event)
  }

  return (
    <FormLayout noValidate onSubmit={handleFormSubmit}>
      <FormTabs
        id={tabsId}
        label={t("roleForm.sections")}
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          {
            key: "data",
            label: t("userForm.dataTab"),
            icon: <BadgeOutlined />,
          },
          {
            key: "users",
            label: t("users.title"),
            icon: <PeopleOutlineRounded />,
          },
        ]}
      />
      <Box
        role="tabpanel"
        id={`${tabsId}-data-panel`}
        aria-labelledby={`${tabsId}-data-tab`}
        hidden={activeTab !== 0}
        sx={{ ...formColumns, display: activeTab === 0 ? "grid" : "none" }}
      >
        <FormSection title={t("common.details")} icon={<BadgeOutlined />}>
          <Stack spacing={2}>
            <TextField
              size="small"
              fullWidth
              label={t("roles.name")}
              {...register("name")}
              error={!!errors.name}
              helperText={errors.name?.message}
              required
              disabled={isSubmitting || builtin}
            />
            <TextField
              size="small"
              fullWidth
              label={t("roles.description")}
              {...register("description")}
              multiline
              minRows={3}
              disabled={isSubmitting}
            />
          </Stack>
        </FormSection>
        <FormSection
          title={t("permissions.roleTitle")}
          icon={<SecurityOutlined />}
        >
          {isAdminRole ? (
            <Alert severity="info" sx={{ borderRadius: 2 }}>
              {t("permissions.adminHasAll")}
            </Alert>
          ) : permissions ? (
            <Controller
              control={control}
              name="permissions"
              render={({ field }) => (
                <RolePermissionsEditor
                  names={[
                    ...permissions.map(permission => permission.name),
                    ...(role?.permissions ?? []),
                  ]}
                  value={field.value}
                  onChange={field.onChange}
                  disabled={isSubmitting}
                />
              )}
            />
          ) : permissionsError ? (
            <Alert severity="error">
              {getApiErrorDetail(
                "data" in permissionsError ? permissionsError.data : undefined,
              ) ?? t("permissions.loadError")}
            </Alert>
          ) : (
            <ListProgress isFetching />
          )}
        </FormSection>
      </Box>
      <Box
        role="tabpanel"
        id={`${tabsId}-users-panel`}
        aria-labelledby={`${tabsId}-users-tab`}
        hidden={activeTab !== 1}
      >
        {activeTab === 1 &&
          (role && !usersQuery.currentData ? (
            usersQuery.error ? (
              <Alert severity="error">
                {getApiErrorDetail(
                  "data" in usersQuery.error
                    ? usersQuery.error.data
                    : undefined,
                ) ?? t("users.loadError")}
              </Alert>
            ) : (
              <CircularProgress />
            )
          ) : (
            <UsersPicker
              title={t("users.title")}
              selected={selection ?? usersQuery.currentData?.users ?? []}
              onChange={setSelection}
              disabled={isSubmitting}
            />
          ))}
      </Box>
      <FormActions backTo="/roles" saving={isSubmitting} disabled={!canSubmit}>
        {submitError && (
          <SaveErrorAlert>
            <Box component="span">{t("common.saveError")}</Box>
            {errorDetail && <>: {errorDetail}</>}
          </SaveErrorAlert>
        )}
      </FormActions>
    </FormLayout>
  )
}

export const RoleFormPage = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const { currentData: role, error } = useGetRoleQuery(
    id === undefined ? skipToken : Number(id),
  )

  if (error) {
    return (
      <Typography role="alert" color="error" sx={{ p: 2 }}>
        {getApiErrorDetail("data" in error ? error.data : undefined) ??
          t("roles.loadError")}
      </Typography>
    )
  }

  if (id !== undefined && !role) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
        <CircularProgress />
      </Box>
    )
  }

  return <RoleForm key={role?.id ?? "create"} role={role} />
}
