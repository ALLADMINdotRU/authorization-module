import {
  Alert,
  Button,
  Checkbox,
  CircularProgress,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormLabel,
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
}

export const UserGroupsField = ({
  assigned,
  options,
  error,
  onRetry,
  selected,
  onChange,
  disabled,
}: Props) => {
  const { t } = useTranslation()
  const groups = new Map(
    [...(options ?? []), ...assigned].map(group => [group.id, group]),
  )

  return (
    <FormControl component="fieldset" sx={{ gridColumn: "1 / -1" }}>
      <FormLabel component="legend">{t("userForm.groups")}</FormLabel>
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
        <FormGroup row sx={{ maxHeight: 300, overflowY: "auto" }}>
          {Array.from(groups.values(), group => (
            <FormControlLabel
              key={group.id}
              label={group.name}
              title={group.description ?? undefined}
              control={
                <Checkbox
                  disabled={disabled}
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
