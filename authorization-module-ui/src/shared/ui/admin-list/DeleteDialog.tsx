import {
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from "@mui/material"
import { useTranslation } from "react-i18next"
import { useAppDispatch } from "../../../app/hooks"
import { getApiErrorDetail, isForbiddenError } from "../../api/baseApi"
import { showNotification } from "../../notifications"

type Props = {
  title: string
  message: string
  failure: string
  busy: boolean
  onClose: () => void
  onDelete: () => Promise<unknown>
}

export function DeleteDialog({
  title,
  message,
  failure,
  busy,
  onClose,
  onDelete,
}: Props) {
  const { t } = useTranslation()
  const dispatch = useAppDispatch()
  const confirm = async () => {
    if (busy) return
    onClose()
    try {
      await onDelete()
    } catch (error) {
      const detail = getApiErrorDetail(
        typeof error === "object" && error !== null && "data" in error
          ? error.data
          : undefined,
      )
      const status =
        typeof error === "object" && error !== null && "status" in error
          ? error.status
          : undefined
      // The API layer already reports forbidden responses and 400s with a detail.
      if (
        !isForbiddenError(error) &&
        status !== 401 &&
        !(status === 400 && detail)
      ) {
        dispatch(
          showNotification({ message: detail ?? failure, severity: "error" }),
        )
      }
    }
  }
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ overflowWrap: "anywhere" }}>
          {message}
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button color="inherit" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          color="error"
          variant="contained"
          disabled={busy}
          onClick={() => {
            void confirm()
          }}
        >
          {t("common.delete")}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
