import type { ReactElement } from "react"
import { Paper, Tab, Tabs } from "@mui/material"

type Props = {
  id: string
  label: string
  value: number
  onChange: (index: number) => void
  tabs: { key: string; label: string; icon: ReactElement }[]
}

export function FormTabs({ id, label, value, onChange, tabs }: Props) {
  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, overflow: "hidden" }}>
      <Tabs
        value={value}
        aria-label={label}
        onChange={(_, index: number) => {
          onChange(index)
        }}
        sx={{ minHeight: 50, "& .MuiTabs-list": { px: { xs: 0, sm: 0.75 } } }}
      >
        {tabs.map(tab => (
          <Tab
            key={tab.key}
            id={`${id}-${tab.key}-tab`}
            aria-controls={`${id}-${tab.key}-panel`}
            label={tab.label}
            icon={tab.icon}
            iconPosition="start"
            sx={{
              minWidth: 0,
              flex: { xs: 1, sm: "0 1 auto" },
              px: { xs: 0.25, sm: 2 },
              py: 1.5,
              minHeight: 52,
              fontSize: { xs: "0.8125rem", sm: "0.875rem" },
              "& .MuiTab-icon": {
                fontSize: { xs: 17, sm: 21 },
                mr: { xs: 0.5, sm: 1 },
              },
            }}
          />
        ))}
      </Tabs>
    </Paper>
  )
}
