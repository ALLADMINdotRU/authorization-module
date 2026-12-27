import { useId, useState } from "react"
import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined"
import LightModeOutlined from "@mui/icons-material/LightModeOutlined"
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded"
import CheckBoxOutlined from "@mui/icons-material/CheckBoxOutlined"
import CheckBoxOutlineBlankOutlined from "@mui/icons-material/CheckBoxOutlineBlankOutlined"
import LogoutOutlined from "@mui/icons-material/LogoutOutlined"
import PersonOutlined from "@mui/icons-material/PersonOutlined"
import {
  Avatar,
  Box,
  ButtonBase,
  Tooltip,
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Typography,
} from "@mui/material"
import { useColorScheme } from "@mui/material/styles"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { getUserIdentity, getUserPhotoUrl } from "../../entities/user"
import type { UserProfile } from "../../entities/user"
import { languages, useLanguage } from "../../shared/ui/language-switcher"

type UserMenuProps = {
  user: UserProfile
  isLoggingOut: boolean
  isFullWidth: boolean
  onToggleFullWidth: () => void
  isMenuPinned: boolean
  onToggleMenuPinned?: () => void
  onLogout: () => void
}

const fullWidth = { gridColumn: "1 / -1" }

export const UserMenu = ({
  user,
  isLoggingOut,
  isFullWidth,
  onToggleFullWidth,
  isMenuPinned,
  onToggleMenuPinned,
  onLogout,
}: UserMenuProps) => {
  const { t } = useTranslation()
  const { language, changeLanguage } = useLanguage()
  const { mode, setMode, systemMode } = useColorScheme()
  const isDark = (mode === "system" ? systemMode : mode) === "dark"
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const menuId = useId()
  const buttonId = `${menuId}-button`
  const isOpen = anchor !== null
  const { displayName, initials } = getUserIdentity(user)
  const closeMenu = () => {
    setAnchor(null)
  }

  return (
    <>
      <Tooltip title={t(isDark ? "userMenu.useLight" : "userMenu.useDark")}>
        <IconButton
          aria-label={t(isDark ? "userMenu.useLight" : "userMenu.useDark")}
          sx={{
            display: { xs: "none", sm: "inline-flex" },
            color: "text.secondary",
          }}
          onClick={() => {
            setMode(isDark ? "light" : "dark")
          }}
        >
          {isDark ? (
            <LightModeOutlined />
          ) : (
            <DarkModeOutlined sx={{ fontSize: 21 }} />
          )}
        </IconButton>
      </Tooltip>
      <Divider
        orientation="vertical"
        sx={{ display: { xs: "none", sm: "block" }, height: 28, mx: 1 }}
      />
      <ButtonBase
        id={buttonId}
        aria-label={t("userMenu.label")}
        aria-haspopup="menu"
        aria-controls={isOpen ? menuId : undefined}
        aria-expanded={isOpen}
        sx={{
          gap: 1.25,
          p: 0.5,
          borderRadius: 2,
          "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
        }}
        onClick={event => {
          setAnchor(isOpen ? null : event.currentTarget)
        }}
      >
        <Avatar
          aria-hidden="true"
          src={getUserPhotoUrl(user, "avatar")}
          sx={{
            width: 36,
            height: 36,
            fontSize: "0.9375rem",
            fontWeight: 600,
            color: "primary.main",
            bgcolor: "action.selected",
          }}
        >
          {initials}
        </Avatar>
        <Box
          sx={{
            display: { xs: "none", sm: "block" },
            maxWidth: 200,
            textAlign: "left",
          }}
        >
          <Typography noWrap variant="body2" sx={{ fontWeight: 600 }}>
            {displayName}
          </Typography>
          {displayName !== user.username && (
            <Typography
              noWrap
              variant="caption"
              component="div"
              color="textSecondary"
            >
              @{user.username}
            </Typography>
          )}
        </Box>
        <ExpandMoreRounded
          fontSize="small"
          sx={{ display: { xs: "none", sm: "block" }, color: "text.secondary" }}
        />
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={isOpen}
        onClose={closeMenu}
        variant="menu"
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: { sx: { minWidth: 208 } },
          list: {
            id: menuId,
            "aria-labelledby": buttonId,
            sx: { display: "grid", gridTemplateColumns: "repeat(2, 1fr)" },
          },
        }}
      >
        <MenuItem component={Link} to="/me" onClick={closeMenu} sx={fullWidth}>
          <ListItemIcon>
            <PersonOutlined fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t("navigation.profile")}</ListItemText>
        </MenuItem>
        {languages.map(({ code, label }) => (
          <MenuItem
            key={code}
            role="menuitemradio"
            aria-label={t(
              code === "ru" ? "userMenu.russian" : "userMenu.english",
            )}
            aria-checked={language === code}
            selected={language === code}
            onClick={() => {
              changeLanguage(code)
              closeMenu()
            }}
            sx={{ justifyContent: "center" }}
          >
            {label}
          </MenuItem>
        ))}
        <MenuItem
          onClick={() => {
            setMode(isDark ? "light" : "dark")
            closeMenu()
          }}
          sx={{ ...fullWidth, gap: 1, display: { xs: "flex", sm: "none" } }}
        >
          <ListItemIcon>
            {isDark ? (
              <DarkModeOutlined fontSize="small" />
            ) : (
              <LightModeOutlined fontSize="small" />
            )}
          </ListItemIcon>
          <ListItemText>{t("userMenu.theme")}</ListItemText>
          <Typography variant="body2" color="textSecondary">
            {t(isDark ? "userMenu.dark" : "userMenu.light")}
          </Typography>
        </MenuItem>
        {[
          {
            label: t("userMenu.fullWidth"),
            checked: isFullWidth,
            toggle: onToggleFullWidth,
          },
          {
            label: t("userMenu.alwaysShowMenu"),
            checked: isMenuPinned,
            toggle: onToggleMenuPinned,
          },
        ].map(
          ({ label, checked, toggle }) =>
            toggle && (
              <MenuItem
                key={label}
                role="menuitemcheckbox"
                aria-checked={checked}
                onClick={() => {
                  toggle()
                  closeMenu()
                }}
                sx={fullWidth}
              >
                <ListItemIcon>
                  {checked ? (
                    <CheckBoxOutlined fontSize="small" />
                  ) : (
                    <CheckBoxOutlineBlankOutlined fontSize="small" />
                  )}
                </ListItemIcon>
                <ListItemText>{label}</ListItemText>
              </MenuItem>
            ),
        )}
        <Divider component="li" sx={fullWidth} />
        <MenuItem
          disabled={isLoggingOut}
          onClick={() => {
            closeMenu()
            onLogout()
          }}
          sx={{ ...fullWidth, color: "error.main" }}
        >
          <ListItemIcon sx={{ color: "inherit" }}>
            <LogoutOutlined fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t("common.logout")}</ListItemText>
        </MenuItem>
      </Menu>
    </>
  )
}
