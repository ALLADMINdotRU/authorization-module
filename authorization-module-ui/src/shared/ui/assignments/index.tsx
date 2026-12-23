import type { ReactNode } from "react"
import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined"
import PeopleOutlined from "@mui/icons-material/PeopleOutlined"
import { FormSection } from "../form"
import { useState } from "react"
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  FormGroup,
  Pagination,
  Typography,
} from "@mui/material"
import { useTranslation } from "react-i18next"
import type { Role } from "../../../entities/role"
import { useListRolesQuery } from "../../../entities/role"
import type { UserProfile } from "../../../entities/user"
import { useListUsersQuery } from "../../../entities/user"
import { getApiErrorDetail } from "../../api/baseApi"
import { ListProgress } from "../list-sort"

type Option = { id: number; label: string; description?: string | null }
type SelectionProps = {
  selected: Set<number>
  onChange: (selection: Set<number>) => void
  disabled: boolean
  lockedIds?: Set<number>
}

const AssignmentPicker = ({
  title,
  icon,
  assigned,
  options,
  selected,
  onChange,
  disabled,
  lockedIds,
  page,
  pages,
  onPageChange,
  loading,
  error,
  onRetry,
}: SelectionProps & {
  title: string
  icon: ReactNode
  assigned: Option[]
  options: Option[]
  page: number
  pages: number
  onPageChange: (page: number) => void
  loading: boolean
  error?: object
  onRetry: () => void
}) => {
  const { t } = useTranslation()
  const choices = new Map(
    [...assigned, ...options].map(option => [option.id, option]),
  )
  return (
    <FormSection
      title={title}
      icon={icon}
      action={
        <Chip
          size="small"
          label={t("userForm.selectedGroups", { count: selected.size })}
        />
      }
    >
      <Box
        component="fieldset"
        aria-label={title}
        disabled={disabled}
        sx={{ m: 0, p: 0, minWidth: 0, border: 0 }}
      >
        <ListProgress isFetching={loading} />
        {error && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" onClick={onRetry}>
                {t("userForm.retry")}
              </Button>
            }
          >
            {getApiErrorDetail("data" in error ? error.data : undefined) ??
              t("groups.optionsLoadError")}
          </Alert>
        )}
        <Box sx={{ maxHeight: 300, overflowY: "auto" }}>
          <FormGroup sx={{ gap: 1 }}>
            {Array.from(choices.values(), option => (
              <FormControlLabel
                key={option.id}
                label={option.label}
                title={option.description ?? undefined}
                sx={{
                  m: 0,
                  border: 1,
                  borderColor: selected.has(option.id)
                    ? "primary.main"
                    : "divider",
                  borderRadius: 2,
                  pr: 1,
                  bgcolor: selected.has(option.id)
                    ? "action.selected"
                    : "transparent",
                  overflowWrap: "anywhere",
                  "&:hover": { bgcolor: "action.hover" },
                }}
                control={
                  <Checkbox
                    size="small"
                    disabled={disabled || lockedIds?.has(option.id)}
                    checked={selected.has(option.id)}
                    onChange={(_, checked) => {
                      const next = new Set(selected)
                      if (checked) next.add(option.id)
                      else next.delete(option.id)
                      onChange(next)
                    }}
                  />
                }
              />
            ))}
          </FormGroup>
          {!loading && !error && choices.size === 0 && (
            <Typography color="text.secondary">
              {t("groups.noOptions")}
            </Typography>
          )}
        </Box>
        {pages > 1 && (
          <Pagination
            sx={{ mt: 1 }}
            count={pages}
            page={page}
            onChange={(_, value) => {
              onPageChange(value)
            }}
            disabled={disabled || loading}
          />
        )}
      </Box>
    </FormSection>
  )
}

export const RolesPicker = ({
  assigned,
  ...props
}: SelectionProps & { assigned: Role[] }) => {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const query = useListRolesQuery({
    page,
    limit: 20,
    sort_by: "id",
    sort_order: "asc",
  })
  const toOption = (role: Role) => ({
    id: role.id,
    label: role.name,
    description: role.description,
  })
  return (
    <AssignmentPicker
      {...props}
      title={t("roles.title")}
      icon={<AdminPanelSettingsOutlined />}
      assigned={assigned.map(toOption)}
      options={(query.currentData?.items ?? []).map(toOption)}
      page={page}
      pages={query.currentData?.pages ?? page}
      onPageChange={setPage}
      loading={query.isFetching}
      error={query.error}
      onRetry={() => {
        void query.refetch()
      }}
    />
  )
}

export const UsersPicker = ({
  assigned,
  title,
  ...props
}: SelectionProps & { assigned: UserProfile[]; title?: string }) => {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const query = useListUsersQuery({
    include_deleted: false,
    page,
    limit: 20,
    sort_by: "id",
    sort_order: "asc",
  })
  const toOption = (user: UserProfile) => ({
    id: user.id,
    label: user.username,
    description: user.full_name,
  })
  return (
    <AssignmentPicker
      {...props}
      title={title ?? t("groups.members")}
      icon={<PeopleOutlined />}
      assigned={assigned.map(toOption)}
      options={(query.currentData?.items ?? []).map(toOption)}
      page={page}
      pages={query.currentData?.pages ?? page}
      onPageChange={setPage}
      loading={query.isFetching}
      error={query.error}
      onRetry={() => {
        void query.refetch()
      }}
    />
  )
}
