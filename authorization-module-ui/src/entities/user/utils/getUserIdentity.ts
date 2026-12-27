import type { UserProfile } from "../model/types"

export const getUserIdentity = ({
  full_name,
  username,
}: Pick<UserProfile, "full_name" | "username">) => {
  const name = full_name?.trim()
  if (!name) {
    return {
      displayName: username,
      initials: Array.from(username.trim())
        .slice(0, 2)
        .join("")
        .toLocaleUpperCase(),
    }
  }

  return {
    displayName: name,
    initials: name
      .split(/\s+/)
      .slice(0, 2)
      .map(word => Array.from(word)[0])
      .join("")
      .toLocaleUpperCase(),
  }
}
