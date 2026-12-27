import type { ReactNode, SubmitEvent } from "react"
import { Box } from "@mui/material"

export const formColumns = {
  display: "grid",
  gridTemplateColumns: {
    xs: "minmax(0, 1fr)",
    md: "minmax(245px, 30%) minmax(0, 1fr)",
  },
  alignItems: "start",
  gap: { xs: 1.5, sm: 2 },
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
  noValidate,
}: {
  children: ReactNode
  noValidate?: boolean
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
}) => (
  <Box
    sx={{
      width: "100%",
      maxWidth: 1180,
      mx: "auto",
      p: { xs: 1.5, sm: 3, lg: 3.5 },
    }}
  >
    <Box
      component="form"
      autoComplete="off"
      noValidate={noValidate}
      onSubmit={onSubmit}
      sx={{ display: "flex", flexDirection: "column", gap: { xs: 1.5, sm: 2 } }}
    >
      {children}
    </Box>
  </Box>
)
