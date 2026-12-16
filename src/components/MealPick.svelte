<!-- Picking a saved meal for the meal being logged or built: one that says what
     it makes goes in as one food, others food by food. Never the meal being
     edited, nor one that contains it. -->
<script lang="ts">
  import {
    fmt,
    isNestable,
    mealContains,
    mealPer100,
    mealWeight,
    sumItems,
  } from '../lib/nutrition';
  import { data, pickMealInto, ui } from '../lib/state.svelte';
  import type { SavedMeal } from '../lib/types';

  const MAX_SHOWN = 30;

  const list = $derived.by(() => {
    const query = ui.search.trim().toLowerCase();
    return data.meals
      .filter(
        (meal) =>
          (!query || meal.name.toLowerCase().includes(query)) &&
          !mealContains(data.meals, meal.id, ui.draft?.mealId),
      )
      .slice(0, MAX_SHOWN);
  });

  function makes(meal: SavedMeal): string {
    if (meal.portions && !meal.makes) {
      return `makes ${meal.portions} portions`;
    }
    return `makes ${fmt(mealWeight(meal))} g`;
  }
</script>

<input
  type="search"
  id="mealPickBox"
  placeholder="Search your saved meals…"
  bind:value={ui.search}
  autocomplete="off"
/>
<div id="mealPickRes">
  {#if !data.meals.length}
    <div class="hint">No saved meals yet.</div>
  {:else if !list.length}
    <div class="hint">No saved meal matches.</div>
  {:else}
    <div class="results">
      {#each list as meal (meal.id)}
        <button type="button" data-act="pickmeal" onclick={() => pickMealInto(meal.id)}
          >{#if isNestable(meal)}<span>{meal.name} <span class="hint">· {makes(meal)}</span></span
            ><span class="num">{fmt(mealPer100(meal).kcal)} kcal/100g</span>{:else}<span
              >{meal.name}</span
            ><span class="num">{fmt(sumItems(meal.items).kcal)} kcal</span>{/if}</button
        >
      {/each}
    </div>
  {/if}
</div>
