import DnsOutlined from "@mui/icons-material/DnsOutlined"
import LockOutlined from "@mui/icons-material/LockOutlined"
import SearchOutlined from "@mui/icons-material/SearchOutlined"
import TuneOutlined from "@mui/icons-material/TuneOutlined"
import {
  FormLayout,
  FormSection,
  FormActions,
  formColumns,
  formFields,
} from "../../../shared/ui/form"
import { useEffect, useMemo, useState } from "react"
import type { SubmitEvent } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  Box,
  CircularProgress,
  FormControlLabel,
  Switch,
  Stack,
  TextField,
} from "@mui/material"
import { skipToken } from "@reduxjs/toolkit/query"
import { Controller, useForm } from "react-hook-form"
import { useNavigate, useParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { z } from "zod"
import type { TFunction } from "i18next"
import {
  useCreateLdapServerMutation,
  useGetLdapServerQuery,
  useUpdateLdapServerMutation,
} from "../../../entities/ldap-server"
import type {
  LdapServerCreate,
  LdapServerUpdate,
} from "../../../entities/ldap-server"
import { SaveErrorAlert } from "../../../shared/ui/save-error-alert"

const buildLdapServerSchema = (t: TFunction) =>
  z.object({
    name: z.string().min(1, t("ldapServerForm.nameRequired")),
    host: z.string().min(1, t("ldapServerForm.hostRequired")),
    port: z
      .number()
      .refine(
        value => Number.isInteger(value) && value >= 1 && value <= 65535,
        { message: t("ldapServerForm.portInvalid") },
      ),
    domain: z.string(),
    base_dn: z.string(),
    use_ssl: z.boolean(),
    bind_username: z.string(),
    bind_password: z.string(),
    search_filter: z.string(),
    is_active: z.boolean(),
    priority: z
      .number()
      .refine(value => Number.isInteger(value) && value >= 1, {
        message: t("ldapServerForm.priorityInvalid"),
      }),
    auto_login_enabled: z.boolean(),
  })

type LdapServerFormValues = z.infer<ReturnType<typeof buildLdapServerSchema>>

const defaultValues: LdapServerFormValues = {
  name: "",
  host: "",
  port: 389,
  domain: "",
  base_dn: "",
  use_ssl: false,
  bind_username: "",
  bind_password: "",
  search_filter: "(objectClass=person)",
  is_active: true,
  priority: 1,
  auto_login_enabled: true,
}

const toNullable = (value?: string | null) =>
  value?.trim() ? value.trim() : null

export const LdapServerFormPage = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams()
  const isEdit = id !== undefined
  const serverId = isEdit ? Number(id) : undefined

  const { data: server, isLoading } = useGetLdapServerQuery(
    serverId ?? skipToken,
  )
  const [createServer, { isLoading: isCreating }] =
    useCreateLdapServerMutation()
  const [updateServer, { isLoading: isUpdating }] =
    useUpdateLdapServerMutation()
  const [submitError, setSubmitError] = useState(false)

  const schema = useMemo(() => buildLdapServerSchema(t), [t])

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<LdapServerFormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  })

  useEffect(() => {
    if (server) {
      reset({
        name: server.name,
        host: server.host,
        port: server.port,
        domain: server.domain ?? "",
        base_dn: server.base_dn ?? "",
        use_ssl: server.use_ssl,
        bind_username: server.bind_username ?? "",
        bind_password: "",
        search_filter: server.search_filter,
        is_active: server.is_active,
        priority: server.priority,
        auto_login_enabled: server.auto_login_enabled,
      })
    }
  }, [server, reset])

  const onSubmit = async (values: LdapServerFormValues) => {
    const data: LdapServerCreate = {
      name: values.name.trim(),
      host: values.host.trim(),
      port: values.port,
      domain: toNullable(values.domain),
      base_dn: toNullable(values.base_dn),
      use_ssl: values.use_ssl,
      bind_username: toNullable(values.bind_username),
      bind_password: toNullable(values.bind_password),
      search_filter: values.search_filter.trim() || "(objectClass=person)",
      is_active: values.is_active,
      priority: values.priority,
      auto_login_enabled: values.auto_login_enabled,
    }
    try {
      if (isEdit && serverId !== undefined) {
        const update: LdapServerUpdate = { ...data }
        await updateServer({ id: serverId, data: update }).unwrap()
      } else {
        await createServer(data).unwrap()
      }
      await navigate("/ldap-servers")
    } catch {
      setSubmitError(true)
    }
  }

  const handleFormSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    void handleSubmit(onSubmit)(event)
  }

  const isSubmitting = isCreating || isUpdating

  if (isEdit && isLoading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
        <CircularProgress />
      </Box>
    )
  }

  return (
    <FormLayout onSubmit={handleFormSubmit}>
      <Box sx={formColumns}>
        <FormSection
          title={t("ldapServerForm.settingsTitle")}
          icon={<TuneOutlined />}
        >
          {" "}
          <Stack spacing={2}>
            <TextField
              size="small"
              fullWidth
              disabled={isSubmitting}
              label={t("ldapServers.name")}
              {...register("name")}
              required
              error={!!errors.name}
              helperText={errors.name?.message}
            />
            <TextField
              size="small"
              fullWidth
              disabled={isSubmitting}
              label={t("ldapServers.priority")}
              {...register("priority", { valueAsNumber: true })}
              type="number"
              error={!!errors.priority}
              helperText={errors.priority?.message}
            />
            <Controller
              name="is_active"
              control={control}
              render={({ field }) => (
                <FormControlLabel
                  labelPlacement="start"
                  sx={{ m: 0, width: "100%", justifyContent: "space-between" }}
                  label={t("common.active")}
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
              )}
            />
            <Controller
              name="auto_login_enabled"
              control={control}
              render={({ field }) => (
                <FormControlLabel
                  labelPlacement="start"
                  sx={{ m: 0, width: "100%", justifyContent: "space-between" }}
                  label={t("ldapServerForm.autoLogin")}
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
              )}
            />
          </Stack>
        </FormSection>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <FormSection
            title={t("ldapServerForm.connectionTitle")}
            icon={<DnsOutlined />}
          >
            {" "}
            <Box sx={formFields}>
              <TextField
                size="small"
                fullWidth
                disabled={isSubmitting}
                label={t("ldapServers.host")}
                {...register("host")}
                required
                error={!!errors.host}
                helperText={errors.host?.message}
                sx={{ gridColumn: "1 / -1" }}
              />
              <TextField
                size="small"
                fullWidth
                disabled={isSubmitting}
                label={t("ldapServers.port")}
                {...register("port", { valueAsNumber: true })}
                type="number"
                error={!!errors.port}
                helperText={errors.port?.message}
              />
              <TextField
                size="small"
                fullWidth
                disabled={isSubmitting}
                label={t("ldapServerForm.domain")}
                {...register("domain")}
              />
              <Box sx={{ gridColumn: "1 / -1" }}>
                <Controller
                  name="use_ssl"
                  control={control}
                  render={({ field }) => (
                    <FormControlLabel
                      labelPlacement="start"
                      sx={{
                        m: 0,
                        width: "100%",
                        justifyContent: "space-between",
                      }}
                      label={t("ldapServerForm.useSsl")}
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
                  )}
                />
              </Box>
            </Box>
          </FormSection>
          <FormSection
            title={t("ldapServerForm.credentialsTitle")}
            icon={<LockOutlined />}
          >
            {" "}
            <Box sx={formFields}>
              <TextField
                size="small"
                fullWidth
                disabled={isSubmitting}
                label={t("ldapServerForm.bindUsername")}
                {...register("bind_username")}
                autoComplete="off"
              />
              <TextField
                size="small"
                fullWidth
                disabled={isSubmitting}
                label={t("ldapServerForm.bindPassword")}
                {...register("bind_password")}
                type="password"
                autoComplete="new-password"
                helperText={
                  isEdit ? t("ldapServerForm.passwordKeepEmpty") : undefined
                }
              />
            </Box>
          </FormSection>
          <FormSection
            title={t("ldapServerForm.searchTitle")}
            icon={<SearchOutlined />}
          >
            {" "}
            <Stack spacing={2}>
              <TextField
                size="small"
                fullWidth
                disabled={isSubmitting}
                label={t("ldapServerForm.baseDn")}
                {...register("base_dn")}
              />
              <TextField
                size="small"
                fullWidth
                disabled={isSubmitting}
                label={t("ldapServerForm.searchFilter")}
                {...register("search_filter")}
              />
            </Stack>
          </FormSection>
        </Stack>
      </Box>
      <FormActions backTo="/ldap-servers" saving={isSubmitting}>
        {submitError && <SaveErrorAlert />}
      </FormActions>
    </FormLayout>
  )
}
