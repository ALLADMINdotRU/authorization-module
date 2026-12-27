import type { ReactNode } from "react"
import CircleRounded from "@mui/icons-material/CircleRounded"
import EditOutlined from "@mui/icons-material/EditOutlined"
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded"
import {
  Box,
  Chip,
  IconButton,
  Link,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material"
import { Link as RouterLink } from "react-router-dom"
import { useTranslation } from "react-i18next"

export const StatusChip = ({
  label,
  color = "default",
}: {
  label: string
  color?: "success" | "error" | "default"
}) => (
  <Chip
    size="small"
    icon={<CircleRounded />}
    label={label}
    sx={{
      backgroundColor: "color-mix(in srgb, currentColor 10%, transparent)",
      color: color === "default" ? "text.secondary" : `${color}.main`,
      height: 25,
      fontSize: "0.75rem",
      fontWeight: 600,
      "& .MuiChip-icon": { fontSize: 7, color: "inherit", ml: 1.25, mr: 0 },
      "& .MuiChip-label": { pl: 0.75, pr: 1.25 },
    }}
  />
)

export const RowName = ({
  to,
  name,
  icon,
  detail,
}: {
  to: string
  name: string
  icon: ReactNode
  detail?: ReactNode
}) => (
  <Stack direction="row" sx={{ alignItems: "center", gap: 1.5, minWidth: 0 }}>
    <Box
      sx={{
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        width: 36,
        height: 36,
        borderRadius: 2,
        color: "primary.main",
        bgcolor: "action.selected",
        "& svg": { fontSize: 21 },
      }}
    >
      {icon}
    </Box>
    <Box sx={{ minWidth: 0 }}>
      <Link
        component={RouterLink}
        to={to}
        underline="hover"
        color="inherit"
        variant="body2"
        sx={{ fontWeight: 600, "&:hover": { color: "primary.main" } }}
      >
        {name}
      </Link>
      {detail && (
        <Typography
          component="div"
          variant="body2"
          color="textSecondary"
          sx={{ fontSize: "0.8125rem" }}
        >
          {detail}
        </Typography>
      )}
    </Box>
  </Stack>
)

export const RowActions = ({
  to,
  onDelete,
  children,
}: {
  to: string
  onDelete?: () => void
  children?: ReactNode
}) => {
  const { t } = useTranslation()
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        gap: 0.5,
        justifyContent: "flex-end",
        "& .MuiIconButton-root": { width: 36, height: 36 },
        "& .MuiIconButton-root:hover": {
          bgcolor: "action.selected",
          color: "primary.main",
        },
      }}
    >
      <Tooltip title={t("common.edit")}>
        <IconButton
          component={RouterLink}
          to={to}
          aria-label={t("common.edit")}
          sx={{ color: "text.secondary" }}
        >
          <EditOutlined sx={{ fontSize: 19 }} />
        </IconButton>
      </Tooltip>
      {children}
      {onDelete && (
        <Tooltip title={t("common.delete")}>
          <IconButton
            aria-label={t("common.delete")}
            onClick={onDelete}
            sx={{
              color: "text.secondary",
              "&&:hover": { color: "error.main", bgcolor: "action.hover" },
            }}
          >
            <DeleteOutlineRounded fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  )
}

export const CardFooter = ({ children }: { children: ReactNode }) => (
  <Stack
    direction="row"
    sx={{
      mt: "auto",
      borderTop: 1,
      borderColor: "divider",
      pt: 0.75,
      alignItems: "center",
      justifyContent: "space-between",
      gap: 0.5,
      flexWrap: "wrap",
    }}
  >
    {children}
  </Stack>
)
