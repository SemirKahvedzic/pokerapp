import { expect, type Page } from '@playwright/test';

/**
 * Shared E2E helpers.
 *
 * Selectors go through accessible roles and names rather than test ids, so a
 * passing test is also evidence that the UI is reachable by a screen reader.
 */

export const TEST_PASSWORD = 'planning-poker-e2e';

/** Unique per run, so repeated runs never collide on the unique email index. */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/**
 * A unique suffix made only of letters.
 *
 * Display names appear inside the voting table, and the hidden-vote assertion
 * checks that a card face like "8" is absent from it. A digit in a generated
 * name would fail that assertion for entirely the wrong reason.
 */
export function uniqueNameSuffix(): string {
  let suffix = '';
  for (let index = 0; index < 8; index += 1) {
    suffix += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  }
  return suffix;
}

export interface TestAccount {
  name: string;
  email: string;
}

export async function registerAndSignIn(page: Page, name: string): Promise<TestAccount> {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}.${uniqueSuffix()}@example.test`;

  await page.goto('/register');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  return { name, email };
}

export async function signIn(page: Page, account: TestAccount): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
}

/**
 * Create a session and return its join code, read from the room URL.
 *
 * Auto-reveal is switched off: the journey needs to assert that the cards
 * stay hidden after the last vote and before the moderator reveals, and with
 * auto-reveal on that window does not exist. (The auto-reveal path is covered
 * by the integration suite.)
 */
export async function createSession(page: Page, name: string): Promise<string> {
  await page.goto('/sessions/new');
  await page.getByLabel('Session name').fill(name);
  await page.getByRole('switch', { name: 'Reveal automatically' }).click();
  await page.getByRole('button', { name: 'Create session' }).click();

  await page.waitForURL(/\/session\/[A-Z]{3}-[0-9]{3}/, { timeout: 30_000 });

  const code = new URL(page.url()).pathname.split('/').pop();
  expect(code).toMatch(/^[A-Z]{3}-[0-9]{3}$/);
  return code as string;
}

export async function addStory(page: Page, title: string): Promise<void> {
  await page.getByRole('tab', { name: /Stories/ }).click();

  // Only one "Add story" trigger is ever on screen; the dialog's own submit
  // shares the label, so that one is addressed through the dialog.
  await page.getByRole('button', { name: 'Add story' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('button', { name: 'Add story' }).click();

  await expect(dialog).toBeHidden();
}

/** Confirm an AlertDialog whose trigger and action share a label. */
export async function confirmDestructive(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: label, exact: true })
    .click();
}

/**
 * Click a card in the voting deck by its face value.
 *
 * `exact` matters: accessible-name matching is substring-based by default, so
 * "Estimate 5" would also match the "Estimate 55" card on a Fibonacci deck.
 */
export async function vote(page: Page, value: string): Promise<void> {
  await page
    .getByRole('radiogroup', { name: 'Estimation cards' })
    .getByRole('radio', { name: `Estimate ${value}`, exact: true })
    .click();
}
