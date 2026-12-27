import { createTheme } from "@mui/material/styles"

export const appTheme = createTheme({
  cssVariables: { colorSchemeSelector: "class" },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: "#315ce4" },
        background: { default: "#f5f7fb", paper: "#ffffff" },
        text: { primary: "#18243a", secondary: "#596981" },
        divider: "#e2e7f0",
        success: { main: "#08794f" },
        error: { main: "#c53646" },
        action: { hover: "#f4f7fc", selected: "#eaf0ff" },
      },
    },
    dark: {
      palette: {
        primary: { main: "#99b5ff" },
        background: { default: "#101522", paper: "#192131" },
        text: { primary: "#edf2fc", secondary: "#adbcd3" },
        divider: "#303c51",
        success: { main: "#64dcb2" },
        error: { main: "#ff939e" },
        action: { hover: "#202c40", selected: "#25385d" },
      },
    },
  },
  typography: {
    fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
    fontWeightMedium: 600,
    button: { textTransform: "none", fontWeight: 600, letterSpacing: 0 },
    h4: {
      fontSize: "1.5rem",
      fontWeight: 650,
      lineHeight: 1.25,
      letterSpacing: "-0.025em",
    },
    h6: { fontSize: "1.125rem", fontWeight: 600 },
    subtitle1: { fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        html: { scrollbarGutter: "stable" },
        body: { minHeight: "100vh" },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 8 },
        sizeMedium: { minHeight: 40 },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 8 } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { borderRadius: 8 },
        notchedOutline: { borderColor: "var(--mui-palette-divider)" },
      },
    },
    MuiCard: { styleOverrides: { root: { borderRadius: 12 } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiMenu: { styleOverrides: { paper: { borderRadius: 12, marginTop: 4 } } },
    MuiMenuItem: {
      styleOverrides: { root: { fontSize: "0.875rem", minHeight: 40 } },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 16 } } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderBottomColor: "var(--mui-palette-divider)" },
        head: {
          backgroundColor: "var(--mui-palette-background-default)",
          fontWeight: 600,
          fontSize: "0.8125rem",
          color: "var(--mui-palette-text-secondary)",
        },
      },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: "none", fontWeight: 600 } },
    },
  },
})
