import { Alert } from "@mui/material"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

export const SaveErrorAlert = ({ children }: { children?: ReactNode }) => {
  const { t } = useTranslation()

  return (
    <Alert severity="error" sx={{ gridColumn: "1 / -1" }}>
      {children ?? t("common.saveError")}
    </Alert>
  )
}
