import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  expectNoErrors,
  fakeClaude,
  OLD_STORAGE_KEY,
  openFresh,
  openWith,
  openWithOldNames,
  openWithRememberedAccount,
  PIXEL_PNG,
  saved,
  setKey,
  tap,
} from './helpers';

/* Every screen draws; logging by search, text, photo and label works end to
   end (with Claude's answers faked, so no key or money is needed). */

const SAMPLE = './sample-backup.json';
const TABS = ['today', 'meals', 'add', 'week', 'settings'];

test('every screen draws, empty and with data', async ({ page }) => {
  let errors = await openFresh(page);
  for (const tab of TABS) {
    await tap(page, `[data-tab="${tab}"]`);
    await expect(page.locator('#main')).not.toBeEmpty();
  }
  await expectNoErrors(errors);
  errors = await openWith(page, SAMPLE);
  for (const tab of TABS) {
    await tap(page, `[data-tab="${tab}"]`);
    await expect(page.locator('#main')).not.toBeEmpty();
  }
  await expectNoErrors(errors);
});

test('log a food from search', async ({ page }) => {
  const errors = await openFresh(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="search"]');
  await page.locator('#searchBox').fill('banana');
  await tap(page, '[data-act="pick"]');
  await expect(page.locator('.review')).toBeVisible();
  await page.locator('#g0').fill('118');
  await expect(page.locator('#totK')).toHaveText('105 kcal');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.rs')).toContainText('105 of 2,000 eaten');
  await expectNoErrors(errors);
});

test('amounts in spoons: typed as tablespoons, saved as grams', async ({ page }) => {
  const errors = await openFresh(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="search"]');
  await page.locator('#searchBox').fill('peanut butter');
  await tap(page, '[data-act="pick"]');
  await page.locator('[data-unit="0"]').selectOption('tbsp');
  await expect(page.locator('#g0')).toHaveValue('6.3');
  await page.locator('#g0').fill('2');
  await expect(page.locator('#v0')).toContainText('· 32 g');
  await tap(page, '[data-act="commit"]');
  const days = Object.values((await saved(page)).days) as Array<{
    entries: Array<{ items: Array<{ grams: number; unit?: string }> }>;
  }>;
  expect(days[0].entries[0].items[0]).toMatchObject({ grams: 32, unit: 'tbsp' });

  /* next time, Search shows it before anything is typed */
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="search"]');
  await expect(page.locator('[data-recent] button')).toHaveCount(1);
  await expect(page.locator('[data-recent]')).toContainText('Peanut butter');
  await expect(page.locator('[data-recent]')).toContainText('Today');
  await tap(page, '[data-recent] [data-act="pick"]');
  await expect(page.locator('.review')).toBeVisible();
  await expectNoErrors(errors);
});

test('signed out with no key, estimates explain how to turn them on', async ({ page }) => {
  const errors = await openFresh(page);
  await tap(page, '[data-tab="add"]');
  await expect(page.locator('.banner').first()).toContainText('Gemini once you sign in');
  await tap(page, '[data-mode="text"]');
  await page.locator('#textIn').fill('two eggs');
  await expect(page.locator('[data-act="run"]')).toBeDisabled();

  /* Gemini is the default; choosing Claude without a key asks for one */
  await tap(page, '[data-tab="settings"]');
  await expect(page.locator('[data-provider="gemini"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-gemini-status]')).toContainText('Sign in with Google');
  await page.locator('#geminiModel').selectOption('gemini-3.8-flash');
  await tap(page, '[data-provider="claude"]');
  await tap(page, '[data-tab="add"]');
  await expect(page.locator('.banner').first()).toContainText('Claude API key');
  expect(
    await page.evaluate(() => [
      localStorage.getItem('tina.ai-provider'),
      localStorage.getItem('tina.gemini-model'),
    ]),
  ).toEqual(['claude', 'gemini-3.8-flash']);
  await expectNoErrors(errors);
});

test('a text estimate: matched foods and an estimate, then saved', async ({ page }) => {
  const errors = await openFresh(page);
  const calls = await fakeClaude(page, {
    title: 'Eggs on toast',
    items: [
      { name: 'fried egg', key: 'egg_fried', grams: 100, per100: null },
      { name: 'ajvar', key: null, grams: 30, per100: { kcal: 80, p: 1, c: 8, f: 5 } },
    ],
    comment: 'Ajvar amount is a guess.',
  });
  await setKey(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="text"]');
  await page.locator('#textIn').fill('two fried eggs with ajvar');
  await tap(page, '[data-act="run"]');
  await expect(page.locator('#titleIn')).toHaveValue('Eggs on toast');
  await expect(page.locator('.item .nm').first()).toContainText('Egg, fried');
  await expect(page.locator('.badge.est')).toHaveText('estimate');
  await expect(page.locator('.comment')).toHaveText('Ajvar amount is a guess.');

  expect(calls).toHaveLength(1);
  expect(calls[0].headers['anthropic-dangerous-direct-browser-access']).toBe('true');
  expect(calls[0].headers['x-api-key']).toBe('sk-ant-test-0000000000');
  expect(calls[0].body.model).toBe('claude-sonnet-5-5');
  // the food table goes as bare keys, without names
  const prompt = JSON.stringify(calls[0].body.messages);
  expect(prompt).toContain('\\negg_fried\\n');
  expect(prompt).not.toContain('Egg, fried');

  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow')).toHaveCount(1);
  await expectNoErrors(errors);
});

test('a label photo becomes one of my foods', async ({ page }) => {
  const errors = await openFresh(page);
  const calls = await fakeClaude(page, {
    name: 'Protein yogurt',
    servingGrams: 150,
    per100: { kcal: 60, p: 10, c: 4, f: 0.2 },
    comment: '',
  });
  await setKey(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="label"]');
  await page
    .locator('#galIn')
    .setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: PIXEL_PNG });
  await expect(page.locator('.drop img')).toBeVisible();
  await tap(page, '[data-act="run"]');
  await expect(page.locator('#g0')).toHaveValue('150');
  const content = (calls[0].body.messages as Array<{ content: Array<{ type: string }> }>)[0]
    .content;
  expect(content[0].type).toBe('image');
  await tap(page, '[data-act="commit"]');
  const foods = (await saved(page)).foods as Record<string, { name: string }>;
  expect(Object.values(foods).map((food) => food.name)).toEqual(['Protein yogurt']);
  await expectNoErrors(errors);
});

test('a refused key says so', async ({ page }) => {
  const errors = await openFresh(page);
  await fakeClaude(page, null, 401);
  await setKey(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="text"]');
  await page.locator('#textIn').fill('a banana');
  await tap(page, '[data-act="run"]');
  await expect(page.locator('.err')).toContainText('API key was refused');
  await expectNoErrors(errors);
});

test('the AI log keeps each estimate with what was saved, and saves as a file', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await fakeClaude(page, {
    title: 'Eggs',
    items: [{ name: 'fried egg', key: 'egg_fried', grams: 100, per100: null }],
    comment: '',
  });
  await setKey(page);
  await tap(page, '[data-act="ailog"][data-on="1"]');
  expect(await page.evaluate(() => localStorage.getItem('tina.ai-log'))).toBe('1');

  /* one estimate, its grams changed, then saved */
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="text"]');
  await page.locator('#textIn').fill('two fried eggs');
  await tap(page, '[data-act="run"]');
  await page.locator('#g0').fill('120');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow')).toHaveCount(1);

  /* a second one, closed without saving */
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="text"]');
  await page.locator('#textIn').fill('an egg');
  await tap(page, '[data-act="run"]');
  await tap(page, '[data-act="canceldraft"]');

  await tap(page, '[data-tab="settings"]');
  await expect(page.locator('[data-ailog-count]')).toHaveText('2 estimates logged.');
  const download = page.waitForEvent('download');
  await tap(page, '[data-act="saveailog"]');
  const file = await (await download).path();
  const log = JSON.parse(readFileSync(file, 'utf8')) as {
    format: string;
    records: Array<{
      ai: string;
      kind: string;
      text: string;
      reply: { title: string };
      proposed: Array<{ grams: number }>;
      outcome: { action: string; items?: Array<{ grams: number }> };
    }>;
  };
  expect(log.format).toBe('ai-log');
  expect(log.records).toHaveLength(2);
  const [first, second] = log.records;
  expect(first.ai).toContain('claude-sonnet-5-5');
  expect(first.text).toBe('two fried eggs');
  expect(first.reply.title).toBe('Eggs');
  expect(first.proposed[0].grams).toBe(100);
  expect(first.outcome.action).toBe('saved');
  expect(first.outcome.items![0].grams).toBe(120);
  expect(second.outcome.action).toBe('discarded');

  /* never in the app's own data (backups, sync) */
  expect(JSON.stringify(await saved(page))).not.toContain('two fried eggs');
  await tap(page, '[data-act="clearailog"]');
  await tap(page, '[data-act="clearailog"]');
  await expect(page.locator('[data-ailog-count]')).toHaveCount(0);
  await expectNoErrors(errors);
});

test('a barcode finds a product, which is then kept in my foods', async ({ page }) => {
  const errors = await openFresh(page);
  const lookups: string[] = [];
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', async (route) => {
    const url = route.request().url();
    lookups.push(url);
    const known = url.includes('/5901234123457.json');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(
        known
          ? {
              status: 1,
              product: {
                product_name: 'Skyr',
                brands: 'Dairy Co, Other',
                serving_quantity: 150,
                nutriments: {
                  energy_100g: 263.6, // kJ only: 63 kcal
                  proteins_100g: 11,
                  carbohydrates_100g: 4,
                  fat_100g: 0.2,
                },
              },
            }
          : { status: 0, status_verbose: 'product not found' },
      ),
    });
  });
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="barcode"]');

  /* not a barcode, then an unknown one */
  await page.locator('#barcodeIn').fill('12345');
  await tap(page, '[data-act="lookup"]');
  await expect(page.locator('.err')).toContainText('doesn’t look like a barcode');
  await page.locator('#barcodeIn').fill('4006381333931');
  await tap(page, '[data-act="lookup"]');
  await expect(page.locator('.err')).toContainText('isn’t in Open Food Facts');

  /* a known one opens for review with its serving, and is saved to my foods */
  await page.locator('#barcodeIn').fill('5901234123457');
  await tap(page, '[data-act="lookup"]');
  await expect(page.locator('#titleIn')).toHaveValue('Skyr, Dairy Co');
  await expect(page.locator('#g0')).toHaveValue('150');
  await expect(page.locator('.item .badge')).toHaveText('barcode');
  await expect(page.locator('#v0')).toContainText('95 kcal');
  await tap(page, '[data-act="commit"]');
  const foods = Object.values((await saved(page)).foods) as Array<Record<string, unknown>>;
  expect(foods).toHaveLength(1);
  expect(foods[0]).toMatchObject({ name: 'Skyr, Dairy Co', from: 'off', ref: '5901234123457' });

  /* the second time it comes from my foods, without asking the internet */
  expect(lookups).toHaveLength(2);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="barcode"]');
  await page.locator('#barcodeIn').fill('5901234123457');
  await tap(page, '[data-act="lookup"]');
  await expect(page.locator('.item .badge')).toHaveText('mine');

  /* "+ Add food" has the tab too; with two foods the name becomes the meal's */
  await expect(page.locator('#titleIn')).toHaveValue('Skyr, Dairy Co');
  await tap(page, '[data-act="openadd"]');
  await tap(page, '[data-act="addmode"][data-mode="barcode"]');
  await page.locator('[data-barcode-panel] #barcodeIn').fill('5901234123457');
  await tap(page, '[data-act="lookup"]');
  await expect(page.locator('.item .badge')).toHaveCount(2);
  await expect(page.locator('[data-act="openadd"]')).toBeVisible();
  await expect(page.locator('#titleIn')).toHaveValue(/^(Breakfast|Lunch|Dinner|Snack)$/);
  await tap(page, '[data-act="setmeal"][data-meal="breakfast"]');
  await expect(page.locator('#titleIn')).toHaveValue('Breakfast');
  /* a name typed by hand stays */
  await page.locator('#titleIn').fill('Skyr twice');
  await tap(page, '[data-act="setmeal"][data-meal="lunch"]');
  await expect(page.locator('#titleIn')).toHaveValue('Skyr twice');
  expect(lookups).toHaveLength(2);
  await expectNoErrors(errors);
});

test('change food: an estimate becomes the scanned product, keeping its grams', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await fakeClaude(page, {
    title: 'Toast',
    items: [
      { name: 'peanut butter', key: null, grams: 32, per100: { kcal: 588, p: 25, c: 20, f: 50 } },
    ],
    comment: '',
  });
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        status: 1,
        product: {
          product_name: 'Crunchy peanut butter',
          nutriments: {
            'energy-kcal_100g': 610,
            proteins_100g: 26,
            carbohydrates_100g: 12,
            fat_100g: 50,
          },
        },
      }),
    }),
  );
  await setKey(page);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-mode="text"]');
  await page.locator('#textIn').fill('toast with peanut butter');
  await tap(page, '[data-act="run"]');
  await expect(page.locator('.badge.est')).toHaveText('estimate');

  await tap(page, '[data-act="swap"]');
  await tap(page, '[data-act="swapmode"][data-mode="barcode"]');
  await page.locator('#barcodeIn').fill('5901234123457');
  await tap(page, '[data-act="lookup"]');
  await expect(page.locator('.item .nm')).toContainText('Crunchy peanut butter');
  await expect(page.locator('.item .badge')).toHaveText('barcode');
  await expect(page.locator('#g0')).toHaveValue('32');
  await expect(page.locator('#v0')).toContainText('195 kcal');
  await expect(page.locator('[data-barcode-panel]')).toHaveCount(0);
  await expectNoErrors(errors);
});

test('saved meals: log, edit the entry, delete with two taps', async ({ page }) => {
  const errors = await openWith(page, SAMPLE);
  await tap(page, '[data-tab="meals"]');
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="logmeal"]');
  await tap(page, '[data-act="scale"][data-f="0.5"]');
  await expect(page.locator('#g0')).toHaveValue('75');
  await tap(page, '[data-act="setmeal"][data-meal="lunch"]');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow')).toHaveCount(1);

  /* Today groups the day by meal, each with its total */
  await tap(page, '[data-tab="meals"]');
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="logmeal"]');
  await tap(page, '[data-act="setmeal"][data-meal="breakfast"]');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('[data-group]')).toHaveCount(2);
  await expect(page.locator('[data-group]').first()).toHaveAttribute('data-group', 'breakfast');
  await page.locator('[data-group="breakfast"] .erow summary').tap();
  await tap(page, '[data-group="breakfast"] [data-act="delentry"]');
  await tap(page, '[data-group="breakfast"] [data-act="delentry"]');
  await expect(page.locator('[data-group]')).toHaveCount(1);

  /* "+ Add to this" adds a food to the same entry */
  await page.locator('.erow summary').tap();
  await tap(page, '[data-act="addtoentry"]');
  await expect(page.locator('#searchBox')).toBeVisible();
  await page.locator('#searchBox').fill('banana');
  await tap(page, '[data-act="pick"]');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow')).toHaveCount(1);
  await page.locator('.erow summary').tap();
  await expect(page.locator('.erow .items')).toContainText('Banana');

  await tap(page, '[data-act="editentry"]');
  await page.locator('#titleIn').fill('Half bowl');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow .en b')).toHaveText('Half bowl');

  await page.locator('.erow summary').tap();
  await tap(page, '[data-act="delentry"]');
  await expect(page.locator('[data-act="delentry"]')).toHaveText('Tap again to delete');
  await tap(page, '[data-act="delentry"]');
  await expect(page.locator('.erow')).toHaveCount(0);
  await expectNoErrors(errors);
});

test('a meal without a total weight counts as the sum of its foods, after asking', async ({
  page,
}) => {
  const errors = await openFresh(page);
  await tap(page, '[data-tab="meals"]');
  await tap(page, '[data-act="newmeal"]');
  await page.locator('#titleIn').fill('Salad');
  for (const food of ['tomato', 'cucumber']) {
    await tap(page, '[data-act="openadd"]');
    await tap(page, '[data-act="addmode"][data-mode="search"]');
    await page.locator('#searchBox').fill(food);
    await page.locator('[data-act="pick"]').first().tap();
  }
  await expect(page.locator('#makesIn')).toHaveAttribute('placeholder', '200');
  const total = Number((await page.locator('#totK').textContent())?.replace(/\D/g, ''));

  /* the warning: back to the field, then the sum after all */
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('[data-weight]')).toContainText('200 g');
  await tap(page, '[data-act="weightenter"]');
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('#makesIn')).toBeFocused();
  await tap(page, '[data-act="commit"]');
  await tap(page, '[data-act="weightsum"]');

  await tap(page, '[data-act="newmeal"]');
  await page.locator('#titleIn').fill('Potatoes and salad');
  await tap(page, '[data-act="openadd"]');
  await tap(page, '[data-act="addmode"][data-mode="meal"]');
  await expect(page.locator('[data-act="pickmeal"]')).toContainText('makes 200 g');
  await tap(page, '[data-act="pickmeal"]');
  await expect(page.locator('.item[data-i]')).toHaveCount(1);
  await expect(page.locator('#g0')).toHaveValue('100');
  await page.locator('#g0').fill('40');
  const part = Number((await page.locator('#totK').textContent())?.replace(/\D/g, ''));
  expect(Math.abs(part - total * 0.2)).toBeLessThanOrEqual(1);

  /* portions say enough: no warning */
  await page.locator('#portionsIn').fill('2');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.meal')).toHaveCount(2);
  await expectNoErrors(errors);
});

test('a piece of a saved meal is logged by the gram, from Search and from Saved', async ({
  page,
}) => {
  const errors = await openWith(page, SAMPLE);
  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-act="mode"][data-mode="search"]');
  await page.locator('#searchBox').fill('rice tofu');
  await tap(page, '[data-act="pickmeal"]:has-text("Tofu rice bowl")');
  await expect(page.locator('.item[data-i]')).toHaveCount(1);
  await expect(page.locator('.item .badge')).toHaveText('meal');
  await page.locator('#g0').fill('13');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow .en b')).toHaveText('Tofu rice bowl');

  await tap(page, '[data-tab="add"]');
  await tap(page, '[data-act="mode"][data-mode="meal"]');
  await tap(page, '[data-act="pickmeal"]:has-text("Tofu rice bowl")');
  await page.locator('#g0').fill('15');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow')).toHaveCount(2);
  const days = Object.values((await saved(page)).days) as Array<{
    entries: Array<{ items: Array<{ grams: number; mealId?: string }> }>;
  }>;
  const pieces = days
    .flatMap((day) => day.entries)
    .flatMap((entry) => entry.items)
    .filter((item) => item.mealId);
  expect(pieces.map((item) => item.grams).sort()).toEqual([13, 15]);
  await expectNoErrors(errors);
});

test('Log it: grams of the whole meal scale its foods, not what is added', async ({ page }) => {
  const errors = await openWith(page, SAMPLE);
  await tap(page, '[data-tab="meals"]');
  /* cooked down to 100 g, so grams eaten are not the foods' grams */
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="editmeal"]');
  await page.locator('#makesIn').fill('100');
  await tap(page, '[data-act="commit"]');
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="logmeal"]');
  const amount = page.locator('#amountIn');
  await expect(amount).toHaveValue('100');
  const first = Number(await page.locator('#g0').inputValue());
  await tap(page, '[data-act="openadd"]');
  await page.locator('#searchBox').fill('banana');
  await tap(page, '[data-act="pick"]');
  const added = page.locator('.item:has-text("Banana") input');
  await expect(amount).toHaveValue('100');

  /* typed key by key: "1", then "13" */
  await amount.focus();
  await amount.pressSequentially('13');
  await expect(amount).toHaveValue('13');
  const scaled = Number(await page.locator('#g0').inputValue());
  expect(Math.abs(scaled - first * 0.13)).toBeLessThanOrEqual(0.06);
  await expect(added).toHaveValue('100');

  /* emptied: nothing changes, and the amount comes back */
  await amount.fill('');
  await amount.blur();
  await expect(amount).toHaveValue('13');
  await amount.fill('100');
  await expect(page.locator('#g0')).toHaveValue(String(first));
  await expectNoErrors(errors);
});

test('a saved meal goes into another as one food, by its total weight', async ({ page }) => {
  const errors = await openWith(page, SAMPLE);
  await tap(page, '[data-tab="meals"]');
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="editmeal"]');
  /* not offered inside itself */
  await tap(page, '[data-act="openadd"]');
  await tap(page, '[data-act="addmode"][data-mode="meal"]');
  await expect(page.locator('[data-act="pickmeal"]:has-text("Tofu rice bowl")')).toHaveCount(0);
  await tap(page, '[data-act="closeadd"]');
  await page.locator('#makesIn').fill('400');
  await tap(page, '[data-act="commit"]');
  const total = await page
    .locator('.meal:has-text("Tofu rice bowl") b.num')
    .textContent()
    .then((text) => Number((text ?? '').replace(/\D/g, '')));

  await tap(page, '[data-act="newmeal"]');
  await page.locator('#titleIn').fill('Bowl and more');
  await tap(page, '[data-act="openadd"]');
  await tap(page, '[data-act="addmode"][data-mode="meal"]');
  await expect(page.locator('[data-act="pickmeal"]:has-text("Tofu rice bowl")')).toContainText(
    'makes 400 g',
  );
  await tap(page, '[data-act="pickmeal"]:has-text("Tofu rice bowl")');
  await expect(page.locator('.item[data-i]')).toHaveCount(1);
  await expect(page.locator('.item .badge')).toHaveText('meal');
  await page.locator('#g0').fill('200');
  await expect(page.locator('#totK')).toHaveText(`${Math.round(total / 2)} kcal`);
  await tap(page, '[data-act="commit"]');
  await tap(page, '[data-act="weightsum"]');
  const meals = Object.values((await saved(page)).meals) as Array<{
    name: string;
    makes?: number;
    items: Array<{ mealId?: string; src?: string }>;
  }>;
  expect(meals.find((meal) => meal.name === 'Tofu rice bowl')?.makes).toBe(400);
  const outer = meals.find((meal) => meal.name === 'Bowl and more');
  expect(outer?.items[0]).toMatchObject({ src: 'meal' });
  expect(outer?.items[0].mealId).toBeTruthy();
  await expectNoErrors(errors);
});

test('editing a meal already logged asks whether to update those days', async ({ page }) => {
  const errors = await openWith(page, SAMPLE);
  await tap(page, '[data-tab="meals"]');
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="logmeal"]');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.erow')).toHaveCount(1);

  /* a food changed for another: back to editing, then update */
  await tap(page, '[data-tab="meals"]');
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="editmeal"]');
  await tap(page, '.item[data-i="0"] [data-act="swap"]');
  await page.locator('#searchBox').fill('tempeh');
  await tap(page, '[data-act="pick"]');
  await tap(page, '[data-act="commit"]');
  await tap(page, '[data-act="weightsum"]');
  await expect(page.locator('[data-past]')).toContainText("It's in 1 logged day.");
  await tap(page, '[data-act="pastback"]');
  await expect(page.locator('.sheet')).toHaveCount(0);
  await tap(page, '[data-act="commit"]');
  await tap(page, '[data-act="weightsum"]');
  await tap(page, '[data-act="pastupdate"]');
  await tap(page, '[data-tab="today"]');
  await page.locator('.erow summary').tap();
  await expect(page.locator('.erow .items')).toContainText('Tempeh');

  /* a changed recipe: the day keeps what it had */
  await tap(page, '[data-tab="meals"]');
  await tap(page, '.meal:has-text("Tofu rice bowl") [data-act="editmeal"]');
  await tap(page, '.item[data-i="0"] [data-act="swap"]');
  await page.locator('#searchBox').fill('seitan');
  await tap(page, '[data-act="pick"]');
  await tap(page, '[data-act="commit"]');
  await tap(page, '[data-act="weightsum"]');
  await tap(page, '[data-act="pastkeep"]');
  await tap(page, '[data-tab="today"]');
  await page.locator('.erow summary').tap();
  await expect(page.locator('.erow .items')).toContainText('Tempeh');
  await expect(page.locator('.erow .items')).not.toContainText('Seitan');
  await expectNoErrors(errors);
});

test('the calculator sets targets', async ({ page }) => {
  const errors = await openFresh(page);
  await tap(page, '[data-tab="settings"]');
  await page.locator('#pAge').fill('35');
  await page.locator('#pH').fill('178');
  await page.locator('#pW').fill('75');
  await expect(page.locator('.facts .cal .v')).toHaveText(/\d/);
  await expect(page.locator('ol.steps li')).toHaveCount(6);
  await tap(page, '[data-act="usecalc"]');
  const settings = (await saved(page)).settings as Record<
    string,
    { method: string; isSet: boolean }
  >;
  expect(settings.targets.method).toBe('calculated');
  await expect(page.locator('.banner:has-text("example targets")')).toHaveCount(0);
  await expectNoErrors(errors);
});

test('data and the Claude key saved as Macro Lens carry over', async ({ page }) => {
  const errors = await openWithOldNames(page, SAMPLE);
  await tap(page, '[data-tab="meals"]');
  await expect(page.locator('.meal')).toHaveCount(2);
  await tap(page, '[data-tab="settings"]');
  await expect(page.locator('[data-claude-status]')).toContainText('sk-ant-…0000');
  expect(await page.evaluate((key) => localStorage.getItem(key), OLD_STORAGE_KEY)).not.toBeNull();
  await expectNoErrors(errors);
});

test('a backup saves and restores', async ({ page }) => {
  const errors = await openWith(page, SAMPLE);
  await tap(page, '[data-tab="settings"]');
  const download = page.waitForEvent('download');
  await tap(page, '[data-export]');
  const file = await (await download).path();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await tap(page, '[data-tab="settings"]');
  await page.locator('input[type=file][accept*="json"]').setInputFiles(file);
  await tap(page, '[data-replace]');
  await tap(page, '[data-tab="meals"]');
  await expect(page.locator('.meal')).toHaveCount(2);
  await expectNoErrors(errors);
});

/* Signing in itself needs a real Google account, so it is tried by hand;
   this checks that Firebase loads and the app sees "signed out". */
test('Google sign-in is offered, signed out', async ({ page }) => {
  const errors = await openFresh(page);
  await expect(page.locator('[data-act="account"]')).toHaveText('Sign in');
  await tap(page, '[data-tab="settings"]');
  await expect(page.locator('[data-account]')).toHaveAttribute('data-account', 'signed-out');
  await expect(page.locator('[data-act="signin"]')).toBeEnabled();
  await expect(page.locator('[data-storage]')).toHaveAttribute('data-storage', 'device');
  await expectNoErrors(errors);
});

/* Signed in last time: the app waits for the account instead of showing
   this device's data; when Firebase says signed out after all, it shows
   this device's data and forgets the account. */
test('a remembered sign-in that has ended falls back to this device', async ({ page }) => {
  const errors = await openWithRememberedAccount(page, SAMPLE);
  await tap(page, '[data-tab="settings"]');
  await expect(page.locator('[data-storage]')).toHaveAttribute('data-storage', 'device');
  await tap(page, '[data-tab="meals"]');
  await expect(page.locator('.meal')).toHaveCount(2);
  expect(await page.evaluate(() => localStorage.getItem('tina.db.signed-in'))).toBeNull();
  await expectNoErrors(errors);
});
