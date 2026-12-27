import { Avatar } from "@mui/material"
const avatarColors = [
  ["#e5edff", "#3058be"],
  ["#ece6ff", "#6841b8"],
  ["#daf5ee", "#08715f"],
  ["#ffead9", "#a14d16"],
  ["#fbe4ef", "#aa356a"],
  ["#def2ff", "#13669c"],
] as const

export function UserAvatar({
  id,
  initials,
  src,
  size = 38,
}: {
  id: number
  initials: string
  src?: string
  size?: number
}) {
  const [bgcolor, color] =
    avatarColors[(id - 1) % avatarColors.length] ?? avatarColors[0]
  return (
    <Avatar
      aria-hidden
      src={src}
      sx={theme => ({
        width: size,
        height: size,
        fontSize: size > 44 ? "1.125rem" : "0.8125rem",
        fontWeight: 600,
        bgcolor,
        color,
        ...theme.applyStyles("dark", {
          backgroundColor: color + "66",
          color: bgcolor,
        }),
      })}
    >
      {initials}
    </Avatar>
  )
}
