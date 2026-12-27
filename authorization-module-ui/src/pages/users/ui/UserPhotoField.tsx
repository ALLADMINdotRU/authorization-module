import PhotoCameraOutlinedIcon from "@mui/icons-material/PhotoCameraOutlined"
import PersonOutlineOutlinedIcon from "@mui/icons-material/PersonOutlineOutlined"
import { Avatar, Box, Button, Stack, Typography } from "@mui/material"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { AvatarCropDialog } from "./AvatarCropDialog"

type UserPhotoFieldProps = {
  authMethod: string
  displayName: string
  photo?: Blob
  savedPhotoUrl?: string
  canEdit: boolean
  disabled: boolean
  onChange: (photo: Blob) => void
}

export const UserPhotoField = ({
  authMethod,
  displayName,
  photo,
  savedPhotoUrl,
  canEdit,
  disabled,
  onChange,
}: UserPhotoFieldProps) => {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [selectedFile, setSelectedFile] = useState<File>()
  const [previewUrl, setPreviewUrl] = useState<string>()
  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(word => Array.from(word)[0])
    .join("")
    .toLocaleUpperCase()

  useEffect(() => {
    if (!photo) return

    const url = URL.createObjectURL(photo)
    setPreviewUrl(url)
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [photo])

  return (
    <Stack
      spacing={1.25}
      sx={{ alignItems: "center", textAlign: "center", minWidth: 0 }}
    >
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: 1.5,
          width: "100%",
          textAlign: "left",
        }}
      >
        <Avatar
          src={(canEdit ? previewUrl : undefined) ?? savedPhotoUrl}
          alt={t("userPhoto.title")}
          sx={{
            width: 60,
            height: 60,
            fontSize: "1.25rem",
            fontWeight: 600,
            bgcolor: "action.selected",
            color: "primary.main",
          }}
        >
          {initials || <PersonOutlineOutlinedIcon fontSize="large" />}
        </Avatar>
        <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {displayName.trim() || t("userForm.newUser")}
          </Typography>
          <Typography
            variant="caption"
            color="textSecondary"
            aria-label={t("userForm.authMethod")}
          >
            {authMethod === "local"
              ? t("profile.localAuth")
              : authMethod.toUpperCase()}
          </Typography>
        </Box>
      </Stack>
      {canEdit && (
        <>
          <Button
            type="button"
            fullWidth
            size="small"
            variant="outlined"
            sx={{ textTransform: "none", borderRadius: 2 }}
            startIcon={<PhotoCameraOutlinedIcon />}
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            {t(
              photo || savedPhotoUrl
                ? "userPhoto.changePhoto"
                : "userPhoto.choosePhoto",
            )}
          </Button>
          <Box
            component="input"
            ref={input}
            type="file"
            accept="image/*"
            hidden
            sx={{ display: "none" }}
            disabled={disabled}
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              if (file) setSelectedFile(file)
              event.currentTarget.value = ""
            }}
          />
        </>
      )}
      {!canEdit && (
        <Typography variant="caption" color="textSecondary">
          {t("userPhoto.fromDirectory")}
        </Typography>
      )}
      {canEdit && selectedFile && (
        <AvatarCropDialog
          file={selectedFile}
          onCancel={() => {
            setSelectedFile(undefined)
          }}
          onApply={croppedPhoto => {
            onChange(croppedPhoto)
            setSelectedFile(undefined)
          }}
        />
      )}
    </Stack>
  )
}
