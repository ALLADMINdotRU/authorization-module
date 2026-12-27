import type { ReactNode } from "react"
import SaveOutlined from "@mui/icons-material/SaveOutlined"
import {
  Box,
  Button,
  CircularProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"

export const FormActions = ({
  backTo,
  saving,
  disabled = false,
  hint,
  children,
}: {
  backTo: string
  saving: boolean
  disabled?: boolean
  hint?: ReactNode
  children?: ReactNode
}) => {
  const { t } = useTranslation()
  return (
    <Paper
      variant="outlined"
      sx={{
        position: "sticky",
        bottom: { xs: 0, sm: 16 },
        zIndex: 2,
        px: { xs: 1.5, sm: 2 },
        py: 1.5,
        borderRadius: 3,
        boxShadow: "0 3px 12px rgba(20,35,60,0.07)",
      }}
    >
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: "center", justifyContent: "space-between" }}
      >
        <Typography
          variant="body2"
          color="textSecondary"
          sx={{ display: { xs: "none", sm: "block" } }}
        >
          {hint ?? t("common.saveHint")}
        </Typography>
        <Stack
          direction="row"
          spacing={1.5}
          sx={{ ml: "auto", width: { xs: "100%", sm: "auto" } }}
        >
          <Button
            component={Link}
            to={backTo}
            disabled={saving}
            color="inherit"
            sx={{ textTransform: "none", borderRadius: 2 }}
          >
            {t("common.back")}
          </Button>
          <Button
            type="submit"
            variant="contained"
            disableElevation
            disabled={saving || disabled}
            startIcon={
              saving ? (
                <CircularProgress size={16} color="inherit" aria-hidden />
              ) : (
                <SaveOutlined />
              )
            }
            sx={{
              textTransform: "none",
              borderRadius: 2,
              px: 2.5,
              flex: { xs: 1, sm: "initial" },
            }}
          >
            {t("common.save")}
          </Button>
        </Stack>
      </Stack>
      {children && <Box sx={{ mt: 1.5 }}>{children}</Box>}
    </Paper>
  )
}
