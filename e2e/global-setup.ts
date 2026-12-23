import { execSync } from 'node:child_process'

const globalSetup = (): void => {
  // Another executable (the installed app) is not built here.
  if (process.env['LUME_EXE']) return
  execSync('pnpm build', { stdio: 'inherit' })
}

export default globalSetup
