import CloseRounded from "@mui/icons-material/CloseRounded"
import MenuOpenRounded from "@mui/icons-material/MenuOpenRounded"
import VerifiedUserRounded from "@mui/icons-material/VerifiedUserRounded"
import {
  Box,
  Button,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Typography,
} from "@mui/material"
import { useTranslation } from "react-i18next"
import { NavLink } from "react-router-dom"

import { sections } from "../../shared/navigation"

type SideNavigationProps = {
  onClose?: () => void
  onTogglePinned?: () => void
}

export const SideNavigation = ({
  onClose,
  onTogglePinned,
}: SideNavigationProps) => {
  const { t } = useTranslation()
  return (
    <Stack sx={{ height: "100%", overflowY: "auto" }}>
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: 1.25,
          minHeight: 72,
          color: "inherit",
          textDecoration: "none",
          px: 2.5,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Stack
          component={NavLink}
          to="/main"
          onClick={onClose}
          direction="row"
          sx={{
            alignItems: "center",
            gap: 1.25,
            color: "inherit",
            textDecoration: "none",
            minWidth: 0,
          }}
        >
          <VerifiedUserRounded color="primary" sx={{ fontSize: 32 }} />
          <Typography
            sx={{
              fontSize: "1.1875rem",
              letterSpacing: "-0.03em",
              fontWeight: 700,
            }}
          >
            {t("navigation.brand")}
          </Typography>
        </Stack>
        {onClose && (
          <IconButton
            aria-label={t("navigation.closeMenu")}
            onClick={onClose}
            sx={{ ml: "auto" }}
          >
            <CloseRounded />
          </IconButton>
        )}
      </Stack>
      <Box
        component="nav"
        aria-label={t("navigation.sections")}
        sx={{ flex: 1, px: 1.75, pb: 3 }}
      >
        {sections.map(({ title, links }) => (
          <List
            key={title}
            disablePadding
            subheader={
              <Typography
                component="li"
                color="textSecondary"
                sx={{
                  pt: 3.5,
                  pb: 1.25,
                  px: 1.5,
                  fontSize: "0.6875rem",
                  lineHeight: 1.5,
                  letterSpacing: "0.09em",
                  fontWeight: 650,
                  textTransform: "uppercase",
                }}
              >
                {t(title)}
              </Typography>
            }
          >
            {links.map(({ to, label, Icon }) => (
              <Box component="li" key={to}>
                <ListItemButton
                  component={NavLink}
                  to={to}
                  onClick={onClose}
                  sx={{
                    px: 1.5,
                    py: 0.75,
                    minHeight: 44,
                    mb: 0.5,
                    borderRadius: 2,
                    color: "text.secondary",
                    "&[aria-current='page']": {
                      bgcolor: "action.selected",
                      color: "primary.main",
                      fontWeight: 600,
                    },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 34, color: "inherit" }}>
                    <Icon sx={{ fontSize: 22 }} />
                  </ListItemIcon>
                  <ListItemText
                    primary={t(label)}
                    slotProps={{
                      primary: {
                        sx: { fontSize: "0.9375rem", fontWeight: "inherit" },
                      },
                    }}
                  />
                </ListItemButton>
              </Box>
            ))}
          </List>
        ))}
      </Box>
      {onTogglePinned && (
        <Box sx={{ borderTop: 1, borderColor: "divider", p: 1.5 }}>
          <Button
            color="inherit"
            fullWidth
            startIcon={<MenuOpenRounded />}
            onClick={onTogglePinned}
            sx={{
              justifyContent: "flex-start",
              pl: 2.25,
              color: "text.secondary",
            }}
          >
            {t(onClose ? "navigation.pin" : "navigation.collapse")}
          </Button>
        </Box>
      )}
    </Stack>
  )
}
