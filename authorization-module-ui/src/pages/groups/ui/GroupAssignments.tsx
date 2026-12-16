import { useState } from "react"
import {
  Alert,
  Box,
  Button,
  Checkbox,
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
import { getApiErrorDetail } from "../../../shared/api/baseApi"
import { ListProgress } from "../../../shared/ui/list-sort"

type Option = { id: number; label: string; description?: string | null }
type SelectionProps = {
  selected: Set<number>
  onChange: (selection: Set<number>) => void
  disabled: boolean
}

const AssignmentPicker = ({
  title,
  assigned,
  options,
  selected,
  onChange,
  disabled,
  page,
  pages,
  onPageChange,
  loading,
  error,
  onRetry,
}: SelectionProps & {
  title: string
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
    <Box
      component="fieldset"
      disabled={disabled}
      sx={{
        m: 0,
        p: 2,
        minWidth: 0,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
      }}
    >
      <Typography component="legend">
        {title} ({selected.size})
      </Typography>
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
        <FormGroup>
          {Array.from(choices.values(), option => (
            <FormControlLabel
              key={option.id}
              label={option.label}
              title={option.description ?? undefined}
              sx={{ overflowWrap: "anywhere" }}
              control={
                <Checkbox
                  disabled={disabled}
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
  )
}

export const GroupRolesPicker = ({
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
      title={t("groups.roles")}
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

export const GroupUsersPicker = ({
  assigned,
  ...props
}: SelectionProps & { assigned: UserProfile[] }) => {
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
      title={t("groups.members")}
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
