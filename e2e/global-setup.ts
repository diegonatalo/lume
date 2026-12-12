import { execSync } from 'node:child_process'

const globalSetup = (): void => {
  // The packaged app is built by electron-builder beforehand.
  if (process.env['LUME_PACKAGED_EXE']) return
  execSync('pnpm build', { stdio: 'inherit' })
}

export default globalSetup
