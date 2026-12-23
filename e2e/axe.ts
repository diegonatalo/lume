import { readFileSync } from 'node:fs'
import type { AxeResults } from 'axe-core'
import { expect, type Page } from '@playwright/test'

// Adapted from standard-kit/templates/e2e/axe.ts. `@axe-core/playwright` opens a
// new page to merge frame results, which WebView2 does not support, so axe-core
// is injected and run in the window itself (page.evaluate is not subject to the CSP).
const AXE_SOURCE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

// WCAG 2.1 A and AA. axe's best practices stay out.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

type Options = {
  /** Selectors left out. Only for false positives, each with a comment saying why. */
  exclude?: string[]
}

export const expectNoA11yViolations = async (
  page: Page,
  { exclude = [] }: Options = {}
): Promise<void> => {
  await settle(page)
  await page.evaluate(AXE_SOURCE)
  const { violations } = await page.evaluate(
    ([tags, excluded]) => {
      const axe = (globalThis as unknown as { axe: typeof import('axe-core') }).axe
      return axe.run({ exclude: excluded.map((selector) => [selector]) } as never, {
        runOnly: { type: 'tag', values: tags }
      }) as Promise<AxeResults>
    },
    [TAGS, exclude] as const
  )
  const found = violations.flatMap((violation) =>
    violation.nodes.map((node) => {
      const checks = [...node.any, ...node.all, ...node.none]
      const reason = checks.length === 1 ? ` (${checks[0].message})` : ''
      return `${violation.id} (${violation.impact}) em ${node.target.join(' ')}: ${violation.help}${reason} — ${violation.helpUrl}`
    })
  )
  expect(found, `violações de acessibilidade em ${page.url()}`).toEqual([])
}

/** The window never scrolls sideways (WCAG 1.4.10). */
export const expectNoHorizontalScroll = async (page: Page): Promise<void> => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }))
  expect(scrollWidth, `rolagem horizontal com ${clientWidth} px`).toBeLessThanOrEqual(clientWidth)
}

/** Mouse away from buttons and entry animations finished before measuring. */
const settle = async (page: Page): Promise<void> => {
  await page.mouse.move(0, 0)
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations !== Infinity) animation.finish()
    }
  })
}
