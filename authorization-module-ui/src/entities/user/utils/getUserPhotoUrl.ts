import type { UserProfile } from "../model/types"

export const getUserPhotoUrl = (
  {
    id,
    photo_updated_at,
    auth_method,
  }: Pick<UserProfile, "id" | "photo_updated_at"> &
    Partial<Pick<UserProfile, "auth_method">>,
  size?: "avatar" | "profile",
) => {
  if (!photo_updated_at) return undefined

  const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "")
  const params = new URLSearchParams({
    size: size ?? (auth_method === "ldap" ? "avatar" : "profile"),
    v: photo_updated_at,
  })
  return `${baseUrl}/auth/users/${String(id)}/photo?${params.toString()}`
}
