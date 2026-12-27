import { Box, Typography } from "@mui/material"
import { useContext } from "react"
import type { ReactNode } from "react"
import { PageHeaderRefContext } from "./PageHeaderContext"

type PageHeaderProps = {
  title: string
  leadingAction?: ReactNode
  actions: ReactNode
}

export const PageHeader = ({
  title,
  leadingAction,
  actions,
}: PageHeaderProps) => {
  const headerRef = useContext(PageHeaderRefContext)

  return (
    <Box
      component="header"
      ref={headerRef}
      sx={{
        position: "sticky",
        top: 0,
        zIndex: theme => theme.zIndex.appBar,
        display: "flex",
        alignItems: "center",
        gap: { xs: 1, sm: 2 },
        px: { xs: 1.5, sm: 3, lg: 3.5 },
        py: 1,
        minHeight: { xs: 60, sm: 72 },
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    >
      {leadingAction}
      <Typography
        variant="h4"
        component="h1"
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: { xs: "1.125rem", sm: "1.375rem", lg: "1.5rem" },
          overflowWrap: "anywhere",
        }}
      >
        {title}
      </Typography>
      <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
        {actions}
      </Box>
    </Box>
  )
}
