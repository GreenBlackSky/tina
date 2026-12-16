# Tina — roadmap

Built so far: Google sign-in (the Account card, `db/auth.ts`), Firebase
Hosting (site `tina-gbs`; pushing a version tag deploys it, see
`.github/workflows/release.yml`), Firebase sync, Gemini and the AI log
(below).

## Firebase sync (built)

- Signed in, the log lives in Firestore under `users/{uid}/apps/tina/`,
  the same documents as in this browser, with Firestore's offline copy on
  (IndexedDB) so the app works without a connection (`db/firebase.ts`).
  Writes don't wait for the server; one it later refuses shows "Couldn't
  sync a change".
- Signed out, the app uses this browser's own data, as it was before
  signing in. The account's offline copy stays in the browser's IndexedDB.
- On signing in, whatever this browser holds that the account hasn't seen
  is added to it (`db/merge.ts`, Tina's rules in `merge-docs.ts`): a day in
  both places keeps every meal from both; meals, foods and targets keep
  the account's copy. Each device remembers fingerprints of what it handed
  over (`tina.db.merged`), so later only what was logged there while
  signed out is merged. It only merges when the server can be reached.
- The app remembers who was signed in (`tina.db.signed-in`) and on the
  next start waits for that account rather than flashing this browser's
  data.
- Backups work on whichever is in use: signed in, Save backup and Restore
  backup… act on the account.
- Rules: `firestore.rules` (also pasted into the console). One set for
  the whole project, shared with the sibling apps: deploy it from this app
  only.

Known limits:

- A day is one document, rewritten whole. If two devices change the same
  day while one of them is offline, the one that syncs last wins for that
  day. Online, each change reads the server's copy first, so this needs
  offline edits on both.
- Tests can't reach Firebase: the merge is tested as plain functions, the
  sync itself by hand (PC and phone).
- The sibling apps still need the shared `db/firebase.ts`, `db/merge.ts`
  and `db/backup.ts` copied over, plus their own `index.ts` switching.

## Gemini (built, not yet tried with real photos)

Gemini through **Firebase AI Logic** (the Gemini Developer API backend) for
the photo, label and text estimates: no key in the app, on the project's
own quota (the free Spark tier).

- `estimate/gemini.ts`, a second `Estimator` next to Claude; Firebase's AI
  module loads only when first used. Replies are asked for as JSON.
- The Claude card became the **AI** card (Targets → AI): a Gemini / Claude
  switch, and a model for each. Saved per device (`tina.ai-provider`,
  `tina.gemini-model`). With no choice made, Claude if a key is set, else
  Gemini.
- Gemini is offered only to someone signed in, so it isn't spent by any
  visitor of the hosted app. That is a door, not a lock: AI Logic doesn't
  check sign-in itself.
- Models, all free on Spark and all taking photos: `gemini-4-hydrogen`
  (default), `gemini-3.8-flash`, `gemini-3.5-flash-lite`.
- Notes: the free tier has daily limits, and on it Google may use what is
  sent to improve its products (the card says so).

Still to do:

- Turn on AI Logic in the Firebase console (AI Logic → Get started →
  Gemini Developer API). Until then Gemini answers "isn't turned on".
- **App Check** is enforced for AI Logic. The app starts it with Gemini
  (reCAPTCHA v3 or Enterprise; provider and site key are `appCheck` in
  `firebase-config.ts`). Off the hosted address it uses a debug token,
  printed in the console once, which has to be registered in the Firebase
  console (App Check → Apps → Manage debug tokens).
- Try it with real photos, side by side with Claude's estimates; the
  prompts were written for Claude and may need tuning.
- Tests: signed out only (the tests can't sign in), so the Gemini request
  itself is checked by hand.

## An AI log, to see how good the estimates are (built)

Built in `lib/ailog.ts` and the AI card. A record of every estimate, kept for a
few days of real use and then saved as a file to be read through (by hand
or by Claude): how often the AI picks the right food, how far its grams
are off, which foods it misses in the table, how slow each model is, and
whether Gemini or Claude does better.

- **A switch** on the AI card: "Keep an AI log" (off by default), with
  "Save AI log" (downloads `tina-ai-log-YYYY-MM-DD.json`) and "Clear".
  Saved per device, in IndexedDB (photos would overflow localStorage), never
  in the database: it must not reach a backup or Firestore.
- **One record per estimate** (photo, label or text): time, provider and
  model, kind, the typed text and note, a small copy of the photo (about
  320 px JPEG, so the photo can be looked at again), how long the call
  took, the reply exactly as it came back, and the error code if it failed.
- **What happened next**, added to the same record: discarded, or saved —
  then the items as saved next to the ones the AI proposed (grams changed,
  items removed or added, a different food picked in Search), plus the
  meal and date. A comparison of the AI's guess with what was really
  eaten is the most useful part.
- Kept to the last 14 days or 500 records, whichever is less; older ones
  drop off.
- Tests: with the Claude fake, an estimate then a save leaves one record
  with both the reply and the saved items; the log isn't in a backup.

## Barcodes (built)

A Barcode tab on Add (and in "Add to this meal")
(`components/BarcodeScan.svelte`, `lib/barcode.ts`): the live camera where
the browser has `BarcodeDetector` and the page is https or localhost, a
photo of the barcode where only the detector is there, and the number
typed in everywhere. A code already in My foods (by `ref`) is used at
once, offline; otherwise Open Food Facts is asked (details below). A found
product opens for review with its serving size as the grams (100 g when
there is none), badge "barcode", and "Save to my foods" ticked: it becomes a
`foods/{id}` document with `from: 'off'` and `ref` (the barcode). An unknown
code, or a product without nutrition values, says so and suggests a Label
photo. Old backups keep importing (both fields are optional).

Still to do: try it on the phone (the tests fake Open Food Facts and type
the number; the camera and the detector are checked by hand).

## Foods from the internet: online search

Not to be implemented until asked. Today Search only knows the built-in
table and My foods. The plan: as you type, the built-in and own foods show
at once, and after a short pause (about 0.4 s, at least 3 letters) online
results appear below in their own sections, each marked with its source,
while "Tina is sniffing…" shows. Picking one opens the usual review (grams,
then save) and keeps the food in My foods, so next time it's instant and
works offline. A barcode button next to the search box looks a packaged
product up by its code.

Two free sources, both tested from the app's page (both allow calls from
the browser):

- **USDA FoodData Central**, for plain ingredients (lab values, English
  names). `GET https://api.nal.usda.gov/fdc/v1/foods/search?query=…&dataType=Foundation,SR%20Legacy&pageSize=25&api_key=…`
  Needs a free personal key (api.data.gov, emailed in minutes), saved per
  device in localStorage like the Claude key — a "Food databases" card
  under Targets. Without one the shared `DEMO_KEY` works but allows only
  about 30 searches an hour. Energy comes in different fields per food
  (by `nutrientNumber`): kcal `208`, else Atwater kcal `958` or `957`, else
  kJ `268` ÷ 4.184; protein `203`, fat `204`, carbs `205`. `foodCategory`
  ("Beef Products", "Poultry Products", "Finfish and Shellfish Products",
  "Sausages and Luncheon Meats"…) is what vegetarian mode filters on.
- **Open Food Facts**, for packaged products (shop items, Serbian ones
  included; values typed in by volunteers, so quality varies). No key.
  Search: `GET https://world.openfoodfacts.org/cgi/search.pl?search_terms=…&json=1&page_size=20&fields=code,product_name,brands,nutriments,categories_tags`
  (about 0.5 s; limited to about 10 searches a minute, so debounce, cache
  per word, and say so on HTTP 429). The newer `search.openfoodfacts.org`
  does not allow browser calls. Values: `nutriments.energy-kcal_100g`
  (else `energy_100g` in kJ), `proteins_100g`, `carbohydrates_100g`,
  `fat_100g`. Vegetarian mode drops products whose `categories_tags`
  include meats, poultry, fish or seafood.
- **Barcodes** (built, see above), from Open Food Facts:
  `GET https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=…`
  An unknown code answers HTTP 200 with `"status": 0`; a known product can
  still lack nutrition values — then offer the Label photo instead.
  Scanning: Chrome on Android has the built-in `BarcodeDetector` (formats
  ean_13, ean_8, upc_a, upc_e). Live camera scanning needs https (a
  hosted app, or localhost) — over the dev server's Wi-Fi address it isn't
  allowed, so also offer "photograph the barcode" (a file input, then
  `BarcodeDetector.detect` on the image) and typing the number. Desktop
  Chrome on Windows has no `BarcodeDetector`: typing only.

Saving: a picked food becomes a normal `foods/{id}` document, with the
optional fields barcodes already use, `from: 'usda' | 'off'` and `ref`
(fdcId or barcode), so
the same food is never saved twice. Old backups keep importing. Tests fake
both services with `page.route`, like Claude.

## Logging, agreed (2026-12-16; mockup first, then built one by one)

From walking through real meals: a breakfast of cottage cheese, peanut
butter and jam, scanned one barcode at a time; a chili cooked once and used
in burritos.

- **A "+ Add food" button in the review.** Adding several products to one
  meal already works ("Add to this meal" under the items), but it reads as a
  heading over six tabs and is easy to miss. It becomes a clear button that
  opens the same tabs (Photo, Label, Text, Search, Barcode, Saved). While
  the name is still the first product's (the user hasn't typed one), it
  follows the meal: "Breakfast" once there are two or more foods. "Also
  save as a new meal" stays where it is.
- **Change food by barcode or label.** "Change food" offers Search only.
  It also gets Barcode and Label, so an AI guess ("peanut butter",
  estimate) can be replaced by the exact product; the grams stay.
- **"+ Add to this" on a logged entry** on Today, next to Edit: opens the
  entry's review with the add tabs open, for the coffee forgotten at
  breakfast.
- **Today grouped by meal.** Breakfast, Lunch, Dinner, Snacks, each with its
  total and its entries underneath (empty slots not shown); three breakfast
  entries read as one breakfast.
- **Amounts in spoons, slices and servings.** Next to the grams, a unit
  where one is known: a barcode product's serving, a label's serving,
  tbsp / tsp / slice / piece for table foods that have one. Saved as grams,
  as now (the unit is only how they were typed).
- **Recent foods.** With the Search box empty, the foods logged lately
  (most recent first, from the last few weeks of days), so the usual ones
  are one tap.
- **Nested meals.** A saved meal can say how much it makes: "Makes 1,800 g"
  (the cooked weight of the pot) or "Makes 6 portions". Added to another
  meal (in a log or in a saved meal, the add tabs are all six there:
  Photo, Label, Text, Search, Barcode, Saved — today Saved is hidden while
  building a saved meal, although its hint promises it; every saved meal
  is offered but the one being edited and those that contain it), it
  becomes one item, "Chili · 250 g" with a "meal" badge, its per-100 g
  values worked out from the whole pot. A meal without "Makes" is added as
  now, all its foods. Saved format: an ordinary item plus an optional link
  to the meal (`mealId`); old backups keep importing. A meal can't contain
  itself, directly or through another.
- **Editing a meal or food asks about the past.** Saving changes to a saved
  meal asks whether to update what already used it — the days it was
  logged on and the saved meals it is part of — or keep them as they were.
  A wrong number (a typo in a macro, the label misread) should be fixed
  everywhere; a changed recipe should leave past days alone. The question
  names how many days and meals it would change, and only appears when
  there are some. Updating keeps each use's grams and changes the values.
  Needs the link: logged items and entries get the optional `mealId` (and
  `foodId` for My foods) from now on; older logs can't be traced back and
  stay as they are. The same question when My foods can be edited.
- **The living eye.** Today's eye blinks (unhurried, about 0.35 s a blink,
  every 4–10 s at random, now and then twice; slower and heavy when drowsy; none asleep, where the "z z" drifts)
  and looks around: glances down at the number and the macro bars now and
  then, looks toward a tap, follows the page down as it scrolls, and looks
  at a newly saved meal with a pleased blink. The six states stay; the
  movement is on top. Off with the system's "reduce motion". Replaces "no
  animation" in the look's rules.

## Changed during the port

- Claude is reached through the Anthropic API with your own key (Targets →
  Claude), instead of claude.ai's built-in sampling. Error messages now
  name the real causes (key refused, out of credit, busy).
- The "Photo support" diagnostics (claude.ai sampling limits) became the
  Claude settings card.
- The data is in this browser instead of claude.ai's database (or, signed
  in, in the Google account); a backup card under Targets saves and
  restores it.

## Changed after the port: Macro Lens became Tina

- Renamed. Data under the old key (`macro-lens.db.v1`) and the Claude key
  and model (`macro-lens.anthropic-*`) are copied to the new names on first
  start; the old copies are left as they were. Backups now say `"app":
  "tina"`.
- Restyled "Night eyes": always dark, grey fur and yellow eyes, the Outfit
  font. Today's ring became Tina's eye (six fixed drawings, `lib/eye.ts`)
  and the macro rings became bars. Over the target is shown in grey with
  the word "over", never in an alarm colour; carbs moved from amber to
  coral.
- A few cat lines: "Tina is sniffing your plate…" while Claude estimates,
  "Bowl's empty." on an empty Today, and her mood under the number.

## Ideas, not decided

- Logging a portion straight from Pike's "I made this".
- Unit tests for `targets.ts` (the calculator) and `nutrition.ts`.
