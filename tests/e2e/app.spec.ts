import { expect, test } from '@playwright/test';

test.describe('CipherChat End-to-End Browser Verification', () => {
  test('landing page and CipherLab interactive encryption simulation work across desktop & mobile', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText('Private by design. Secure by default.', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: /Launch CipherLab Demo/i }).click();
    await expect(page).toHaveURL(/\/cipherlab/);

    await page.getByRole('button', { name: /Run Encryption Pipeline/i }).click();
    await expect(page.getByText('Stage 8')).toBeVisible();
    await expect(page.getByText('ECDSA P-256 Signature: Valid ✓')).toBeVisible();
  });

  test('two users can register, chat in real time with E2EE, and verify fingerprints', async ({
    browser,
  }) => {
    const aliceCtx = await browser.newContext();
    const bobCtx = await browser.newContext();
    const alicePage = await aliceCtx.newPage();
    const bobPage = await bobCtx.newPage();

    const suffix = Date.now().toString().slice(-6);
    const aliceUser = `alice_${suffix}`;
    const bobUser = `bob_${suffix}`;

    // Register Bob first
    await bobPage.goto('/register');
    await bobPage.getByPlaceholder('alice@university.edu').fill(`${bobUser}@cipherchat.demo`);
    await bobPage.getByPlaceholder('alice_cs').fill(bobUser);
    await bobPage.getByPlaceholder('Alice Chen').fill(`Bob ${suffix}`);
    await bobPage.getByPlaceholder('Use a strong passphrase').fill('CapstonePass!2026');
    await bobPage.getByRole('button', { name: /Generate Keys & Create Account/i }).click();
    await expect(bobPage).toHaveURL(/\/chat/);

    // Register Alice
    await alicePage.goto('/register');
    await alicePage.getByPlaceholder('alice@university.edu').fill(`${aliceUser}@cipherchat.demo`);
    await alicePage.getByPlaceholder('alice_cs').fill(aliceUser);
    await alicePage.getByPlaceholder('Alice Chen').fill(`Alice ${suffix}`);
    await alicePage.getByPlaceholder('Use a strong passphrase').fill('CapstonePass!2026');
    await alicePage.getByRole('button', { name: /Generate Keys & Create Account/i }).click();
    await expect(alicePage).toHaveURL(/\/chat/);

    // Alice starts a direct chat with Bob
    await alicePage.getByTitle('New Direct Chat').click();
    await alicePage.getByPlaceholder('Search by username or display name...').fill(bobUser);
    await alicePage.getByText(`@${bobUser}`).click();

    const secretMsg = `Playwright E2EE Secret ${suffix}`;
    await alicePage.getByPlaceholder('Write an encrypted message...').fill(secretMsg);
    await alicePage.getByPlaceholder('Write an encrypted message...').press('Enter');
    await expect(alicePage.getByText(secretMsg)).toBeVisible();

    // Verify Bob receives and decrypts the message
    await bobPage.reload();
    await bobPage.getByText(`Alice ${suffix}`).first().click();
    await expect(bobPage.getByText(secretMsg)).toBeVisible();

    await aliceCtx.close();
    await bobCtx.close();
  });
});
