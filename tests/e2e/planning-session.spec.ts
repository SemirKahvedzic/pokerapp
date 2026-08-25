import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  addStory,
  confirmDestructive,
  createSession,
  registerAndSignIn,
  uniqueNameSuffix,
  uniqueSuffix,
  vote,
  type TestAccount,
} from './helpers';

/**
 * The whole product, in two browsers.
 *
 * This is the acceptance test: a Scrum Master and a developer run a real
 * planning session from opposite sides, and the assertion that matters most
 * is the negative one - that the developer's browser never contains the
 * moderator's card before the reveal.
 *
 * Serial mode is deliberate. These steps are one journey: step 5 has no
 * meaning without step 4. Serial tells Playwright that, so a failure skips
 * the rest instead of restarting the worker and reporting eleven confusing
 * downstream failures.
 */
test.describe.configure({ mode: 'serial' });

test.describe('a planning session, end to end', () => {
  let moderatorContext: BrowserContext;
  let developerContext: BrowserContext;
  let moderator: Page;
  let developer: Page;
  let developerAccount: TestAccount;
  let sessionCode: string;

  test.beforeAll(async ({ browser }) => {
    moderatorContext = await browser.newContext();
    developerContext = await browser.newContext();
    moderator = await moderatorContext.newPage();
    developer = await developerContext.newPage();
  });

  test.afterAll(async () => {
    await moderatorContext?.close();
    await developerContext?.close();
  });

  test('1. the Scrum Master signs up and creates a team', async () => {
    await registerAndSignIn(moderator, `Scrum Master ${uniqueNameSuffix()}`);

    await expect(
      moderator.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }),
    ).toBeVisible();

    await moderator.goto('/teams');

    const teamName = `Product Engineering ${uniqueSuffix()}`;
    await moderator.getByRole('button', { name: 'New team' }).click();
    await moderator.getByRole('dialog').getByLabel('Team name').fill(teamName);
    await moderator
      .getByRole('dialog')
      .getByRole('button', { name: 'Create team' })
      .click();

    await expect(moderator.getByText(teamName)).toBeVisible();
  });

  test('2. creates a session with two stories and starts it', async () => {
    sessionCode = await createSession(moderator, `Sprint 42 Planning ${uniqueSuffix()}`);

    await addStory(moderator, 'Implement password reset flow');
    await addStory(moderator, 'Add payment validation');

    await moderator.getByRole('button', { name: 'Start session' }).click();

    await expect(
      moderator.getByRole('heading', { name: 'Implement password reset flow' }),
    ).toBeVisible();
  });

  test('3. a developer joins through the invite link', async () => {
    developerAccount = await registerAndSignIn(
      developer,
      `Developer ${uniqueNameSuffix()}`,
    );

    await developer.goto(`/join/${sessionCode}`);
    await developer.getByRole('button', { name: 'Join session' }).click();

    await developer.waitForURL(new RegExp(`/session/${sessionCode}`), {
      timeout: 30_000,
    });
    await expect(
      developer.getByRole('heading', { name: 'Implement password reset flow' }),
    ).toBeVisible();

    // The moderator's room learns about the arrival over SSE, without a reload.
    await expect(moderator.getByText(developerAccount.name).first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test('4. votes stay hidden until the moderator reveals them', async () => {
    const table = moderator.getByRole('region', { name: 'Voting table' });

    await vote(developer, '8');
    await expect(developer.getByText('Vote submitted', { exact: true })).toBeVisible();

    // The moderator sees that a vote arrived...
    await expect(moderator.getByText(/1 of \d+ participants? voted/)).toBeVisible({
      timeout: 20_000,
    });

    // The developer's card is face down...
    await expect(table).toContainText('Vote submitted, not yet revealed');
    // ...and its value is nowhere in the table. Scoped to the table on
    // purpose: the moderator's own deck legitimately shows a card reading "8".
    await expect(table).not.toContainText('8');
    // Nor are the statistics present - an average plus a count would give it away.
    await expect(moderator.getByRole('region', { name: 'Round results' })).toBeHidden();

    await vote(moderator, '5');
    await expect(moderator.getByText('Everyone has voted')).toBeVisible({
      timeout: 20_000,
    });

    // Everyone having voted is not the same as everyone seeing: both cards
    // are face down, and neither value is present.
    const developerTable = developer.getByRole('region', { name: 'Voting table' });
    await expect(developerTable).not.toContainText('5');
    await expect(developerTable).not.toContainText('8');
    await expect(developer.getByRole('region', { name: 'Round results' })).toBeHidden();
  });

  test('5. revealing shows both values to both people', async () => {
    await moderator.getByRole('button', { name: 'Reveal votes' }).click();

    for (const page of [moderator, developer]) {
      const results = page.getByRole('region', { name: 'Round results' });
      await expect(results).toBeVisible({ timeout: 20_000 });
      // Votes of 5 and 8: average 6.5, and no agreement.
      await expect(results).toContainText('6.5');
      await expect(results).toContainText('No consensus');
    }
  });

  test('6. the moderator agrees a final estimate', async () => {
    await moderator
      .getByRole('region', { name: 'Agree an estimate' })
      .getByRole('button', { name: /Set estimate to/ })
      .click();

    await expect(moderator.getByText(/Estimated at \d+/)).toBeVisible({
      timeout: 20_000,
    });
    // And the developer's room reflects it without a reload.
    await expect(developer.getByText(/Estimated at \d+/)).toBeVisible({
      timeout: 20_000,
    });
  });

  test('7. moving to the next story resets the table', async () => {
    // exact: accessible-name matching is substring-based, so 'Next story'
    // would also match the navigation chevron's 'Go to next story'.
    await moderator.getByRole('button', { name: 'Next story', exact: true }).click();

    for (const page of [moderator, developer]) {
      await expect(
        page.getByRole('heading', { name: 'Add payment validation' }),
      ).toBeVisible({
        timeout: 20_000,
      });
    }

    await expect(moderator.getByText(/0 of \d+ participants? voted/)).toBeVisible();
  });

  test('8. a re-vote keeps the first round in the history', async () => {
    await vote(moderator, '3');
    await vote(developer, '13');
    await moderator.getByRole('button', { name: 'Reveal votes' }).click();
    await expect(moderator.getByRole('region', { name: 'Round results' })).toBeVisible({
      timeout: 20_000,
    });

    await moderator
      .getByRole('region', { name: 'Agree an estimate' })
      .getByRole('button', { name: 'Re-vote' })
      .click();

    await expect(moderator.getByText('Previous rounds')).toBeVisible({ timeout: 20_000 });
    await expect(moderator.getByText(/0 of \d+ participants? voted/)).toBeVisible();

    // Round two: the team converges.
    await vote(moderator, '5');
    await vote(developer, '5');
    await moderator.getByRole('button', { name: 'Reveal votes' }).click();

    const results = moderator.getByRole('region', { name: 'Round results' });
    await expect(results).toContainText('Consensus reached', { timeout: 20_000 });

    await moderator
      .getByRole('region', { name: 'Agree an estimate' })
      .getByRole('button', { name: 'Set estimate to 5' })
      .click();
    await expect(moderator.getByText(/Estimated at 5/)).toBeVisible({ timeout: 20_000 });
  });

  test('9. finishing the session produces a summary', async () => {
    await confirmDestructive(moderator, 'Finish session');

    // Wait for the room to acknowledge completion before navigating. Going
    // straight to the summary races the request that finishes the session -
    // fast enough to pass locally, not on CI.
    await expect(moderator.getByRole('link', { name: 'View the summary' })).toBeVisible({
      timeout: 20_000,
    });

    await moderator.goto(`/session/${sessionCode}/summary`);

    await expect(
      moderator.getByRole('heading', { name: 'Planning session complete' }),
    ).toBeVisible({ timeout: 20_000 });

    await expect(moderator.getByText('Implement password reset flow')).toBeVisible();
    await expect(moderator.getByText('Add payment validation')).toBeVisible();
    // Both stories were estimated, and one of the two rounds was unanimous.
    await expect(moderator.getByText('Estimated').first()).toBeVisible();
  });

  test('10. the finished session appears in history', async () => {
    await moderator.goto('/history');
    await expect(moderator.getByText(/Sprint 42 Planning/).first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test('11. the export downloads a CSV of the results', async () => {
    await moderator.goto(`/session/${sessionCode}/summary`);

    const [download] = await Promise.all([
      moderator.waitForEvent('download'),
      moderator.getByRole('link', { name: 'CSV' }).click(),
    ]);

    expect(download.suggestedFilename()).toBe(`${sessionCode}-results.csv`);
  });
});

test.describe('access control in the browser', () => {
  test('an anonymous visitor is sent to sign in', async ({ page }) => {
    await page.goto('/dashboard');
    await page.waitForURL(/\/login/);
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('a signed-in outsider cannot open a session they never joined', async ({
    browser,
  }) => {
    const ownerContext = await browser.newContext();
    const owner = await ownerContext.newPage();
    await registerAndSignIn(owner, `Owner ${uniqueNameSuffix()}`);
    const code = await createSession(owner, `Private session ${uniqueSuffix()}`);

    const outsiderContext = await browser.newContext();
    const outsider = await outsiderContext.newPage();
    await registerAndSignIn(outsider, `Outsider ${uniqueNameSuffix()}`);

    await outsider.goto(`/session/${code}`);
    // Sent to the join screen rather than dropped into the room.
    await outsider.waitForURL(new RegExp(`/join/${code}`));
    await expect(outsider.getByRole('button', { name: 'Join session' })).toBeVisible();

    await ownerContext.close();
    await outsiderContext.close();
  });
});
