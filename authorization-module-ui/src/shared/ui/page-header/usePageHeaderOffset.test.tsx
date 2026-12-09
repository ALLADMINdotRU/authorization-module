import { StrictMode } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { PageHeader } from "./PageHeader"
import { PageHeaderProvider } from "./PageHeaderContext"
import { usePageHeaderOffset } from "./usePageHeaderOffset"

const observers: ResizeObserverMock[] = []

class ResizeObserverMock implements ResizeObserver {
  observe = vi.fn<ResizeObserver["observe"]>()
  unobserve = vi.fn<ResizeObserver["unobserve"]>()
  disconnect = vi.fn<ResizeObserver["disconnect"]>()

  constructor(private readonly callback: ResizeObserverCallback) {
    observers.push(this)
  }

  notify() {
    this.callback([], this)
  }
}

const OffsetReader = ({ open }: { open: boolean }) => {
  const offset = usePageHeaderOffset(open)
  return <output aria-label="Header offset">{offset}</output>
}

const TestPage = ({
  open,
  showHeader = true,
}: {
  open: boolean
  showHeader?: boolean
}) => (
  <StrictMode>
    <PageHeaderProvider>
      {showHeader && <PageHeader title="Page" actions={null} />}
      <div data-testid="scroller" />
      <OffsetReader open={open} />
    </PageHeaderProvider>
  </StrictMode>
)

beforeEach(() => {
  observers.length = 0
  vi.stubGlobal("ResizeObserver", ResizeObserverMock)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("measures only while open, tracks scrolling and resizing, and preserves the exit position", () => {
  let bottom = 80
  const measure = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(() => new DOMRect(0, bottom - 80, 320, 80))
  const { rerender } = render(<TestPage open={false} />)

  fireEvent.scroll(window)
  fireEvent.resize(window)
  expect(measure).not.toHaveBeenCalled()
  expect(observers).toHaveLength(0)

  rerender(<TestPage open />)
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("80")
  const observer = observers[observers.length - 1]
  expect(observer.observe).toHaveBeenCalledWith(screen.getByRole("banner"))

  bottom = 30
  fireEvent.scroll(screen.getByTestId("scroller"))
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("30")

  bottom = -40
  fireEvent.scroll(window)
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("0")

  bottom = 95
  act(() => {
    observer.notify()
  })
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("95")

  bottom = 70
  fireEvent.resize(window)
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("70")

  rerender(<TestPage open={false} />)
  expect(observer.disconnect).toHaveBeenCalledOnce()
  const calls = measure.mock.calls.length
  bottom = 0
  fireEvent.scroll(window)
  fireEvent.resize(window)
  expect(measure).toHaveBeenCalledTimes(calls)
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("70")
})

it("resets the offset when the header is removed and measures a new header on remount", () => {
  let bottom = 80
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, bottom - 80, 320, 80),
  )
  const { rerender } = render(<TestPage open />)
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("80")
  const observer = observers[observers.length - 1]

  rerender(<TestPage open showHeader={false} />)
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("0")
  expect(observer.disconnect).toHaveBeenCalledOnce()

  bottom = 55
  rerender(<TestPage open />)
  expect(screen.getByLabelText("Header offset")).toHaveTextContent("55")
})
