import { createContext, useState } from "react"
import type { ReactNode, RefCallback } from "react"

export const PageHeaderElementContext = createContext<HTMLElement | null>(null)
export const PageHeaderRefContext = createContext<
  RefCallback<HTMLElement> | undefined
>(undefined)

export const PageHeaderProvider = ({ children }: { children: ReactNode }) => {
  const [header, setHeader] = useState<HTMLElement | null>(null)

  return (
    <PageHeaderRefContext.Provider value={setHeader}>
      <PageHeaderElementContext.Provider value={header}>
        {children}
      </PageHeaderElementContext.Provider>
    </PageHeaderRefContext.Provider>
  )
}
