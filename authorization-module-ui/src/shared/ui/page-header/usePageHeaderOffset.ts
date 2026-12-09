import { useContext, useLayoutEffect, useState } from "react"
import { PageHeaderElementContext } from "./PageHeaderContext"

export const usePageHeaderOffset = (enabled: boolean) => {
  const header = useContext(PageHeaderElementContext)
  const [offset, setOffset] = useState(0)

  useLayoutEffect(() => {
    if (!enabled || !header) return

    let previousOffset: number | undefined
    const updateOffset = () => {
      const nextOffset = Math.max(0, header.getBoundingClientRect().bottom)
      if (nextOffset === previousOffset) return

      previousOffset = nextOffset
      setOffset(nextOffset)
    }

    updateOffset()
    const observer = new ResizeObserver(updateOffset)
    observer.observe(header)
    window.addEventListener("scroll", updateOffset, {
      capture: true,
      passive: true,
    })
    window.addEventListener("resize", updateOffset)

    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", updateOffset, true)
      window.removeEventListener("resize", updateOffset)
    }
  }, [enabled, header])

  // Preserve the position during the notification's closing animation.
  return header ? offset : 0
}
