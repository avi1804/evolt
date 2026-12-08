import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { frontend } from './server-setup'

const discoveryEmail = 'discovery.driver@example.com'
const discoveryPassword = 'three electric journeys ahead'
let driverCreated = false

async function ensureSignedInDriver(page: Page) {
  if (!driverCreated) {
    driverCreated = true
    await page.goto('/signup')
    await page.getByLabel('Full name').fill('Discovery Driver')
    await page.getByLabel('Email address').fill(discoveryEmail)
    await page.getByLabel('Password', { exact: true }).fill(discoveryPassword)
    await page.getByLabel('Confirm password', { exact: true }).fill(discoveryPassword)
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Create Account' }).click()
    await expect(page.getByRole('heading', { name: 'Verify your email.' })).toBeVisible()

    const mailbox = process.env.EVOLT_TEST_MAILBOX
    if (!mailbox) throw new Error('Test SMTP mailbox was not initialized')
    let link: string | undefined
    await expect.poll(async () => {
      for (const name of await readdir(mailbox)) {
        if (!name.endsWith('.eml')) continue
        const message = (await readFile(join(mailbox, name), 'utf8')).replace(/=\r?\n/g, '').replaceAll('=3D', '=')
        if (!message.includes(discoveryEmail)) continue
        const match = message.match(/\/verify-email#token=([a-zA-Z0-9_-]{43})/)
        if (match) {
          link = frontend + '/verify-email#token=' + match[1]
          return true
        }
      }
      return false
    }).toBe(true)
    if (!link) throw new Error('Test verification email not received')
    await page.goto(link)
    await page.getByRole('button', { name: 'Verify Email', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Email verified.' })).toBeVisible()
  }

  await page.goto('/')
  await expect(page).toHaveURL(/\/signin$/)
  await page.getByLabel('Email address').fill(discoveryEmail)
  await page.getByLabel('Password', { exact: true }).fill(discoveryPassword)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
}

test('landing and charger discovery fit seven phone and laptop widths', async ({ page }) => {
  await ensureSignedInDriver(page)
  await expect(page.getByRole('heading', { name: 'Find your next charge.' })).toBeVisible()
  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.getByRole('link', { name: 'Find chargers' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Live simulation' })).toBeVisible()
  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'List', exact: true }).click()
  const search = page.getByRole('searchbox', { name: 'Search stations' })
  await search.fill('a place which does not exist')
  await expect(page.getByText('No matching stations')).toBeVisible()
  await page.getByRole('button', { name: 'Reset filters' }).click()
  await search.fill('Kankaria')
  await expect(page.getByText('1 station', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Available now' }).click()
  await expect(page.getByText('No matching stations')).toBeVisible()
  await search.fill('SG Highway')
  const station = page.getByRole('button', { name: /SG Highway Hub/ })
  await station.click()
  await expect(page.getByRole('dialog', { name: 'SG Highway Hub' })).toBeVisible()
  await expect(page.getByRole('dialog').getByText('2 / 4')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(station).toBeFocused()
})

test('operator changes a charger and the open driver view receives its state', async ({ browser, page }) => {
  const driver = await browser.newPage()
  try {
    await ensureSignedInDriver(driver)
    await driver.goto(`${frontend}/explore`)
    await expect(driver.getByRole('status').filter({ hasText: 'Live simulation' })).toBeVisible()
    await driver.getByRole('button', { name: /SG Highway Hub Bodakdev/ }).click()
    await expect(driver.getByRole('dialog').getByText('2 / 4')).toBeVisible()

    await page.goto('/operator')
    await page.getByLabel('Operator password').fill('evolt-playwright-fixture')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Signed in to VoltGrid')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'University Chargepoint' })).toHaveCount(0)
    const control = page.getByLabel('Status for EV-001-1', { exact: true })
    await control.selectOption('charging')
    await control.locator('xpath=../..').getByRole('button', { name: 'Apply' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'EV-001-1 updated to charging.' })).toBeVisible()
    await expect(driver.getByRole('dialog').getByText('1 / 4')).toBeVisible()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Operator sign-in' })).toBeVisible()
  } finally {
    await driver.close()
  }
})

test('a disconnected feed labels results as last known and clears the available filter', async ({ page }) => {
  await ensureSignedInDriver(page)
  await page.routeWebSocket('**/api/v1/stream', socket => socket.close())
  await page.goto('/explore')
  await expect(page.getByRole('status').filter({ hasText: 'Last known data' })).toBeVisible()
  await expect(page.getByRole('button', { name: /SG Highway Hub Bodakdev Last known status/ })).toBeVisible()
  await page.getByRole('button', { name: 'Available now' }).click()
  await expect(page.getByText('Availability needs a live connection')).toBeVisible()
})
