import ArrowForwardRounded from "@mui/icons-material/ArrowForwardRounded"
import {
  Box,
  Button,
  Card,
  CardActionArea,
  Stack,
  Typography,
} from "@mui/material"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { useAppSelector } from "../../../app/hooks"
import { selectUser } from "../../../features/auth"
import { getUserIdentity, getUserPhotoUrl } from "../../../entities/user"
import { sections } from "../../../shared/navigation"
import { UserAvatar } from "../../../shared/ui/UserAvatar"

export const MainPage = () => {
  const { t } = useTranslation()
  const user = useAppSelector(selectUser)
  const identity = user && getUserIdentity(user)
  return (
    <Stack
      sx={{
        width: "100%",
        maxWidth: 1100,
        mx: "auto",
        p: { xs: 1.5, sm: 3, lg: 3.5 },
        gap: 2,
      }}
    >
      {user && identity && (
        <Card
          variant="outlined"
          sx={{
            display: "flex",
            gap: 2,
            p: { xs: 2, sm: 3 },
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <UserAvatar
            id={user.id}
            src={getUserPhotoUrl(user, "avatar")}
            initials={identity.initials}
            size={56}
          />
          <Box sx={{ minWidth: 0, flex: 1, overflowWrap: "anywhere" }}>
            <Typography variant="h6" component="h2">
              {identity.displayName}
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {user.email ?? user.username}
            </Typography>
          </Box>
          <Button
            component={Link}
            to="/me"
            variant="outlined"
            sx={{ width: { xs: "100%", sm: "auto" } }}
          >
            {t("navigation.profile")}
          </Button>
        </Card>
      )}
      <Typography component="h2" variant="h6" sx={{ mt: 1 }}>
        {t("navigation.quickAccess")}
      </Typography>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0,1fr)",
            sm: "repeat(2,minmax(0,1fr))",
          },
          gap: 2,
        }}
      >
        {sections.map(section =>
          section.links.map(({ Icon, label, description, to }) => (
            <Card
              key={to}
              variant="outlined"
              sx={{ "&:hover": { borderColor: "primary.main" } }}
            >
              <CardActionArea
                component={Link}
                to={to}
                sx={{
                  height: "100%",
                  p: { xs: 2, sm: 2.5 },
                  display: "flex",
                  gap: 1.75,
                  justifyContent: "flex-start",
                }}
              >
                <Box
                  sx={{
                    bgcolor: "action.selected",
                    color: "primary.main",
                    flexShrink: 0,
                    display: "grid",
                    placeItems: "center",
                    width: 44,
                    height: 44,
                    borderRadius: 2.5,
                  }}
                >
                  <Icon />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography component="h3" variant="subtitle1">
                    {t(label)}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    {t(description)}
                  </Typography>
                </Box>
                <ArrowForwardRounded
                  sx={{ color: "text.secondary", fontSize: 19 }}
                />
              </CardActionArea>
            </Card>
          )),
        )}
      </Box>
    </Stack>
  )
}
