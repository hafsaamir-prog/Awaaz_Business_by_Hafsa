import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OTP_FILE = path.join(os.tmpdir(), 'awaaz-e2e-otp.json');
const uniq = String(Date.now()).slice(-7);
const OWNER = `0300${uniq}`;
const CUSTOMER = `0301${uniq}`;

async function tapDigits(page, testid, digits) {
  for (const d of digits) await page.getByTestId(`${testid}-display`).locator('xpath=following-sibling::div').getByRole('button', { name: d, exact: true }).click();
}

async function login(page, phone, { customer = false } = {}) {
  await page.goto('/');
  if (customer) await page.getByTestId('role-toggle').click();
  await tapDigits(page, 'phone', phone);
  await page.getByTestId('send-code').click();
  await expect(page.getByTestId('code-display')).toBeVisible();
  const { code } = JSON.parse(fs.readFileSync(OTP_FILE, 'utf8')); // OTP is "delivered" to a file in tests only
  await tapDigits(page, 'code', code);
  await page.getByTestId('verify').click();
}

// "Speak": the fake microphone produces real audio; the mock transcript stands in for the speech models.
async function speak(page, transcript) {
  await page.evaluate((t) => localStorage.setItem('awaaz.mockTranscript', t), transcript);
  await page.getByTestId('mic').click();
  await page.waitForTimeout(700);
  await page.getByTestId('mic').click();
}

test('owner speaks an invoice, confirms, customer sees it in real time', async ({ page, browser }) => {
  // --- owner onboarding: language in native script + spoken business name
  await login(page, OWNER);
  await expect(page).toHaveURL(/onboarding/);
  await page.getByTestId('lang-pa').click();
  await page.getByTestId('mic').click(); await page.waitForTimeout(700); await page.getByTestId('mic').click();
  await expect(page).toHaveURL(/owner/);
  await expect(page.getByText('Riaz Traders')).toBeVisible();

  // --- add a customer by voice (customer phone = the customer's login)
  await speak(page, `Add a new customer, Ahmed, phone number ${CUSTOMER}`);
  await expect(page.getByTestId('command-card')).toHaveAttribute('data-status', 'ready');
  await page.getByTestId('confirm').click();
  await expect(page.getByTestId('command-card')).toHaveAttribute('data-status', 'done');

  // customer opens their portal BEFORE the invoice exists, so we can watch the live notification arrive
  const customerCtx = await browser.newContext({ permissions: [] });
  const cpage = await customerCtx.newPage();
  await login(cpage, CUSTOMER, { customer: true });
  await expect(cpage).toHaveURL(/customer/);

  // --- the invoice: nothing happens until Confirm
  await speak(page, 'Send an invoice of Rs. 12,000 to Mr. Ahmed for the sewing machine he bought.');
  const card = page.getByTestId('command-card');
  await expect(card).toHaveAttribute('data-status', 'ready');
  await expect(card).toContainText('12,000');             // number shown on the confirm card
  await expect(page.getByTestId('today-sales')).toContainText('Rs. 0');   // not executed yet
  await page.getByTestId('confirm').click();
  await expect(card).toHaveAttribute('data-status', 'done');
  await expect(card).toContainText('INV-0001');
  await expect(page.getByTestId('today-sales')).toContainText('12,000');  // dashboard refreshed by the event

  // --- customer: real-time toast, then the invoice is listed
  await expect(cpage.getByTestId('toast')).toBeVisible({ timeout: 15_000 });
  await cpage.getByTestId('tab-invoices').click();
  await expect(cpage.getByTestId('invoices-row')).toContainText('INV-0001');
  await expect(cpage.getByTestId('invoices-row')).toContainText('Riaz Traders');
  await customerCtx.close();
});
