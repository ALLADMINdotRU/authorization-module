import { useMemo, useState } from "react"
import type { SubmitEvent } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  TextField,
  Typography,
} from "@mui/material"
import { skipToken } from "@reduxjs/toolkit/query"
import { Controller, useForm } from "react-hook-form"
import { Link, useNavigate, useParams } from "react-router-dom"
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

  const isSubmitting = isCreating || isUpdating
  const canSubmit = !isSubmitting && (isAdminRole || permissions !== undefined)

  const onSubmit = async (values: RoleFormValues) => {
    if (!canSubmit) return

    setSubmitError(false)
    const data: RoleCreate = {
      name: values.name.trim(),
      description: toNullable(values.description),
      permissions: [...new Set(values.permissions)].sort(),
    }
    try {
      if (role) {
        await updateRole({ id: role.id, data }).unwrap()
      } else {
        await createRole(data).unwrap()
      }
      await navigate("/roles")
    } catch {
      setSubmitError(true)
    }
  }

  const handleFormSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    void handleSubmit(onSubmit)(event)
  }

  return (
    <Box sx={{ p: 2 }}>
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
        <TextField
          label={t("roles.name")}
          {...register("name")}
          error={!!errors.name}
          helperText={errors.name?.message}
          required
        />
        <TextField
          label={t("roles.description")}
          {...register("description")}
          multiline
          minRows={2}
          sx={{ gridColumn: "1 / -1" }}
        />

        <Box component="section" sx={{ gridColumn: "1 / -1", mt: 2 }}>
          {isAdminRole ? (
            <Typography>{t("permissions.adminHasAll")}</Typography>
          ) : (
            <>
              <Typography component="h2" variant="h6" sx={{ mb: 2 }}>
                {t("permissions.roleTitle")}
              </Typography>
              {permissions ? (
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
                    "data" in permissionsError
                      ? permissionsError.data
                      : undefined,
                  ) ?? t("permissions.loadError")}
                </Alert>
              ) : (
                <ListProgress isFetching />
              )}
            </>
          )}
        </Box>

        {submitError && (
          <Typography color="error" sx={{ gridColumn: "1 / -1" }}>
            {t("roleForm.saveError")}
          </Typography>
        )}

        <Box sx={{ display: "flex", gap: 2, gridColumn: "1 / -1" }}>
          <Button type="submit" variant="contained" disabled={!canSubmit}>
            {t("common.save")}
          </Button>
          <Button component={Link} to="/roles" variant="outlined">
            {t("common.back")}
          </Button>
        </Box>
      </Box>
    </Box>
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
