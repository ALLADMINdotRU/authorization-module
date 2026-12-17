import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Alert, CssBaseline, ThemeProvider } from "@mui/material"
import { Provider } from "react-redux"
import { RouterProvider } from "react-router-dom"
import "./app/i18n"
import { router } from "./app/router"
import { store } from "./app/store"
import { appTheme } from "./app/theme"
import { NotificationSnackbar } from "./shared/notifications"
import { PageHeaderProvider } from "./shared/ui/page-header"
import "./main.css"
const container = document.getElementById("root")

if (container) {
  const root = createRoot(container)

  root.render(
    <StrictMode>
      <ThemeProvider theme={appTheme} defaultMode="light" noSsr>
        <CssBaseline />
        {import.meta.env.DEV && import.meta.env.MODE === "mock" && (
          <Alert severity="info" sx={{ borderRadius: 0 }}>
            Mock API:{" "}
            {import.meta.env.VITE_MOCK_RESOURCES ??
              "auth,users,groups,roles,permissions,ldap-servers"}
            . Остальные разделы используют настоящий API.
          </Alert>
        )}
        <Provider store={store}>
          <PageHeaderProvider>
            <RouterProvider router={router} />
            <NotificationSnackbar />
          </PageHeaderProvider>
        </Provider>
      </ThemeProvider>
    </StrictMode>,
  )
} else {
  throw new Error(
    "Root element with ID 'root' was not found in the document. Ensure there is a corresponding HTML element with the ID 'root' in your HTML file.",
  )
}
