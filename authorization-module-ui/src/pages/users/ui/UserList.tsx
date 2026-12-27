import { Box, Link, Stack, Typography } from "@mui/material"
import { useTranslation } from "react-i18next"
import { Link as RouterLink } from "react-router-dom"
import {
  getUserIdentity,
  getUserPhotoUrl,
  type User,
} from "../../../entities/user"
import { StatusChip } from "../../../shared/ui/admin-list"
import { UserAvatar } from "../../../shared/ui/UserAvatar"

export const Identity = ({
  user,
  showEmail,
}: {
  user: User
  showEmail?: boolean
}) => {
  const { displayName, initials } = getUserIdentity(user)
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: 1.5, minWidth: 0 }}>
      <UserAvatar
        id={user.id}
        src={getUserPhotoUrl(user, "avatar")}
        initials={initials}
      />
      <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
        <Link
          component={RouterLink}
          to={`/users/${String(user.id)}/edit`}
          underline="hover"
          color="inherit"
          variant="body2"
          sx={{
            fontWeight: 600,
            display: "block",
            "&:hover": { color: "primary.main" },
          }}
        >
          {displayName}
        </Link>
        {displayName !== user.username && (
          <Typography
            component="div"
            color="textSecondary"
            sx={{ fontSize: "0.8125rem" }}
          >
            {user.username}
          </Typography>
        )}
        {showEmail && user.email && (
          <Typography
            variant="body2"
            color="textSecondary"
            sx={{ fontSize: "0.8125rem" }}
          >
            {user.email}
          </Typography>
        )}
      </Box>
    </Stack>
  )
}

export const Status = ({ user }: { user: User }) => {
  const { t, i18n } = useTranslation()
  const color = user.is_deleted
    ? "error"
    : user.is_active
      ? "success"
      : "default"
  return (
    <Box>
      <StatusChip
        color={color}
        label={t(
          user.is_deleted
            ? "common.deleted"
            : user.is_active
              ? "common.active"
              : "common.inactive",
        )}
      />
      {user.is_deleted && user.deleted_at && (
        <Typography
          variant="caption"
          component="time"
          dateTime={user.deleted_at}
          sx={{ display: "block" }}
          color="textSecondary"
          title={new Date(user.deleted_at).toLocaleString(i18n.language)}
        >
          {new Date(user.deleted_at).toLocaleString(i18n.language, {
            dateStyle: "short",
            timeStyle: "short",
          })}
        </Typography>
      )}
    </Box>
  )
}
