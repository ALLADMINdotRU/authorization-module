import { useId, useState } from "react"
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown"
import KeyboardArrowUp from "@mui/icons-material/KeyboardArrowUp"
import {
  Alert,
  Checkbox,
  Collapse,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material"
import { useTranslation } from "react-i18next"

const groupPermissions = (names: string[]) => {
  const groups = new Map<string, string[]>()
  for (const name of [...new Set(names)].sort()) {
    const group = name.slice(0, name.lastIndexOf(".")) || name
    const permissions = groups.get(group) ?? []
    permissions.push(name)
    groups.set(group, permissions)
  }
  return [...groups]
}

const checkboxColumnWidth = 96

const PermissionGroupRow = ({
  group,
  permissions,
  selected,
  onToggle,
  disabled,
}: {
  group: string
  permissions: string[]
  selected: ReadonlySet<string>
  onToggle: (permissions: string[], checked: boolean) => void
  disabled: boolean
}) => {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const detailsId = useId()
  const allSelected = permissions.every(name => selected.has(name))
  const someSelected = permissions.some(name => selected.has(name))

  return (
    <>
      <TableRow hover>
        <TableCell component="th" scope="row" sx={{ fontWeight: 600 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <IconButton
              type="button"
              size="small"
              aria-expanded={expanded}
              aria-controls={detailsId}
              aria-label={t(
                expanded
                  ? "permissions.collapseGroup"
                  : "permissions.expandGroup",
                { group },
              )}
              onClick={() => {
                setExpanded(open => !open)
              }}
            >
              {expanded ? <KeyboardArrowUp /> : <KeyboardArrowDown />}
            </IconButton>
            <Typography
              component="span"
              variant="inherit"
              sx={{ minWidth: 0, overflowWrap: "anywhere" }}
            >
              {group}
            </Typography>
          </Stack>
        </TableCell>
        <TableCell align="center" padding="none">
          <Checkbox
            size="small"
            checked={allSelected}
            indeterminate={!allSelected && someSelected}
            disabled={disabled}
            slotProps={{
              input: {
                "aria-label": t("permissions.selectAllInGroup", { group }),
              },
            }}
            onChange={(_, checked) => {
              onToggle(permissions, checked)
            }}
          />
        </TableCell>
      </TableRow>
      <TableRow aria-hidden={!expanded}>
        <TableCell id={detailsId} colSpan={2} sx={{ p: 0, border: 0 }}>
          <Collapse in={expanded} timeout="auto" unmountOnExit>
            <Table
              size="small"
              aria-label={group}
              sx={{ tableLayout: "fixed", bgcolor: "action.hover" }}
            >
              <TableBody>
                {permissions.map(name => (
                  <TableRow key={name} hover>
                    <TableCell
                      component="th"
                      scope="row"
                      sx={{ pl: 7, overflowWrap: "anywhere" }}
                    >
                      {name}
                    </TableCell>
                    <TableCell
                      align="center"
                      padding="none"
                      sx={{ width: checkboxColumnWidth }}
                    >
                      <Checkbox
                        size="small"
                        checked={selected.has(name)}
                        disabled={disabled}
                        slotProps={{ input: { "aria-label": name } }}
                        onChange={(_, checked) => {
                          onToggle([name], checked)
                        }}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  )
}

export const RolePermissionsEditor = ({
  names,
  value,
  onChange,
  disabled,
}: {
  names: string[]
  value: string[]
  onChange: (permissions: string[]) => void
  disabled: boolean
}) => {
  const { t } = useTranslation()
  const selected = new Set(value)
  const groups = groupPermissions(names)

  const toggle = (permissions: string[], checked: boolean) => {
    const next = new Set(selected)
    for (const permission of permissions) {
      if (checked) next.add(permission)
      else next.delete(permission)
    }
    onChange([...next])
  }

  if (groups.length === 0) {
    return <Alert severity="info">{t("permissions.empty")}</Alert>
  }

  return (
    <TableContainer
      component={Paper}
      variant="outlined"
      sx={{ maxHeight: 520, borderRadius: 2 }}
    >
      <Table
        stickyHeader
        size="small"
        aria-label={t("permissions.roleTitle")}
        sx={{ tableLayout: "fixed" }}
      >
        <TableHead>
          <TableRow>
            <TableCell>{t("permissions.groupColumn")}</TableCell>
            <TableCell
              align="center"
              padding="none"
              sx={{ width: checkboxColumnWidth }}
            >
              {t("permissions.selectedColumn")}
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {groups.map(([group, permissions]) => (
            <PermissionGroupRow
              key={group}
              group={group}
              permissions={permissions}
              selected={selected}
              onToggle={toggle}
              disabled={disabled}
            />
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}
