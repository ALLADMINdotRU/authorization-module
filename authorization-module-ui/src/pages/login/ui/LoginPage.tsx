import { useState } from "react"
import type { SubmitEvent } from "react"
import VerifiedUserRounded from "@mui/icons-material/VerifiedUserRounded"
import VisibilityOutlined from "@mui/icons-material/VisibilityOutlined"
import VisibilityOffOutlined from "@mui/icons-material/VisibilityOffOutlined"
import {
  Alert,
  Box,
  Button,
  Card,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from "@mui/material"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useAppDispatch } from "../../../app/hooks"
import { LanguageSwitcher } from "../../../shared/ui/language-switcher"
import {
  clearUser,
  setUser,
  useLazyMeQuery,
  useLoginMutation,
} from "../../../features/auth"

export const LoginPage = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const dispatch = useAppDispatch()
  const [login, { isLoading: isLoggingIn, error }] = useLoginMutation()
  const [getMe, { isFetching: isFetchingProfile }] = useLazyMeQuery()
  const isSubmitting = isLoggingIn || isFetchingProfile

  const [username, setUsername] = useState("")
  const [visible, setVisible] = useState(false)
  const [password, setPassword] = useState("")

  const handleLogin = async () => {
    try {
      await login({ username, password }).unwrap()
      dispatch(clearUser())
      const user = await getMe(undefined).unwrap()
      dispatch(setUser(user))
      await navigate("/main")
    } catch {
      // Ошибка отображается через `error` из useLoginMutation
    }
  }

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isSubmitting) {
      void handleLogin()
    }
  }

  return (
    <Stack
      component="main"
      sx={{ minHeight: "100dvh", p: { xs: 2, sm: 3 }, gap: 2 }}
    >
      <Box sx={{ alignSelf: "flex-end" }}>
        <LanguageSwitcher />
      </Box>
      <Card
        variant="outlined"
        sx={{
          width: "100%",
          maxWidth: 420,
          mx: "auto",
          my: "auto",
          p: { xs: 2.5, sm: 4.5 },
          boxShadow: "0 10px 36px rgba(21,42,99,0.06)",
          borderRadius: 4,
        }}
      >
        <Stack
          sx={{ mb: 3.5, alignItems: "center", gap: 1.5, textAlign: "center" }}
        >
          <Box
            sx={{
              display: "grid",
              placeItems: "center",
              width: 56,
              height: 56,
              borderRadius: 4,
              bgcolor: "action.selected",
            }}
          >
            <VerifiedUserRounded color="primary" sx={{ fontSize: 34 }} />
          </Box>
          <Typography variant="h4" component="h1">
            {t("login.title")}
          </Typography>
        </Stack>
        <Stack component="form" onSubmit={handleSubmit} spacing={2.5}>
          <TextField
            label={t("common.username")}
            autoComplete="username"
            value={username}
            onChange={event => {
              setUsername(event.target.value)
            }}
            required
          />
          <TextField
            label={t("common.password")}
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      edge="end"
                      aria-label={t(
                        visible
                          ? "userForm.hidePassword"
                          : "userForm.showPassword",
                      )}
                      onClick={() => {
                        setVisible(value => !value)
                      }}
                    >
                      {visible ? (
                        <VisibilityOffOutlined fontSize="small" />
                      ) : (
                        <VisibilityOutlined fontSize="small" />
                      )}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
            value={password}
            onChange={event => {
              setPassword(event.target.value)
            }}
            required
          />
          {error && (
            <Alert severity="error">{t("login.invalidCredentials")}</Alert>
          )}
          <Button
            type="submit"
            size="large"
            variant="contained"
            loading={isSubmitting}
          >
            {t("common.login")}
          </Button>
        </Stack>
      </Card>
      <Box sx={{ height: 32 }} />
    </Stack>
  )
}
