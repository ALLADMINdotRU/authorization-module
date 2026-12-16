import { useEffect, useMemo, useRef, useState } from "react"
import type { SubmitEvent } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControlLabel,
  Switch,
  TextField,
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
import { isForbiddenError } from "../../../shared/api/baseApi"
import { SaveErrorAlert } from "../../../shared/ui/save-error-alert"
import { UserPhotoField } from "./UserPhotoField"
import { UserGroupsField } from "./UserGroupsField"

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
    auth_method: z.string(),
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
  auth_method: "",
  is_active: true,
}

const toNullable = (value?: string | null) =>
  value?.trim() ? value.trim() : null

const UserForm = ({ id }: { id?: string }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isEdit = id !== undefined
  const userId = isEdit ? Number(id) : undefined

  const userQuery = useGetUserQuery(userId ?? skipToken)
  const groupsQuery = useListUserGroupOptionsQuery(undefined, { skip: !isEdit })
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
  const [selection, setSelection] = useState<Set<number>>()
  const assignedIds = new Set(user?.groups?.map(group => group.id))
  const groupIds = selection ?? assignedIds
  const savedUser = useRef<{
    id: number
    data: UserCreate
    groupIds: Set<number>
  }>(undefined)

  const schema = useMemo(() => buildUserFormSchema(t), [t])

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors, dirtyFields, isSubmitting },
  } = useForm<UserFormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  })

  const authMethod = useWatch({ control, name: "auth_method" })
  const canEditPhoto =
    (authMethod.trim() || (user?.auth_method ?? "local")) === "local"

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
        auth_method: user.auth_method,
        is_active: user.is_active,
      })
    }
  }, [user, reset])

  const onSubmit = async (values: UserFormValues) => {
    const data: UserCreate = {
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
      auth_method: values.auth_method.trim() || undefined,
      is_active: values.is_active,
    }

    const previousSave = savedUser.current
    let savedId = previousSave?.id ?? userId
    try {
      if (savedId === undefined) {
        savedId = (await createUser(data).unwrap()).id
      } else {
        const fields = Object.keys(data) as (keyof UserCreate)[]
        const changedFields = fields.filter(key =>
          previousSave
            ? previousSave.data[key] !== data[key]
            : dirtyFields[key],
        )
        const patch: UserUpdate = Object.fromEntries(
          changedFields.map(key => [key, data[key]]),
        )
        const original = previousSave?.groupIds ?? assignedIds
        if (
          selection &&
          (selection.size !== original.size ||
            Array.from(selection).some(groupId => !original.has(groupId)))
        ) {
          patch.group_ids = Array.from(selection)
        }
        if (Object.keys(patch).length) {
          await updateUser({ id: savedId, data: patch }).unwrap()
        }
      }
      savedUser.current = { id: savedId, data, groupIds }
    } catch {
      setSubmitError("save")
      return
    }

    if (
      photo &&
      (data.auth_method ?? user?.auth_method ?? "local") === "local"
    ) {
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
    if (!isSubmitting) void handleSubmit(onSubmit)(event)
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

  return (
    <Box sx={{ p: 2, pt: { xs: 1, sm: 3 } }}>
      <Box
        component="form"
        onSubmit={handleFormSubmit}
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
          gap: 2,
          maxWidth: 900,
          mx: "auto",
        }}
      >
        {!isEdit && (
          <Alert severity="info" sx={{ gridColumn: "1 / -1" }}>
            {t("userForm.defaultGroupHint")}
          </Alert>
        )}
        <UserPhotoField
          photo={photo}
          savedPhotoUrl={user && getUserPhotoUrl(user)}
          canEdit={canEditPhoto}
          disabled={isSubmitting}
          onChange={setPhoto}
        />
        <TextField
          label={t("common.username")}
          {...register("username")}
          error={!!errors.username}
          helperText={errors.username?.message}
          required
        />
        {isLdap ? (
          <TextField
            label={t("common.password")}
            value={t("userForm.passwordFromAd")}
            disabled
            sx={{
              "& .MuiInputBase-input": {
                fontSize: "0.75rem",
                height: "1.4375rem",
              },
            }}
          />
        ) : (
          <TextField
            label={t("common.password")}
            type="password"
            {...register("password")}
            helperText={isEdit ? t("userForm.passwordKeepEmpty") : undefined}
          />
        )}
        <TextField label={t("common.fullName")} {...register("full_name")} />
        <TextField
          label={t("common.email")}
          type="email"
          {...register("email")}
          error={!!errors.email}
          helperText={errors.email?.message}
        />
        <TextField
          label={t("userForm.mobilePhone")}
          {...register("mobile_phone")}
        />
        <TextField label={t("userForm.ipPhone")} {...register("ip_phone")} />
        <TextField label={t("userForm.messenger")} {...register("messenger")} />
        <TextField label={t("common.company")} {...register("company")} />
        <TextField label={t("common.department")} {...register("department")} />
        <TextField label={t("common.position")} {...register("position")} />
        <TextField
          label={t("userForm.authMethod")}
          {...register("auth_method")}
        />
        <Controller
          name="is_active"
          control={control}
          render={({ field }) => (
            <FormControlLabel
              control={
                <Switch
                  checked={field.value}
                  onChange={event => {
                    field.onChange(event.target.checked)
                  }}
                />
              }
              label={t("common.active")}
            />
          )}
        />

        {user?.groups && (
          <UserGroupsField
            assigned={user.groups}
            options={groupsQuery.currentData}
            error={groupsQuery.error}
            onRetry={() => void groupsQuery.refetch()}
            selected={groupIds}
            onChange={setSelection}
            disabled={isSubmitting}
          />
        )}
        <Box sx={{ display: "flex", gap: 2, gridColumn: "1 / -1" }}>
          <Button type="submit" variant="contained" disabled={isSubmitting}>
            {t("common.save")}
          </Button>
          <Button
            component={Link}
            to="/users"
            variant="outlined"
            disabled={isSubmitting}
          >
            {t("common.back")}
          </Button>
        </Box>
        {submitError && (
          <SaveErrorAlert>
            {submitError === "photo" ? t("userPhoto.uploadError") : undefined}
          </SaveErrorAlert>
        )}
      </Box>
    </Box>
  )
}

export const UserFormPage = () => {
  const { id } = useParams()
  return <UserForm key={id ?? "create"} id={id} />
}
