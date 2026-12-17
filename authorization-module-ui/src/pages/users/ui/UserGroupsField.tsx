import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  FormControl,
  FormControlLabel,
  FormGroup,
  Typography,
} from "@mui/material"
import { useTranslation } from "react-i18next"
import type { Group } from "../../../entities/user"
import { getApiErrorDetail } from "../../../shared/api/baseApi"

type Props = {
  assigned: Group[]
  options?: Group[]
  error?: object
  onRetry: () => void
  selected: Set<number>
  onChange: (selection: Set<number>) => void
  disabled: boolean
  layout?: "grid" | "list"
  lockedIds?: Set<number>
}

export const UserGroupsField = ({
  assigned,
  options,
  error,
  onRetry,
  selected,
  onChange,
  disabled,
  lockedIds,
  layout = "grid",
}: Props) => {
  const { t } = useTranslation()
  const groups = new Map(
    [...(options ?? []), ...assigned].map(group => [group.id, group]),
  )

  return (
    <FormControl
      component="fieldset"
      aria-label={t("userForm.groups")}
      fullWidth
      sx={{ minWidth: 0 }}
    >
      {error ? (
        <Alert
          severity="error"
          action={
            <Button size="small" color="inherit" onClick={onRetry}>
              {t("userForm.retry")}
            </Button>
          }
        >
          {getApiErrorDetail("data" in error ? error.data : undefined) ??
            t("userForm.groupsLoadError")}
        </Alert>
      ) : !options ? (
        <CircularProgress size={24} aria-label={t("common.loading")} />
      ) : groups.size === 0 ? (
        <Typography color="text.secondary">{t("userForm.noGroups")}</Typography>
      ) : (
        <FormGroup
          role={layout === "list" ? "list" : undefined}
          aria-label={layout === "list" ? t("userForm.groups") : undefined}
          tabIndex={layout === "list" ? 0 : undefined}
          sx={{
            display: "grid",
            gridTemplateColumns:
              layout === "list"
                ? "minmax(0, 1fr)"
                : {
                    xs: "minmax(0, 1fr)",
                    sm: "repeat(2, minmax(0, 1fr))",
                  },
            gap: layout === "list" ? 0 : 1,
            maxHeight: layout === "list" ? 420 : 280,
            overflowY: "auto",
            p: 0.5,
            m: -0.5,
          }}
        >
          {Array.from(groups.values(), group => (
            <FormControlLabel
              key={group.id}
              role={layout === "list" ? "listitem" : undefined}
              disableTypography
              label={
                <Box
                  component="span"
                  sx={{ display: "block", minWidth: 0, py: 1 }}
                >
                  <Box
                    component="span"
                    sx={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      columnGap: 1,
                      rowGap: 0.5,
                    }}
                  >
                    <Typography
                      component="span"
                      variant="body2"
                      sx={{ fontWeight: 600, overflowWrap: "anywhere" }}
                    >
                      {group.name}
                    </Typography>
                    {group.is_builtin && (
                      <Chip
                        component="span"
                        size="small"
                        label={t("groups.builtin")}
                        sx={{
                          height: 20,
                          fontSize: "0.625rem",
                          bgcolor: "action.hover",
                        }}
                      />
                    )}
                  </Box>
                  {group.description && (
                    <Typography
                      component="span"
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        display: "block",
                        mt: 0.25,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {group.description}
                    </Typography>
                  )}
                </Box>
              }
              title={group.description ?? undefined}
              sx={{
                m: 0,
                pr: 1.5,
                border: layout === "list" ? 0 : 1,
                borderBottom: 1,
                borderColor: selected.has(group.id)
                  ? "primary.main"
                  : "divider",
                borderRadius: layout === "list" ? 0 : 2,
                bgcolor: selected.has(group.id)
                  ? "action.selected"
                  : "transparent",
                alignItems: "flex-start",
                minWidth: 0,
                "&:hover": { bgcolor: "action.hover" },
                "&:has(:focus-visible)": {
                  outline: "2px solid",
                  outlineColor: "primary.main",
                  outlineOffset: 2,
                },
              }}
              control={
                <Checkbox
                  size="small"
                  slotProps={{ input: { "aria-label": group.name } }}
                  disabled={disabled || lockedIds?.has(group.id)}
                  checked={selected.has(group.id)}
                  onChange={(_, checked) => {
                    const next = new Set(selected)
                    if (checked) next.add(group.id)
                    else next.delete(group.id)
                    onChange(next)
                  }}
                />
              }
            />
          ))}
        </FormGroup>
      )}
    </FormControl>
  )
}
