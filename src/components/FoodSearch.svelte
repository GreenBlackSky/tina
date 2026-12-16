<!-- The food search box and its results; picking one calls pickFood(). Before
     anything is typed, the foods logged lately. -->
<script lang="ts">
  import { niceDate } from '../lib/dates';
  import { r0, recentFoods, searchFoods } from '../lib/nutrition';
  import { data, foodList, pickFood, ui } from '../lib/state.svelte';

  const { placeholder }: { placeholder: string } = $props();

  let input = $state<HTMLInputElement>();
  const results = $derived(searchFoods(ui.search, foodList()));
  const recent = $derived(
    ui.search.trim() ? [] : recentFoods(Object.values(data.days), foodList()),
  );

  $effect(() => {
    input?.focus();
  });
</script>

<input
  type="search"
  id="searchBox"
  bind:this={input}
  {placeholder}
  bind:value={ui.search}
  autocomplete="off"
/>
<div id="searchRes">
  {#if ui.search.trim()}
    {#if !results.length}
      <div class="hint">No match. Try a simpler word, or use Text to get an estimate.</div>
    {:else}
      <div class="results">
        {#each results as food (food.key)}
          <button type="button" data-act="pick" onclick={() => pickFood(food.key)}
            ><span
              >{food.name}{#if food.src === 'custom'}<span class="badge">mine</span>{/if}</span
            ><span class="num">{r0(food.per100.kcal)} kcal/100g</span></button
          >
        {/each}
      </div>
    {/if}
  {:else if recent.length}
    <div class="fl">Recent</div>
    <div class="results" data-recent>
      {#each recent as { food, date } (food.key)}
        <button type="button" data-act="pick" onclick={() => pickFood(food.key)}
          ><span
            >{food.name}{#if food.src === 'custom'}<span class="badge">mine</span>{/if}</span
          ><span>{niceDate(date)}</span></button
        >
      {/each}
    </div>
  {/if}
</div>
