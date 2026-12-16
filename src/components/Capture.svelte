<!--
  How food gets in: a meal photo, a label photo, a typed description (Gemini or
  Claude estimates those), a search of the food table, a barcode, or — when
  adding to a meal — a saved meal. Used on the Add screen (target "new": the result opens for
  review) and inside the review (target "append": the result is added).
-->
<script lang="ts">
  import {
    estimator,
    foodList,
    runEstimate,
    stopEstimate,
    takeFile,
    takePhoto,
    clearFile,
    data,
    ui,
    type CaptureMode,
    type CaptureTarget,
  } from '../lib/state.svelte';
  import { noEstimatorReason } from '../lib/estimate';
  import BarcodeScan from './BarcodeScan.svelte';
  import FoodSearch from './FoodSearch.svelte';
  import MealPick from './MealPick.svelte';
  import PhotoCamera from './PhotoCamera.svelte';

  const { target }: { target: CaptureTarget } = $props();

  const busyText = {
    photo: 'Tina is sniffing your plate…',
    text: 'Tina is sniffing your plate…',
    label: 'Tina is reading the label…',
    barcode: 'Tina is sniffing the barcode…',
  };

  const ACTS: Record<CaptureTarget, string> = { new: 'mode', append: 'addmode', swap: 'swapmode' };
  const SEARCH_HINTS: Record<CaptureTarget, string> = {
    new: 'tofu, rice, banana…',
    append: 'Search foods…',
    swap: 'Search to replace…',
  };

  const isNew = $derived(target === 'new');
  const isSwap = $derived(target === 'swap');
  const mode = $derived.by(() => {
    if (isNew) {
      return ui.mode;
    }
    return isSwap ? ui.swapMode : ui.addMode;
  });
  const modes = $derived.by((): Array<[CaptureMode, string]> => {
    if (isSwap) {
      return [
        ['search', 'Search'],
        ['barcode', 'Barcode'],
        ['label', 'Label'],
      ];
    }
    if (isNew) {
      return [
        ['photo', 'Photo'],
        ['label', 'Label'],
        ['text', 'Text'],
        ['search', 'Search'],
        ['barcode', 'Barcode'],
      ];
    }
    const base: Array<[CaptureMode, string]> = [
      ['photo', 'Photo'],
      ['label', 'Label'],
      ['text', 'Text'],
      ['search', 'Search'],
      ['barcode', 'Barcode'],
    ];
    const draftMode = ui.draft?.mode ?? 'log';
    return draftMode !== 'editMeal' && draftMode !== 'newMeal'
      ? [...base, ['meal', 'Saved']]
      : base;
  });

  /** Why the AI cannot be used for this mode right now ('' when it can). */
  const blocked = $derived.by(() => {
    const ai = estimator();
    if (!ai) {
      return noEstimatorReason();
    }
    if ((mode === 'photo' || mode === 'label') && !ai.canImages) {
      return 'This view can’t send photos. Try Text or Search instead.';
    }
    return '';
  });

  function chooseMode(next: CaptureMode): void {
    ui.error = '';
    if (isSwap) {
      /* searchFor keeps which item is being changed */
      ui.swapMode = next;
      return;
    }
    ui.search = '';
    if (isNew) {
      ui.mode = next;
    } else {
      ui.addMode = next;
    }
    const current = isNew ? ui.mode : ui.addMode;
    if (current === 'search') {
      ui.searchFor = { type: isNew ? 'new' : 'add' };
    } else if (current === 'meal') {
      ui.searchFor = { type: 'meal' };
    } else if (!isNew) {
      ui.searchFor = null;
    }
  }

  /* the Add screen opens on Search with the right purpose */
  $effect(() => {
    if (isNew && ui.mode === 'search' && !ui.searchFor) {
      ui.searchFor = { type: 'new' };
    }
  });

  function onFile(event: Event): void {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (file) {
      cameraOn = false;
      void takeFile(file);
    }
  }

  /* Tina's own camera where the browser allows it (https, or localhost);
     otherwise, or if it can't be opened, the phone's camera app. */
  const liveCamera = window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);
  let cameraOn = $state(false);
  let cameraFailed = $state(false);

  function cameraFailedToOpen(): void {
    cameraOn = false;
    cameraFailed = true;
    ui.fileNote =
      'Tina couldn’t open the camera (is it allowed in the site settings?). Use the buttons below instead.';
  }
</script>

<div
  class="seg"
  role="group"
  aria-label="How to add"
  style="grid-template-columns:repeat({modes.length > 5 ? 3 : modes.length},minmax(0,1fr))"
>
  {#each modes as [key, label] (key)}
    <button
      type="button"
      data-act={ACTS[target]}
      data-mode={key}
      aria-pressed={mode === key}
      onclick={() => chooseMode(key)}>{label}</button
    >
  {/each}
</div>

{#if mode === 'photo' || mode === 'label'}
  {@const isLabel = mode === 'label'}
  {#if blocked}<div class="banner">{blocked}</div>{/if}
  {#if cameraOn}
    <PhotoCamera
      onshot={(photo) => {
        cameraOn = false;
        takePhoto(photo);
      }}
      onclose={() => (cameraOn = false)}
      onfail={cameraFailedToOpen}
    />
  {:else}
    <div class="drop">
      {#if ui.fileUrl}
        <img src={ui.fileUrl} alt="What you picked" />
      {:else}
        <span class="cam" aria-hidden="true"></span>
        <b>{isLabel ? 'Photograph the nutrition label' : 'Photograph your plate'}</b>
        <small
          >{isLabel
            ? 'Whole table in frame, straight on'
            : 'From above, with a fork or your hand for scale'}</small
        >
      {/if}
    </div>
  {/if}
  <div class="pickrow">
    {#if liveCamera && !cameraFailed}
      {#if !cameraOn}
        <button
          type="button"
          class="btn"
          data-act="opencam"
          onclick={() => {
            ui.fileNote = '';
            cameraOn = true;
          }}>Take photo</button
        >
      {/if}
    {:else}
      <label class="btn" for="camIn"
        >Take photo<input
          class="vh"
          type="file"
          id="camIn"
          accept="image/*"
          capture="environment"
          onchange={onFile}
        /></label
      >
    {/if}
    <label class="btn" for="galIn"
      >From gallery<input
        class="vh"
        type="file"
        id="galIn"
        accept="image/*"
        onchange={onFile}
      /></label
    >
    {#if ui.fileUrl}
      <button type="button" class="btn danger" data-act="clearphoto" onclick={clearFile}
        >Remove</button
      >
    {/if}
  </div>
  {#if ui.fileNote}<div class="hint">{ui.fileNote}</div>{/if}
  <label class="fl" for="notesIn">Description <span style="font-weight:500">(optional)</span></label
  >
  <textarea
    id="notesIn"
    placeholder={isLabel
      ? 'e.g. I ate half the 400 g pack'
      : 'e.g. cooked in 1 tbsp olive oil, about 200 g of rice'}
    bind:value={ui.notes}></textarea>
  <div style="margin-top:10px">
    <button
      type="button"
      class="btn primary block"
      data-act="run"
      data-kind={mode}
      disabled={!ui.file || !!ui.busy || !!blocked}
      onclick={() => runEstimate(isLabel ? 'label' : 'photo', target)}
      >{isLabel ? 'Read label' : 'Estimate'}</button
    >
  </div>
{:else if mode === 'text'}
  {#if blocked}<div class="banner">{blocked}</div>{/if}
  <label class="fl" for="textIn">What {isNew ? 'did you eat' : 'should be added'}?</label>
  <textarea
    id="textIn"
    placeholder="2 eggs fried in butter, 2 slices of rye toast, a latte"
    bind:value={ui.text}></textarea>
  <div class="hint">Amounts help: “150 g tofu”, “a big bowl”, “half a pizza”.</div>
  <div style="margin-top:10px">
    <button
      type="button"
      class="btn primary block"
      data-act="run"
      data-kind="text"
      disabled={!ui.text.trim() || !!ui.busy || !!blocked}
      onclick={() => runEstimate('text', target)}>Estimate</button
    >
  </div>
{:else if mode === 'search'}
  <FoodSearch placeholder={SEARCH_HINTS[target]} />
  <div class="hint">
    {foodList().length} foods{data.foods.length ? `, ${data.foods.length} of them yours` : ''}.
    Values per 100 g.
  </div>
{:else if mode === 'barcode'}
  <BarcodeScan {target} />
{:else if mode === 'meal'}
  <MealPick />
{/if}

{#if ui.busy && ui.busyTarget === target}
  <div class="status" role="status">
    <span style="display:flex;gap:10px;align-items:center"
      ><span class="pulse"></span>{busyText[ui.busy]}</span
    >
    <button type="button" class="btn" data-act="stop" onclick={stopEstimate}>Stop</button>
  </div>
{/if}
{#if ui.error && ui.errorTarget === target}
  <div class="err" role="alert">{ui.error}</div>
{/if}
