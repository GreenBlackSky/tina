import { expect, test } from '@playwright/test';
import { expectNoErrors, fakeClaude, openFresh, setKey, tap } from './helpers';

/* "Take photo" opens Tina's own camera (the page stays on screen, so Android
   can't close it while a camera app is open). Chromium's fake camera stands
   in for a real one. */

test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
  permissions: ['camera'],
});

test('a meal photo from Tina’s own camera is sent', async ({ page }) => {
  const errors = await openFresh(page);
  const calls = await fakeClaude(page, {
    title: 'Banana',
    items: [{ name: 'banana', key: 'banana', grams: 118, per100: null }],
    comment: '',
  });
  await setKey(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="photo"]');
  await expect(page.locator('#camIn')).toHaveCount(0);
  await tap(page, '[data-act="opencam"]');
  await expect(page.locator('[data-camera] video')).toBeVisible();
  await expect(page.locator('[data-act="snap"]')).toBeEnabled();
  await tap(page, '[data-act="snap"]');
  await expect(page.locator('[data-camera]')).toHaveCount(0);
  await expect(page.locator('.drop img')).toBeVisible();
  await tap(page, '[data-act="run"]');
  await expect(page.locator('#titleIn')).toHaveValue('Banana');
  const content = (
    calls[0].body.messages as Array<{ content: Array<{ type: string; source?: { data: string } }> }>
  )[0].content;
  expect(content[0].type).toBe('image');
  expect(content[0].source!.data.length).toBeGreaterThan(100);
  await expectNoErrors(errors);
});

test('Cancel closes the camera', async ({ page }) => {
  const errors = await openFresh(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="label"]');
  await tap(page, '[data-act="opencam"]');
  await expect(page.locator('[data-camera] video')).toBeVisible();
  await tap(page, '[data-act="closecam"]');
  await expect(page.locator('[data-camera]')).toHaveCount(0);
  await expect(page.locator('.drop')).toBeVisible();
  await expectNoErrors(errors);
});
