import { RolesPicker } from "../../../shared/ui/assignments"
import { useListRolesQuery } from "../../../entities/role"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import type { SubmitEvent } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import AutoFixHighOutlined from "@mui/icons-material/AutoFixHighOutlined"
import VisibilityOutlined from "@mui/icons-material/VisibilityOutlined"
import VisibilityOffOutlined from "@mui/icons-material/VisibilityOffOutlined"
import BusinessOutlined from "@mui/icons-material/BusinessOutlined"
import GroupsOutlined from "@mui/icons-material/GroupsOutlined"
import LockOutlined from "@mui/icons-material/LockOutlined"
import PersonOutlineOutlined from "@mui/icons-material/PersonOutlineOutlined"
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Tooltip,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material"
import { skipToken } from "@reduxjs/toolkit/query"
import { Controller, useForm, useWatch } from "react-hook-form"
import { Link, useNavigate, useParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { z } from "zod"
import type { TFunction } from "i18next"
import {
  getUserPhotoUrl,
  useCreateUserMutation,
  useGetUserQuery,
  useListUserGroupOptionsQuery,
  useListUsersQuery,
  useUpdateUserMutation,
  useUploadUserPhotoMutation,
} from "../../../entities/user"
import type { UserCreate, UserUpdate } from "../../../entities/user"
import {
  getApiErrorDetail,
  isForbiddenError,
} from "../../../shared/api/baseApi"
import { SaveErrorAlert } from "../../../shared/ui/save-error-alert"
import { generatePassword } from "./generatePassword"
import { UserPhotoField } from "./UserPhotoField"
import { UserGroupsField } from "./UserGroupsField"
import {
  FormSection as UserFormSection,
  FormActions,
} from "../../../shared/ui/form"

const fieldGrid = {
  display: "grid",
  gridTemplateColumns: {
    xs: "minmax(0, 1fr)",
    sm: "repeat(2, minmax(0, 1fr))",
  },
  gap: 2,
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const buildUserFormSchema = (t: TFunction) =>
  z.object({
    username: z.string().min(1, t("userForm.usernameRequired")),
    password: z.string(),
    email: z.string().refine(value => value === "" || EMAIL_REGEX.test(value), {
      message: t("userForm.invalidEmail"),
    }),
    full_name: z.string(),
    mobile_phone: z.string(),
    ip_phone: z.string(),
    messenger: z.string(),
    company: z.string(),
    department: z.string(),
    position: z.string(),
    is_active: z.boolean(),
  })

type UserFormValues = z.infer<ReturnType<typeof buildUserFormSchema>>

const defaultValues: UserFormValues = {
  username: "",
  password: "",
  email: "",
  full_name: "",
  mobile_phone: "",
  ip_phone: "",
  messenger: "",
  company: "",
  department: "",
  position: "",
  is_active: true,
}

const toNullable = (value?: string | null) =>
  value?.trim() ? value.trim() : null

const UserForm = ({ id }: { id?: string }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState(0)
  const [showPassword, setShowPassword] = useState(false)
  const tabsId = useId()
  const isEdit = id !== undefined
  const userId = isEdit ? Number(id) : undefined

  const userQuery = useGetUserQuery(userId ?? skipToken)
  const rolesQuery = useListRolesQuery(
    { page: 1, limit: 100 },
    { skip: isEdit },
  )
  const [roleSelection, setRoleSelection] = useState<Set<number>>()
  const groupsQuery = useListUserGroupOptionsQuery(undefined)
  const accessQuery = useListUsersQuery(
    isEdit ? skipToken : { include_deleted: false, limit: 1 },
    { refetchOnMountOrArgChange: true },
  )
  const user = userQuery.currentData
  const access = isEdit ? userQuery : accessQuery
  const [createUser] = useCreateUserMutation()
  const [updateUser] = useUpdateUserMutation()
  const [uploadPhoto] = useUploadUserPhotoMutation()
  const [photo, setPhoto] = useState<Blob>()
  const [submitError, setSubmitError] = useState<"save" | "photo">()
  const [submitErrorDetail, setSubmitErrorDetail] = useState<string>()
  const [selection, setSelection] = useState<Set<number>>()
  const defaultGroups = isEdit
    ? []
    : (groupsQuery.currentData ?? []).filter(
        group => group.is_builtin && group.name === "users",
      )
  const defaultGroupIds = new Set(defaultGroups.map(group => group.id))
  const assignedIds = new Set(
    (isEdit ? user?.groups : defaultGroups)?.map(group => group.id),
  )
  const groupIds = new Set([...(selection ?? assignedIds), ...defaultGroupIds])
  const defaultRoles = isEdit
    ? []
    : (rolesQuery.currentData?.items ?? []).filter(role => role.name === "user")
  const assignedRoles = user?.roles ?? defaultRoles
  const roleIds = new Set([
    ...(roleSelection ?? assignedRoles.map(role => role.id)),
    ...defaultRoles.map(role => role.id),
  ])
  const rolesChanged =
    roleSelection !== undefined &&
    (roleIds.size !== assignedRoles.length ||
      assignedRoles.some(role => !roleIds.has(role.id)))
  const savedUser = useRef<{
    id: number
    data: Omit<UserCreate, "group_ids" | "role_ids" | "auth_method">
    roleIds: Set<number>
    groupIds: Set<number>
  }>(undefined)

  const schema = useMemo(() => buildUserFormSchema(t), [t])

  const {
    control,
    register,
    handleSubmit,
    reset,
    setFocus,
    setValue,
    formState: { errors, dirtyFields, isSubmitting },
  } = useForm<UserFormValues>({
    resolver: zodResolver(schema),
    defaultValues,
    shouldFocusError: false,
  })

  const authMethod = user?.auth_method ?? "local"
  const username = useWatch({ control, name: "username" })
  const password = useWatch({ control, name: "password" })
  const fullName = useWatch({ control, name: "full_name" })
  const displayName = fullName.trim() || username.trim()
  const hasChanges =
    Object.keys(dirtyFields).length > 0 ||
    photo !== undefined ||
    rolesChanged ||
    (selection !== undefined &&
      (selection.size !== assignedIds.size ||
        Array.from(selection).some(groupId => !assignedIds.has(groupId))))
  const canEditPhoto = authMethod === "local"

  useEffect(() => {
    if (user) {
      reset({
        username: user.username,
        password: "",
        email: user.email ?? "",
        full_name: user.full_name ?? "",
        mobile_phone: user.mobile_phone ?? "",
        ip_phone: user.ip_phone ?? "",
        messenger: user.messenger ?? "",
        company: user.company ?? "",
        department: user.department ?? "",
        position: user.position ?? "",
        is_active: user.is_active,
      })
    }
  }, [user, reset])

  const onSubmit = async (values: UserFormValues) => {
    const data: Omit<UserCreate, "group_ids" | "role_ids" | "auth_method"> = {
      username: values.username.trim(),
      password: toNullable(values.password),
      email: toNullable(values.email),
      full_name: toNullable(values.full_name),
      mobile_phone: toNullable(values.mobile_phone),
      ip_phone: toNullable(values.ip_phone),
      messenger: toNullable(values.messenger),
      company: toNullable(values.company),
      department: toNullable(values.department),
      position: toNullable(values.position),
      is_active: values.is_active,
    }

    const previousSave = savedUser.current
    let savedId = previousSave?.id ?? userId
    let savedGroupIds = groupIds
    try {
      if (savedId === undefined) {
        const created = await createUser({
          ...data,
          auth_method: "local",
          ...(roleSelection ? { role_ids: Array.from(roleIds) } : {}),
          ...(selection ? { group_ids: Array.from(groupIds) } : {}),
        }).unwrap()
        savedId = created.id
        savedGroupIds = new Set(
          created.groups?.map(group => group.id) ?? groupIds,
        )
      } else {
        const fields = Object.keys(data) as (keyof typeof data)[]
        const changedFields = fields.filter(key => {
          if (key === "password") {
            return (
              authMethod === "local" &&
              data.password !== null &&
              data.password !== previousSave?.data.password
            )
          }
          return previousSave
            ? previousSave.data[key] !== data[key]
            : dirtyFields[key]
        })
        const patch: UserUpdate = Object.fromEntries(
          changedFields.map(key => [key, data[key]]),
        )
        const original = previousSave?.groupIds ?? assignedIds
        if (
          selection &&
          (groupIds.size !== original.size ||
            Array.from(groupIds).some(groupId => !original.has(groupId)))
        ) {
          patch.group_ids = Array.from(groupIds)
        }
        const originalRoles =
          previousSave?.roleIds ?? new Set(assignedRoles.map(role => role.id))
        if (
          roleSelection &&
          (roleIds.size !== originalRoles.size ||
            Array.from(roleIds).some(id => !originalRoles.has(id)))
        ) {
          patch.role_ids = Array.from(roleIds)
        }
        if (Object.keys(patch).length) {
          await updateUser({ id: savedId, data: patch }).unwrap()
        }
      }
      savedUser.current = {
        id: savedId,
        data,
        groupIds: savedGroupIds,
        roleIds: new Set(roleIds),
      }
    } catch (error) {
      setSubmitErrorDetail(
        getApiErrorDetail(
          typeof error === "object" && error !== null && "data" in error
            ? error.data
            : undefined,
        ),
      )
      setSubmitError("save")
      return
    }

    if (photo && canEditPhoto) {
      try {
        await uploadPhoto({ id: savedId, photo }).unwrap()
      } catch {
        setSubmitError("photo")
        return
      }
    }

    await navigate("/users")
  }

  const handleFormSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isSubmitting)
      void handleSubmit(onSubmit, formErrors => {
        setActiveTab(0)
        const field = Object.keys(formErrors)[0] as
          keyof UserFormValues | undefined
        if (field)
          requestAnimationFrame(() => {
            setFocus(field)
          })
      })(event)
  }

  const isLdap = isEdit && user?.auth_method !== "local"

  if (access.isFetching && !access.currentData) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (access.isError || !access.currentData) {
    const forbidden = isForbiddenError(access.error)

    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">
          {t(forbidden ? "userForm.forbidden" : "userForm.loadError")}
        </Alert>
        <Button component={Link} to="/main" sx={{ mt: 2 }}>
          {t("common.back")}
        </Button>
      </Box>
    )
  }

  const groupsSection = (
    <UserFormSection
      title={t("userForm.accessTitle")}
      icon={<GroupsOutlined />}
      action={
        isEdit ? (
          <Chip
            size="small"
            label={t("userForm.selectedGroups", {
              count: groupIds.size,
            })}
            sx={{ fontSize: "0.75rem" }}
          />
        ) : undefined
      }
    >
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {t(isEdit ? "userForm.groupsHint" : "userForm.createGroupsHint")}
      </Typography>
      <UserGroupsField
        assigned={user?.groups ?? defaultGroups}
        options={groupsQuery.currentData}
        error={groupsQuery.error}
        onRetry={() => {
          void groupsQuery.refetch()
        }}
        selected={groupIds}
        onChange={setSelection}
        disabled={isSubmitting}
        layout="list"
        lockedIds={isEdit ? undefined : defaultGroupIds}
      />
    </UserFormSection>
  )

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: 1180,
        mx: "auto",
        p: { xs: 1.5, sm: 3, lg: 4 },
      }}
    >
      <Box
        component="form"
        autoComplete="off"
        noValidate
        onSubmit={handleFormSubmit}
        sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}
      >
        <Card variant="outlined" sx={{ borderRadius: 3 }}>
          <Tabs
            value={activeTab}
            onChange={(_, value: number) => {
              setActiveTab(value)
            }}
            aria-label={t("userForm.sections")}
          >
            <Tab
              id={`${tabsId}-data-tab`}
              aria-controls={`${tabsId}-data-panel`}
              label={t("userForm.dataTab")}
              icon={<PersonOutlineOutlined />}
              iconPosition="start"
              sx={{ textTransform: "none", minHeight: 56 }}
            />
            <Tab
              id={`${tabsId}-groups-tab`}
              aria-controls={`${tabsId}-groups-panel`}
              label={t("userForm.groups")}
              icon={<GroupsOutlined />}
              iconPosition="start"
              sx={{ textTransform: "none", minHeight: 56 }}
            />
            <Tab
              id={`${tabsId}-roles-tab`}
              aria-controls={`${tabsId}-roles-panel`}
              label={t("roles.title")}
              sx={{ textTransform: "none", minHeight: 56 }}
            />
          </Tabs>
        </Card>
        <Box
          role="tabpanel"
          id={`${tabsId}-data-panel`}
          aria-labelledby={`${tabsId}-data-tab`}
          hidden={activeTab !== 0}
          sx={{
            display: activeTab !== 0 ? "none" : "grid",
            gridTemplateColumns: {
              xs: "minmax(0, 1fr)",
              lg: "280px minmax(0, 1fr)",
            },
            alignItems: "start",
            gap: 2.5,
          }}
        >
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "minmax(0, 1fr)",
                sm: "repeat(2, minmax(0, 1fr))",
                lg: "minmax(0, 1fr)",
              },
              alignItems: "start",
              gap: 2.5,
            }}
          >
            <Card variant="outlined" sx={{ borderRadius: 3, minWidth: 0 }}>
              <CardContent sx={{ p: 2.5 }}>
                <UserPhotoField
                  authMethod={authMethod}
                  displayName={displayName}
                  photo={photo}
                  savedPhotoUrl={user && getUserPhotoUrl(user)}
                  canEdit={canEditPhoto}
                  disabled={isSubmitting}
                  onChange={setPhoto}
                />
              </CardContent>
              <Divider />
              <Box sx={{ p: 2.5 }}>
                <Controller
                  name="is_active"
                  control={control}
                  render={({ field }) => (
                    <Stack spacing={0.25}>
                      <FormControlLabel
                        labelPlacement="start"
                        sx={{ m: 0, justifyContent: "space-between" }}
                        label={
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {t("common.active")}
                          </Typography>
                        }
                        control={
                          <Switch
                            disabled={isSubmitting}
                            checked={field.value}
                            onChange={event => {
                              field.onChange(event.target.checked)
                            }}
                          />
                        }
                      />
                      <Typography variant="caption" color="text.secondary">
                        {t(
                          field.value
                            ? "userForm.signInAllowed"
                            : "userForm.signInBlocked",
                        )}
                      </Typography>
                    </Stack>
                  )}
                />
              </Box>
            </Card>
            <UserFormSection
              title={t("userForm.accountTitle")}
              icon={<LockOutlined />}
            >
              <Stack spacing={2}>
                <TextField
                  size="small"
                  fullWidth
                  label={t("common.username")}
                  {...register("username")}
                  error={!!errors.username}
                  helperText={errors.username?.message}
                  required
                  disabled={isSubmitting}
                  autoComplete="off"
                />
                {isLdap ? (
                  <TextField
                    size="small"
                    fullWidth
                    label={t("common.password")}
                    value={t("userForm.passwordFromAd")}
                    disabled
                    sx={{ "& .MuiInputBase-input": { fontSize: "0.8125rem" } }}
                  />
                ) : (
                  <TextField
                    size="small"
                    fullWidth
                    label={t("common.password")}
                    value={password}
                    type={showPassword ? "text" : "password"}
                    slotProps={{
                      input: {
                        endAdornment: (
                          <InputAdornment position="end">
                            <Tooltip title={t("userForm.generatePassword")}>
                              <span>
                                <IconButton
                                  type="button"
                                  size="small"
                                  aria-label={t("userForm.generatePassword")}
                                  disabled={isSubmitting}
                                  onClick={() => {
                                    setValue("password", generatePassword(), {
                                      shouldDirty: true,
                                      shouldValidate: true,
                                    })
                                    setShowPassword(true)
                                  }}
                                >
                                  <AutoFixHighOutlined fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                            <Tooltip
                              title={t(
                                showPassword
                                  ? "userForm.hidePassword"
                                  : "userForm.showPassword",
                              )}
                            >
                              <span>
                                <IconButton
                                  type="button"
                                  size="small"
                                  aria-label={t(
                                    showPassword
                                      ? "userForm.hidePassword"
                                      : "userForm.showPassword",
                                  )}
                                  disabled={isSubmitting}
                                  onClick={() => {
                                    setShowPassword(value => !value)
                                  }}
                                >
                                  {showPassword ? (
                                    <VisibilityOffOutlined fontSize="small" />
                                  ) : (
                                    <VisibilityOutlined fontSize="small" />
                                  )}
                                </IconButton>
                              </span>
                            </Tooltip>
                          </InputAdornment>
                        ),
                      },
                    }}
                    autoComplete="new-password"
                    {...register("password")}
                    helperText={
                      isEdit && !password
                        ? t("userForm.passwordKeepEmpty")
                        : " "
                    }
                    disabled={isSubmitting}
                  />
                )}
              </Stack>
            </UserFormSection>
          </Box>
          <Stack spacing={2.5} sx={{ minWidth: 0 }}>
            <UserFormSection
              title={t("userForm.personalTitle")}
              icon={<PersonOutlineOutlined />}
            >
              <Box sx={fieldGrid}>
                <TextField
                  size="small"
                  fullWidth
                  label={t("common.fullName")}
                  {...register("full_name")}
                  disabled={isSubmitting}
                />
                <TextField
                  size="small"
                  fullWidth
                  label={t("common.email")}
                  type="email"
                  {...register("email")}
                  error={!!errors.email}
                  helperText={errors.email?.message}
                  disabled={isSubmitting}
                />
                <TextField
                  size="small"
                  fullWidth
                  label={t("userForm.mobilePhone")}
                  type="tel"
                  {...register("mobile_phone")}
                  disabled={isSubmitting}
                />
                <TextField
                  size="small"
                  fullWidth
                  label={t("userForm.ipPhone")}
                  type="tel"
                  {...register("ip_phone")}
                  disabled={isSubmitting}
                />
                <TextField
                  size="small"
                  fullWidth
                  label={t("userForm.messenger")}
                  {...register("messenger")}
                  disabled={isSubmitting}
                  sx={{ gridColumn: "1 / -1" }}
                />
              </Box>
            </UserFormSection>
            <UserFormSection
              title={t("userForm.workTitle")}
              icon={<BusinessOutlined />}
            >
              <Box sx={fieldGrid}>
                <TextField
                  size="small"
                  fullWidth
                  label={t("common.company")}
                  {...register("company")}
                  disabled={isSubmitting}
                  sx={{ gridColumn: "1 / -1" }}
                />
                <TextField
                  size="small"
                  fullWidth
                  label={t("common.department")}
                  {...register("department")}
                  disabled={isSubmitting}
                />
                <TextField
                  size="small"
                  fullWidth
                  label={t("common.position")}
                  {...register("position")}
                  disabled={isSubmitting}
                />
              </Box>
            </UserFormSection>
          </Stack>
        </Box>
        <Box
          role="tabpanel"
          id={`${tabsId}-groups-panel`}
          aria-labelledby={`${tabsId}-groups-tab`}
          hidden={activeTab !== 1}
        >
          {groupsSection}
        </Box>
        <Box
          role="tabpanel"
          id={`${tabsId}-roles-panel`}
          aria-labelledby={`${tabsId}-roles-tab`}
          hidden={activeTab !== 2}
        >
          {activeTab === 2 && (
            <RolesPicker
              assigned={assignedRoles}
              selected={roleIds}
              onChange={setRoleSelection}
              disabled={isSubmitting}
              lockedIds={
                isEdit ? undefined : new Set(defaultRoles.map(role => role.id))
              }
            />
          )}
        </Box>
        <FormActions
          backTo="/users"
          saving={isSubmitting}
          hint={t(hasChanges ? "userForm.unsavedChanges" : "common.saveHint")}
        >
          {submitError && (
            <Box sx={{ mt: 1.5 }}>
              <SaveErrorAlert>
                {submitError === "photo" ? (
                  t("userPhoto.uploadError")
                ) : (
                  <>
                    <Box component="span">{t("common.saveError")}</Box>
                    {submitErrorDetail && <>: {submitErrorDetail}</>}
                  </>
                )}
              </SaveErrorAlert>
            </Box>
          )}
        </FormActions>
      </Box>
    </Box>
  )
}

export const UserFormPage = () => {
  const { id } = useParams()
  return <UserForm key={id ?? "create"} id={id} />
}
