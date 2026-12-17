const bootstrap = async () => {
  if (import.meta.env.DEV && import.meta.env.MODE === "mock") {
    const { startMocks } = await import("./mocks/browser")
    await startMocks()
  }
  await import("./renderApp")
}

void bootstrap().catch((error: unknown) => {
  console.error("Application startup failed", error)
  const root = document.getElementById("root")
  if (root)
    root.textContent =
      "Не удалось запустить приложение. Проверьте конфигурацию и журнал браузера."
})
