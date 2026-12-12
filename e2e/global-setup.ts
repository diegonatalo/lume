import { execSync } from 'node:child_process'

const globalSetup = (): void => {
  execSync('pnpm build', { stdio: 'inherit' })
}

export default globalSetup
