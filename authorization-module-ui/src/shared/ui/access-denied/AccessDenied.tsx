import BlockOutlined from "@mui/icons-material/BlockOutlined"
import { Box } from "@mui/material"
import { useTranslation } from "react-i18next"

export const AccessDenied = () => {
  const { t } = useTranslation()

  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 240,
        display: "grid",
        placeItems: "center",
        p: 2,
      }}
    >
      <BlockOutlined
        titleAccess={t("common.insufficientPermissions")}
        sx={{ width: 200, height: 200, maxWidth: "100%", opacity: 0.1 }}
      />
    </Box>
  )
}
