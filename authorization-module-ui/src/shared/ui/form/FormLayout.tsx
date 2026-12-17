import type { ReactNode, SubmitEvent } from "react"
import { Box } from "@mui/material"

export const formColumns = {
  display: "grid",
  gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "280px minmax(0, 1fr)" },
  alignItems: "start",
  gap: 2.5,
}
export const formFields = {
  display: "grid",
  gridTemplateColumns: {
    xs: "minmax(0, 1fr)",
    sm: "repeat(2, minmax(0, 1fr))",
  },
  gap: 2,
}
export const FormLayout = ({
  children,
  onSubmit,
}: {
  children: ReactNode
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
}) => (
  <Box
    sx={{
      width: "100%",
      maxWidth: 1180,
      mx: "auto",
      p: { xs: 1.5, sm: 3, lg: 4 },
    }}
  >
    <Box
      component="form"
      autoComplete="off"
      onSubmit={onSubmit}
      sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}
    >
      {children}
    </Box>
  </Box>
)
