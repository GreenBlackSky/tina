<!-- Picking a saved meal for the meal being logged or built: it goes in as one
     food. Never the meal being edited, nor one that contains it. -->
<script lang="ts">
  import { fmt, mealPer100, mealWeight, searchMeals } from '../lib/nutrition';
  import { data, pickMeal, ui } from '../lib/state.svelte';
  import type { SavedMeal } from '../lib/types';

  const list = $derived(searchMeals(ui.search, data.meals, ui.draft?.mealId));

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
        <button type="button" data-act="pickmeal" onclick={() => pickMeal(meal.id)}
          ><span>{meal.name} <span class="hint">· {makes(meal)}</span></span><span class="num"
            >{fmt(mealPer100(meal).kcal)} kcal/100g</span
          ></button
        >
      {/each}
    </div>
  {/if}
</div>
