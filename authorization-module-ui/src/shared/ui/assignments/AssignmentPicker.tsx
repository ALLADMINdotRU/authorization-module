import type { ReactNode } from "react"
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  LinearProgress,
  List,
  ListItem,
  Pagination,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material"
import LockOutlined from "@mui/icons-material/LockOutlined"
import { useTranslation } from "react-i18next"
import { getApiErrorDetail } from "../../api/baseApi"

export type Selection<T> = {
  selected: T[]
  onChange: (next: T[]) => void
  disabled: boolean
  lockedIds?: Set<number>
}

type Option = {
  label: string
  name: string
  description?: string | null
  avatar?: ReactNode
  badge?: string
}

type Props<T> = Selection<T> & {
  title: string
  icon: ReactNode
  hint?: string
  options: T[]
  describe: (item: T) => Option
  total?: number
  pagination?: { page: number; pages: number; setPage: (value: number) => void }
  loading: boolean
  error?: object
  onRetry: () => void
  errorLabel?: string
  emptyLabel?: string
}

const header = {
  px: { xs: 1.75, sm: 2.25 },
  py: 1.5,
  gap: 1.25,
  alignItems: "center",
  borderBottom: 1,
  borderColor: "divider",
  minHeight: 58,
}
const caption = {
  fontSize: "0.8125rem",
  color: "text.secondary",
  overflowWrap: "anywhere",
}

export function AssignmentPicker<T extends { id: number }>({
  title,
  icon,
  hint,
  options,
  describe,
  total,
  pagination,
  loading,
  error,
  onRetry,
  errorLabel,
  emptyLabel,
  selected,
  onChange,
  disabled,
  lockedIds,
}: Props<T>) {
  const { t } = useTranslation()
  const ids = new Set(selected.map(item => item.id))
  const toggle = (item: T) => {
    if (disabled || lockedIds?.has(item.id)) return
    onChange(
      ids.has(item.id)
        ? selected.filter(other => other.id !== item.id)
        : [...selected, item],
    )
  }
  const lock = (
    <Tooltip title={t("assignments.locked")}>
      <LockOutlined
        aria-label={t("assignments.locked")}
        sx={{ fontSize: 17, color: "text.secondary" }}
      />
    </Tooltip>
  )
  return (
    <Box sx={{ minWidth: 0 }}>
      {hint && (
        <Typography variant="body2" color="textSecondary" sx={{ mb: 1.5 }}>
          {hint}
        </Typography>
      )}
      <Paper
        component="section"
        aria-label={title}
        variant="outlined"
        sx={{ borderRadius: 3, minWidth: 0, overflow: "hidden" }}
      >
        <Stack direction="row" sx={header}>
          <Box sx={{ display: "flex", color: "primary.main" }}>{icon}</Box>
          <Typography component="h2" variant="subtitle1">
            {title}
          </Typography>
          {total !== undefined && (
            <Chip
              size="small"
              label={total}
              sx={{ ml: "auto", fontWeight: 600, bgcolor: "action.hover" }}
            />
          )}
        </Stack>
        <Box sx={{ position: "relative" }}>
          {loading && (
            <LinearProgress
              aria-label={t("common.loading")}
              sx={{
                height: 2,
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
              }}
            />
          )}
          {error && (
            <Alert
              severity="error"
              action={
                <Button color="inherit" size="small" onClick={onRetry}>
                  {t("userForm.retry")}
                </Button>
              }
            >
              {getApiErrorDetail("data" in error ? error.data : undefined) ??
                errorLabel ??
                t("groups.optionsLoadError")}
            </Alert>
          )}
          <List
            disablePadding
            aria-label={title}
            aria-busy={loading}
            key={pagination?.page}
            tabIndex={0}
            sx={{
              height: {
                xs: "clamp(205px, 100dvh - 395px, 465px)",
                md: "clamp(220px, 100dvh - 462px, 490px)",
              },
              overflowY: "auto",
              scrollbarGutter: "stable",
              "&:focus-visible": {
                outline: "2px solid",
                outlineColor: "primary.main",
                outlineOffset: -2,
              },
            }}
          >
            {options.map(item => {
              const { label, name, description, avatar, badge } = describe(item)
              const checked = ids.has(item.id)
              const locked = lockedIds?.has(item.id)
              return (
                <ListItem key={item.id} disablePadding divider>
                  <Stack
                    component="label"
                    direction="row"
                    sx={{
                      width: "100%",
                      alignItems: "center",
                      gap: 1.25,
                      pl: 0.75,
                      pr: 1.75,
                      py: 1,
                      minHeight: 59,
                      cursor: locked || disabled ? "default" : "pointer",
                      bgcolor: checked ? "action.selected" : "transparent",
                      "&:hover": {
                        bgcolor: checked ? "action.selected" : "action.hover",
                      },
                      "&:has(:focus-visible)": {
                        outline: "2px solid",
                        outlineColor: "primary.main",
                        outlineOffset: -2,
                      },
                    }}
                  >
                    <Checkbox
                      size="small"
                      checked={checked}
                      disabled={disabled || locked}
                      slotProps={{ input: { "aria-label": label } }}
                      sx={{ mr: -0.5 }}
                      onChange={() => {
                        toggle(item)
                      }}
                    />
                    {avatar}
                    <Box
                      sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}
                    >
                      <Stack
                        direction="row"
                        sx={{
                          alignItems: "center",
                          gap: 1,
                          flexWrap: "wrap",
                        }}
                      >
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {name}
                        </Typography>
                        {badge && (
                          <Chip
                            size="small"
                            label={badge}
                            sx={{
                              height: 19,
                              fontSize: "0.6875rem",
                              bgcolor: "background.default",
                            }}
                          />
                        )}
                      </Stack>
                      {description && (
                        <Typography sx={caption}>{description}</Typography>
                      )}
                    </Box>
                    {locked && lock}
                  </Stack>
                </ListItem>
              )
            })}
            {!loading && !error && !options.length && (
              <ListItem sx={{ justifyContent: "center", py: 5 }}>
                <Typography variant="body2" color="textSecondary">
                  {emptyLabel ?? t("groups.noOptions")}
                </Typography>
              </ListItem>
            )}
          </List>
        </Box>
        {pagination && pagination.pages > 1 && (
          <Pagination
            color="primary"
            page={pagination.page}
            count={pagination.pages}
            siblingCount={0}
            disabled={disabled || loading}
            size="small"
            onChange={(_, value) => {
              pagination.setPage(value)
            }}
            sx={{
              borderTop: 1,
              borderColor: "divider",
              py: 1.5,
              "& ul": { justifyContent: "center" },
            }}
          />
        )}
      </Paper>
    </Box>
  )
}
