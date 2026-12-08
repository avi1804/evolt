import { defineConfig } from '@playwright/test'
import { frontend } from './tests/server-setup'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  globalSetup: './tests/server-setup.ts',
  use: {
    baseURL: frontend,
    launchOptions: process.env.EVOLT_CHROMIUM_PATH ? { executablePath: process.env.EVOLT_CHROMIUM_PATH } : {},
  },
})
