import { expect, it } from "vitest"
import { getUserPhotoUrl } from "./getUserPhotoUrl"

const user = {
  id: 7,
  photo_updated_at: "2026-12-19T12:00:00Z",
  auth_method: "ldap",
}

it("uses the available LDAP avatar for the user card and profile", () => {
  const url = new URL(getUserPhotoUrl(user) ?? "", "http://localhost")
  expect(url.pathname).toBe("/auth/users/7/photo")
  expect(url.searchParams.get("size")).toBe("avatar")
  expect(url.searchParams.get("v")).toBe(user.photo_updated_at)
})

it("keeps the larger profile photo for local users", () => {
  const url = new URL(
    getUserPhotoUrl({ ...user, auth_method: "local" }) ?? "",
    "http://localhost",
  )
  expect(url.searchParams.get("size")).toBe("profile")
})

it("respects an explicit photo size", () => {
  const url = new URL(
    getUserPhotoUrl(user, "profile") ?? "",
    "http://localhost",
  )
  expect(url.searchParams.get("size")).toBe("profile")
})

it("does not request a photo when none is available", () => {
  expect(getUserPhotoUrl({ ...user, photo_updated_at: null })).toBeUndefined()
})
