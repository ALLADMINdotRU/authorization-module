import { useId, useState } from "react"
import MenuIcon from "@mui/icons-material/Menu"
import { Box, Drawer, IconButton, useMediaQuery } from "@mui/material"
import type { ParseKeys } from "i18next"
import { useTranslation } from "react-i18next"
import { Outlet, useMatches, useNavigate } from "react-router-dom"
import { useAppDispatch, useAppSelector } from "../hooks"
import {
  clearUser,
  selectUser,
  useLogoutMutation,
  useMeQuery,
} from "../../features/auth"
import { PageHeader } from "../../shared/ui/page-header"
import { SideNavigation } from "./SideNavigation"
import { UserMenu } from "./UserMenu"

const useLayoutPreference = (key: string, defaultValue: boolean) => {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved === null ? defaultValue : saved === "true"
    } catch {
      return defaultValue
    }
  })

  const toggle = () => {
    const next = !value
    setValue(next)
    try {
      localStorage.setItem(key, String(next))
    } catch {
      // The layout can still change when browser storage is unavailable.
    }
  }

  return [value, toggle] as const
}

export type PageRouteHandle = {
  titleKey: ParseKeys
}

export const AuthenticatedLayout = () => {
  const { t } = useTranslation()
  const [isFullWidth, toggleFullWidth] = useLayoutPreference(
    "auth_full_width",
    true,
  )
  const [isMenuPinned, toggleMenuPinned] = useLayoutPreference(
    "auth_menu_pinned",
    true,
  )
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const drawerId = useId()
  const compact = useMediaQuery(theme => theme.breakpoints.down(960))
  const showSidebar = !compact && isMenuPinned
  const navigate = useNavigate()
  const dispatch = useAppDispatch()
  const storedUser = useAppSelector(selectUser)
  const { data: profile } = useMeQuery(undefined, { skip: !storedUser })
  const user = profile ?? storedUser
  const [logout, { isLoading: isLoggingOut }] = useLogoutMutation()
  const matches = useMatches()
  const page = matches.at(-1)?.handle as PageRouteHandle | undefined

  const closeDrawer = () => {
    setIsDrawerOpen(false)
  }

  const handleLogout = async () => {
    try {
      await logout(undefined).unwrap()
    } catch {
      // Очищаем сессию на клиенте даже при сбое запроса.
    }
    dispatch(clearUser())
    await navigate("/")
  }

  return (
    <Box sx={{ display: "flex", minHeight: "100dvh" }}>
      {showSidebar && (
        <Box
          component="aside"
          sx={{
            position: "sticky",
            top: 0,
            height: "100dvh",
            width: { md: 216, lg: 232 },
            flexShrink: 0,
            borderRight: 1,
            borderColor: "divider",
            bgcolor: "background.paper",
          }}
        >
          <SideNavigation onTogglePinned={toggleMenuPinned} />
        </Box>
      )}
      <Box
        sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}
      >
        <PageHeader
          title={t(page?.titleKey ?? "navigation.home")}
          leadingAction={
            !showSidebar && (
              <IconButton
                aria-label={t("navigation.openMenu")}
                aria-haspopup="dialog"
                aria-expanded={isDrawerOpen}
                aria-controls={isDrawerOpen ? drawerId : undefined}
                onClick={() => {
                  setIsDrawerOpen(true)
                }}
              >
                <MenuIcon />
              </IconButton>
            )
          }
          actions={
            user && (
              <UserMenu
                user={user}
                isLoggingOut={isLoggingOut}
                isFullWidth={isFullWidth}
                onToggleFullWidth={toggleFullWidth}
                isMenuPinned={isMenuPinned}
                onToggleMenuPinned={compact ? undefined : toggleMenuPinned}
                onLogout={() => {
                  void handleLogout()
                }}
              />
            )
          }
        />
        <Box
          component="main"
          sx={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            width: "100%",
            minWidth: 0,
            mx: "auto",
            maxWidth: isFullWidth ? "none" : 1600,
          }}
        >
          <Outlet />
        </Box>
      </Box>
      <Drawer
        open={isDrawerOpen && !showSidebar}
        onClose={closeDrawer}
        slotProps={{
          paper: {
            id: drawerId,
            "aria-label": t("navigation.sections"),
            sx: { width: 272, maxWidth: "90vw" },
          },
        }}
      >
        <SideNavigation
          onClose={closeDrawer}
          onTogglePinned={
            compact
              ? undefined
              : () => {
                  closeDrawer()
                  toggleMenuPinned()
                }
          }
        />
      </Drawer>
    </Box>
  )
}
