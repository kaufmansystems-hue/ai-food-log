interface ImportMetaEnv {
  /** Worker base URL, e.g. https://food-log.example.workers.dev */
  readonly VITE_WORKER_URL?: string
  /** Optional dev default for the shared secret; the Settings tab value wins. */
  readonly VITE_APP_SECRET?: string
  /** Only for test builds: where to look for updates. */
  readonly VITE_UPDATE_SITE?: string
  /** Only for test builds: the profile to open without signing in. */
  readonly VITE_TEST_PROFILE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare const __APP_VERSION__: string
declare const __NATIVE_VERSION__: number
