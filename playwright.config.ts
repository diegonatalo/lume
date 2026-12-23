import { defineConfig } from '@playwright/test'

const CI = Boolean(process.env['CI'])

// Runs the app built in src-tauri/target/release. In CI `pnpm build` runs in an earlier step;
// locally the global setup builds it first.
export default defineConfig({
  testDir: './e2e',
  // Each test launches its own app, with its own profile and folder.
  fullyParallel: true,
  workers: CI ? 2 : 4,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? 'github' : 'list',
  timeout: 60_000,
  globalSetup: CI ? undefined : './e2e/global-setup.ts',
  use: { trace: 'retain-on-failure' }
})
