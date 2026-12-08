import { expect, test } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { frontend } from './server-setup'

const email = 'browser.driver@example.com'
const password = 'three electric journeys ahead'
const changedPassword = 'the next charge is waiting'

async function capturedLink(route: string) {
  const mailbox = process.env.EVOLT_TEST_MAILBOX
  if (!mailbox) throw new Error('Test SMTP mailbox was not initialized')
  let link: string | undefined
  await expect.poll(async () => {
    for (const name of await readdir(mailbox)) {
      if (!name.endsWith('.eml')) continue
      const message = (await readFile(join(mailbox, name), 'utf8')).replace(/=\r?\n/g, '').replaceAll('=3D', '=')
      if (!message.includes(email)) continue
      const match = message.match(new RegExp('/' + route + '#token=([a-zA-Z0-9_-]{43})'))
      if (match) {
        link = frontend + '/' + route + '#token=' + match[1]
        return true
      }
    }
    return false
  }).toBe(true)
  if (!link) throw new Error('Test verification or recovery email not received')
  return link
}

test('authentication pages fit phone, tablet and desktop widths', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [url, heading] of [['signin', 'Welcome back.'], ['signup', 'Power up your journey.'],
      ['forgot-password', 'Forgot your password?'], ['verify-email', 'Verify your email.'],
      ['reset-password', 'Reset link unavailable.']]) {
      await page.goto('/' + url)
      await expect(page.getByRole('heading', { name: heading })).toBeVisible()
      await expect(page.getByRole('img', { name: 'EVOLT', exact: true })).toHaveCount(1)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/signin')
  await page.getByLabel('Password', { exact: true }).fill('test visibility')
  await page.getByRole('button', { name: 'Show password', exact: true }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide password', exact: true }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password')
})

test('driver signs up, verifies over SMTP, saves an EV and resets a password', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/signin$/)
  await page.getByRole('link', { name: 'Sign Up', exact: true }).click()
  await page.getByLabel('Full name').fill('Browser Driver')
  await page.getByLabel('Email address').fill('bad email')
  await page.getByLabel('Password', { exact: true }).fill('weak')
  await page.getByLabel('Confirm password', { exact: true }).fill('different')
  await page.getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByText('Enter a valid email address.')).toBeVisible()
  await expect(page.getByText('Use at least 15 characters.', { exact: true })).toBeVisible()
  await expect(page.getByText('Passwords do not match.')).toBeVisible()
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password', { exact: true }).fill(password)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByRole('heading', { name: 'Verify your email.' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Resend in \d+s/ })).toBeDisabled()
  const verify = await capturedLink('verify-email')
  await page.goto(verify)
  await page.getByRole('button', { name: 'Verify Email', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Email verified.' })).toBeVisible()
  expect(page.url()).not.toContain('#token=')
  await page.getByRole('link', { name: 'Continue to Sign In' }).click()
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('incorrect')
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Email or password is incorrect.')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Remember me').check()
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Find your next charge.' })).toBeVisible()
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome, Browser.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Skip for now' })).toBeVisible()
  await page.getByLabel('Vehicle model').fill('Nexon EV')
  await page.getByLabel('Connector type').selectOption('CCS2')
  await page.getByRole('button', { name: 'Save EV Details' }).click()
  await expect(page.getByText('EV details saved.')).toBeVisible()

  const recovery = await browser.newPage()
  try {
    await recovery.goto(frontend + '/forgot-password')
    await recovery.getByLabel('Email address').fill(email)
    await recovery.getByRole('button', { name: 'Send Reset Link' }).click()
    await expect(recovery.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible()
    const reset = await capturedLink('reset-password')
    await recovery.goto(reset)
    await recovery.getByLabel('New password', { exact: true }).fill(changedPassword)
    await recovery.getByLabel('Confirm new password', { exact: true }).fill(changedPassword)
    await recovery.getByRole('button', { name: 'Reset Password' }).click()
    await expect(recovery.getByText('Password updated. Sign in with your new password.')).toBeVisible()
    await page.reload()
    await expect(page).toHaveURL(/\/signin$/)
    await recovery.goto(reset)
    await expect(recovery.getByRole('heading', { name: 'Reset link unavailable.' })).toBeVisible()
  } finally {
    await recovery.close()
  }
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(changedPassword)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your EV details' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign Out' }).click()
  await expect(page).toHaveURL(/\/signin$/)

  await page.goto('/')
  await expect(page).toHaveURL(/\/signin$/)
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(changedPassword)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Find your next charge.' })).toBeVisible()
})
