// Standalone print check for the disposable backend integration fixture only.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const input = new URL('../../../.local/synthetic-report.html', import.meta.url);
const html = await readFile(input, 'utf8');
assert.match(html, /SYNTHETIC TEST ONLY/);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
  await page.route('**/*', route => route.abort());
  await page.emulateMedia({ media: 'print' });
  await page.setContent(html);
  const body = await page.locator('body').innerText();
  for (const label of ['Patient', 'Order', 'Specimen', 'Result revision', 'Simulated verifier',
    'Simulated authorizer', 'Simulated release', 'NO CLINICAL USE']) assert.ok(body.includes(label));
  assert.deepEqual(await page.locator('td').allTextContents(), ['Synthetic parameter', '2.300', 'fixture-unit']);
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  assert.ok(pdf.toString('ascii', 0, 5) === '%PDF-');
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length, 1);
  await writeFile(new URL('./synthetic-report.pdf', input), pdf);
  console.log('Synthetic report verified and printed to one A4 PDF page.');
} finally {
  await browser.close();
}
