import type { ReactNode } from "react"
import { useId } from "react"
import { Avatar, Card, CardContent, CardHeader } from "@mui/material"
import { alpha } from "@mui/material/styles"

export const UserFormSection = ({
  title,
  icon,
  action,
  children,
}: {
  title: string
  icon: ReactNode
  action?: ReactNode
  children: ReactNode
}) => {
  const titleId = useId()

  return (
    <Card
      component="section"
      variant="outlined"
      aria-labelledby={titleId}
      sx={{ borderRadius: 3, minWidth: 0 }}
    >
      <CardHeader
        avatar={
          <Avatar
            aria-hidden
            variant="rounded"
            sx={theme => ({
              width: 32,
              height: 32,
              bgcolor: alpha(theme.palette.primary.main, 0.08),
              color: "primary.main",
              "& .MuiSvgIcon-root": { fontSize: 20 },
            })}
          >
            {icon}
          </Avatar>
        }
        title={title}
        action={action}
        slotProps={{
          title: {
            id: titleId,
            component: "h2",
            variant: "subtitle1",
            fontWeight: 600,
          },
        }}
        sx={{
          px: { xs: 2, sm: 2.5 },
          py: 2,
          "& .MuiCardHeader-avatar": { mr: 1.5 },
          "& .MuiCardHeader-action": { alignSelf: "center", m: 0, ml: 1 },
        }}
      />
      <CardContent
        sx={{ px: { xs: 2, sm: 2.5 }, pt: 0, "&:last-child": { pb: 2.5 } }}
      >
        {children}
      </CardContent>
    </Card>
  )
}
