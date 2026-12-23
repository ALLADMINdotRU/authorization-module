import PhotoCameraOutlinedIcon from "@mui/icons-material/PhotoCameraOutlined"
import PersonOutlineOutlinedIcon from "@mui/icons-material/PersonOutlineOutlined"
import { Avatar, Box, Button, Chip, Stack, Typography } from "@mui/material"
import { alpha } from "@mui/material/styles"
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
      spacing={1.5}
      sx={{ alignItems: "center", textAlign: "center", minWidth: 0 }}
    >
      <Chip
        sx={{ alignSelf: "flex-start" }}
        size="small"
        variant="outlined"
        color="primary"
        label={authMethod}
        aria-label={`${t("userForm.authMethod")}: ${authMethod}`}
      />
      <Avatar
        src={(canEdit ? previewUrl : undefined) ?? savedPhotoUrl}
        alt={t("userPhoto.title")}
        sx={theme => ({
          width: 88,
          height: 88,
          fontSize: "1.75rem",
          fontWeight: 600,
          bgcolor: alpha(theme.palette.primary.main, 0.1),
          color: "primary.main",
        })}
      >
        {initials || <PersonOutlineOutlinedIcon fontSize="large" />}
      </Avatar>
      {canEdit && (
        <>
          <Button
            type="button"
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
        <Typography variant="caption" color="text.secondary">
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
