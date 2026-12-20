<!--
  Add food. Without a draft: the capture widget. With one: the review — name,
  meal, day, each food with its grams (edit, change, remove), more foods,
  the total, portion scaling, and Save. The same review edits a logged meal
  or a saved meal.
-->
<script lang="ts">
  import Capture from '../components/Capture.svelte';
  import MacroLine from '../components/MacroLine.svelte';
  import { MEALS, niceDate, today } from '../lib/dates';
  import {
    fmt,
    itemValues,
    mealWeight,
    r0,
    r1,
    sumItems,
    unitOf,
    unitsFor,
  } from '../lib/nutrition';
  import {
    cancelDraft,
    closeAdd,
    commitDraft,
    data,
    draftAmount,
    followMeal,
    newSavedMeal,
    openAdd,
    scaleDraft,
    setDraftAmount,
    ui,
  } from '../lib/state.svelte';
  import type { Item, MealSlot } from '../lib/types';

  const SCALES: Array<[number, string]> = [
    [0.5, '½×'],
    [0.75, '¾×'],
    [1.5, '1½×'],
    [2, '2×'],
  ];
  const HEADINGS = {
    log: 'Check and save',
    editEntry: 'Edit logged meal',
    editMeal: 'Edit saved meal',
    newMeal: 'New saved meal',
  };

  const draft = $derived(ui.draft);
  const totals = $derived(sumItems(draft?.items));
  const isMeal = $derived(draft?.mode === 'editMeal' || draft?.mode === 'newMeal');
  /** what the foods weigh together: the total weight when none is typed */
  const foodsWeight = $derived(mealWeight({ items: draft?.items ?? [] }));

  /** the amount box: the meal as it was when typing began */
  let before = { amount: 0, grams: [] as number[] };

  function onAmount(event: Event): void {
    setDraftAmount(Number((event.currentTarget as HTMLInputElement).value), before);
  }

  function enterWeight(): void {
    ui.askWeight = null;
    document.getElementById('makesIn')?.focus();
  }

  function badge(item: Item): { text: string; className: string } | null {
    switch (item.src) {
      case 'est':
        return { text: 'estimate', className: 'badge est' };
      case 'label':
        return { text: 'label', className: 'badge' };
      case 'custom':
        return { text: 'mine', className: 'badge' };
      case 'recipe':
        return { text: 'recipe', className: 'badge' };
      case 'barcode':
        return { text: 'barcode', className: 'badge' };
      case 'meal':
        return { text: 'meal', className: 'badge est' };
      default:
        return null;
    }
  }

  /** "It's in 4 logged days and a saved meal, Burrito." */
  function usedIn(uses: { days: number; meals: string[] }): string {
    const parts: string[] = [];
    if (uses.days) {
      parts.push(`${uses.days} logged day${uses.days === 1 ? '' : 's'}`);
    }
    if (uses.meals.length) {
      const count = uses.meals.length === 1 ? 'a saved meal' : `${uses.meals.length} saved meals`;
      parts.push(`${count}, ${uses.meals.join(', ')}`);
    }
    return `It's in ${parts.join(' and ')}.`;
  }

  /** "today", or the day's name. */
  function dayWord(date: string): string {
    const nice = niceDate(date);
    return nice.toLowerCase() === 'today' ? 'today' : nice;
  }

  function toggleSwap(index: number): void {
    const swapping = ui.searchFor?.type === 'swap' && ui.searchFor.index === index;
    if (!swapping) {
      closeAdd();
    }
    ui.searchFor = swapping ? null : { type: 'swap', index };
    ui.swapMode = 'search';
    ui.error = '';
    const item = draft!.items[index];
    ui.search = swapping ? '' : (item.guess || item.name).split(',')[0];
  }

  function removeItem(index: number): void {
    draft!.items.splice(index, 1);
    ui.searchFor = null;
  }

  function onDate(event: Event): void {
    const value = (event.currentTarget as HTMLInputElement).value;
    if (draft && value) {
      draft.date = value > today() ? today() : value;
    }
  }

  function onSaveMeal(event: Event): void {
    if (!draft) {
      return;
    }
    draft.saveMeal = (event.currentTarget as HTMLInputElement).checked;
    if (draft.saveMeal && !draft.mealName) {
      draft.mealName = draft.title;
    }
  }
</script>

{#if !draft}
  <h1 class="ptitle">Add food</h1>
  <Capture target="new" />
  {#if ui.mode === 'photo' || ui.mode === 'label' || ui.mode === 'text'}
    <p class="hint" style="margin-top:14px">
      Estimates from photos are usually within 20–30%. Portion size is the hard part, so check the
      grams before saving.
    </p>
  {/if}
  <div class="banner" style="margin-top:16px">
    Making something you'll eat again? <button
      type="button"
      class="linkbtn"
      data-act="newmeal"
      onclick={newSavedMeal}>Build a new saved meal</button
    > from its ingredients instead.
  </div>
{:else}
  <div class="datenav" style="margin-top:0">
    <button
      type="button"
      data-act="canceldraft"
      aria-label="Close without saving"
      onclick={cancelDraft}>✕</button
    ><b>{HEADINGS[draft.mode]}</b><span style="width:40px"></span>
  </div>
  <section class="review">
    <label class="fl" for="titleIn" style="margin-top:0">Name</label>
    <input
      type="text"
      id="titleIn"
      bind:value={draft.title}
      oninput={() => (draft.autoTitle = false)}
      placeholder={isMeal ? 'e.g. Pasta with tomato sauce' : 'e.g. Chicken and rice'}
    />
    {#if !isMeal}
      <!-- svelte-ignore a11y_label_has_associated_control (a heading for the chips, styled like the others) -->
      <label class="fl">Meal</label>
      <div class="chips" role="group" aria-label="Meal">
        {#each MEALS as [key, label] (key)}
          <button
            type="button"
            data-act="setmeal"
            data-meal={key}
            aria-pressed={draft.meal === key}
            onclick={() => {
              draft.meal = key as MealSlot;
              followMeal();
            }}>{label.replace(/s$/, '')}</button
          >
        {/each}
      </div>
      <label class="fl" for="dateIn">Day</label>
      <input type="date" id="dateIn" value={draft.date} max={today()} onchange={onDate} />
    {/if}
    {#if draft.mode === 'editEntry' && draft.origDate}
      <div class="hint">
        You're changing a meal already in your log for {dayWord(draft.origDate)}.
      </div>
    {/if}
    {#if draft.mode === 'editMeal'}
      <div class="hint">
        Changes apply the next time you log this meal. If you've used it already, saving asks
        whether those days should change too.
      </div>
    {/if}
    {#if draft.mode === 'newMeal'}
      <div class="hint">
        Build it from foods, label photos or other saved meals. Nothing is logged until you use it.
      </div>
    {/if}
    {#if isMeal}
      <div class="grid2" style="margin-top:2px">
        <div>
          <label class="fl" for="makesIn">Total weight <span class="opt">(optional)</span></label>
          <span class="gram"
            ><input
              type="number"
              inputmode="decimal"
              min="0"
              id="makesIn"
              placeholder={foodsWeight ? String(r0(foodsWeight)) : 'e.g. 1800'}
              bind:value={draft.makes}
            /></span
          >
        </div>
        <div>
          <label class="fl" for="portionsIn">Portions <span class="opt">(optional)</span></label>
          <input
            type="number"
            inputmode="numeric"
            min="0"
            id="portionsIn"
            placeholder="e.g. 6"
            bind:value={draft.portions}
          />
        </div>
      </div>
      <div class="hint">
        For using this meal inside others, by the gram or by the portion. Left empty, the total
        weight is the sum of the foods. Cooking changes it, so weigh the pot for things like rice or
        stew.
      </div>
    {/if}
    {#if draft.comment}<div class="comment">{draft.comment}</div>{/if}

    <div style="margin-top:12px">
      {#if !draft.items.length}
        <div class="hint" style="padding-block:8px">No foods yet. Add some below.</div>
      {/if}
      {#each draft.items as item, index (index)}
        {@const values = itemValues(item)}
        {@const itemBadge = badge(item)}
        {@const units = unitsFor(item, data.foods)}
        {@const unit = unitOf(item, data.foods)}
        <div class="item" data-i={index}>
          <div class="top">
            <span class="nm"
              >{item.name}{#if itemBadge}<span class={itemBadge.className}>{itemBadge.text}</span
                >{/if}</span
            >
            <button
              type="button"
              class="linkbtn rm"
              data-act="rmitem"
              aria-label="Remove {item.name}"
              onclick={() => removeItem(index)}>Remove</button
            >
          </div>
          <div class="ctl">
            <span class="gram" class:hasunit={units.length > 1}
              ><input
                type="number"
                inputmode="decimal"
                min="0"
                step="any"
                id="g{index}"
                data-grams={index}
                value={r1(item.grams / unit[1])}
                oninput={(event) =>
                  (item.grams =
                    (Number((event.currentTarget as HTMLInputElement).value) || 0) * unit[1])}
                aria-label="Amount of {item.name}, in {unit[0]}"
              />{#if units.length > 1}<select
                  class="unitsel"
                  data-unit={index}
                  aria-label="Unit for {item.name}"
                  value={unit[0]}
                  onchange={(event) => {
                    const name = (event.currentTarget as HTMLSelectElement).value;
                    item.unit = name === 'g' ? undefined : name;
                  }}
                  >{#each units as [name] (name)}<option value={name}>{name}</option>{/each}</select
                >{/if}</span
            >
            <span class="vals num" id="v{index}"
              ><b>{fmt(values.kcal)} kcal</b>{#if unit[1] !== 1}
                · {r0(item.grams)} g{/if} · P {r0(values.p)} · C {r0(values.c)} · F {r0(
                values.f,
              )}</span
            >
          </div>
          {#if item.guess && item.guess.toLowerCase() !== item.name.toLowerCase()}
            <div class="hint">Seen as “{item.guess}”</div>
          {/if}
          <button type="button" class="linkbtn" data-act="swap" onclick={() => toggleSwap(index)}
            >Change food</button
          >
          {#if ui.searchFor?.type === 'swap' && ui.searchFor.index === index}
            <div class="addpanel" style="margin-top:6px"><Capture target="swap" /></div>
          {/if}
        </div>
      {/each}
    </div>

    {#if ui.addOpen}
      <div class="addpanel">
        <div class="addhead">
          <b>Add food</b><button
            type="button"
            class="linkbtn muted"
            data-act="closeadd"
            onclick={closeAdd}>Close</button
          >
        </div>
        <Capture target="append" />
      </div>
    {:else}
      <button type="button" class="addfood" data-act="openadd" onclick={openAdd}>+ Add food</button>
    {/if}
    <div class="total">
      <span>Total</span><b class="num" id="totK">{fmt(totals.kcal)} kcal</b>
    </div>
    <div id="totM" style="text-align:right"><MacroLine values={totals} /></div>
    {#if draft.whole}
      {@const amount = r1(draftAmount(draft))}
      <div class="scale">
        <label for="amountIn">I ate</label>
        <span class="gram"
          ><input
            type="number"
            inputmode="decimal"
            min="0"
            step="any"
            id="amountIn"
            value={amount}
            onfocus={(event) => {
              before = {
                amount: draftAmount(draft),
                grams: draft.items.map((item) => Number(item.grams) || 0),
              };
              event.currentTarget.select();
            }}
            oninput={onAmount}
            onblur={(event) => (event.currentTarget.value = String(amount))}
          /></span
        >
        <span>of {fmt(draft.whole.grams)} g</span>
      </div>
    {/if}
    <div class="scale">
      <span>Portion</span>
      {#each SCALES as [factor, label] (factor)}
        <button
          type="button"
          class="btn"
          data-act="scale"
          data-f={factor}
          onclick={() => scaleDraft(factor)}>{label}</button
        >
      {/each}
    </div>

    {#if draft.mode === 'log'}
      {#if draft.labelFood}
        <label class="check"
          ><input type="checkbox" id="saveFoodIn" bind:checked={draft.saveFood} /> Save “{draft
            .labelFood.name}” to my foods</label
        >
      {/if}
      <label class="check"
        ><input type="checkbox" id="saveMealIn" checked={draft.saveMeal} onchange={onSaveMeal} /> Also
        save as a new meal</label
      >
      {#if draft.saveMeal}
        <input
          type="text"
          id="mealNameIn"
          style="margin-top:8px"
          placeholder="Name, e.g. Usual breakfast"
          bind:value={draft.mealName}
        />
        <div class="hint">It will appear in Meals with these foods and amounts.</div>
      {/if}
      <div style="margin-top:14px">
        <button
          type="button"
          class="btn primary block"
          data-act="commit"
          disabled={!draft.items.length}
          onclick={() => commitDraft()}>Save to {dayWord(draft.date)}</button
        >
      </div>
    {:else}
      <div style="margin-top:14px">
        <button
          type="button"
          class="btn primary block"
          data-act="commit"
          disabled={!draft.items.length}
          onclick={() => commitDraft()}>{isMeal ? 'Save meal' : 'Save changes'}</button
        >
      </div>
    {/if}
  </section>
  {#if ui.askWeight !== null}
    <div class="sheetback">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="weightTitle">
        <b id="weightTitle">Save without a total weight?</b>
        <p data-weight>
          It will count as {fmt(ui.askWeight)} g, the sum of its foods. Cooking changes the weight, and
          then the calories per gram would be off.
        </p>
        <button
          type="button"
          class="opt"
          data-act="weightsum"
          onclick={() => commitDraft(undefined, true)}
          ><b>Use {fmt(ui.askWeight)} g</b><span
            >Nothing changed weight: a salad, a sandwich, foods weighed cooked.</span
          ></button
        >
        <button type="button" class="opt" data-act="weightenter" onclick={enterWeight}
          ><b>Enter the weight</b><span>It was cooked: rice, a stew, something baked.</span></button
        >
      </div>
    </div>
  {/if}
  {#if ui.askPast}
    <div class="sheetback">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pastTitle">
        <b id="pastTitle">Update what already used {draft.title.trim() || 'this meal'}?</b>
        <p data-past>{usedIn(ui.askPast)} Grams stay as they were; only the values change.</p>
        <button
          type="button"
          class="opt"
          data-act="pastupdate"
          onclick={() => commitDraft('update')}
          ><b>Update them</b><span>I fixed a mistake: a wrong number, a misread label.</span
          ></button
        >
        <button type="button" class="opt" data-act="pastkeep" onclick={() => commitDraft('keep')}
          ><b>Keep them as they were</b><span>I changed the recipe. Only new logs use it.</span
          ></button
        >
        <button
          type="button"
          class="linkbtn muted back"
          data-act="pastback"
          onclick={() => (ui.askPast = null)}>Back to editing</button
        >
      </div>
    </div>
  {/if}
{/if}
