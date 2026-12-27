import { ToggleButtonGroup, ToggleButton } from "@mui/material"
import { useTranslation } from "react-i18next"
import { languages, useLanguage } from "./useLanguage"

export const LanguageSwitcher = () => {
  const { t } = useTranslation()
  const { language, changeLanguage } = useLanguage()

  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={language}
      aria-label={t("navigation.language")}
      color="primary"
      sx={{ bgcolor: "background.paper" }}
    >
      {languages.map(({ code, label }) => (
        <ToggleButton
          key={code}
          value={code}
          aria-label={t(
            code === "ru" ? "userMenu.russian" : "userMenu.english",
          )}
          sx={{ px: 2, py: 0.5 }}
          onClick={() => {
            changeLanguage(code)
          }}
        >
          {label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
