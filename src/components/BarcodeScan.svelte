<!--
  The Barcode tab: a packaged food by its barcode. The live camera where the
  browser can read barcodes (Chrome on Android, over https), a photo of the
  barcode, or the number typed in. Products come from Open Food Facts.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { canDetect, canScanLive, detectCode } from '../lib/barcode';
  import { findBarcode, ui, type CaptureTarget } from '../lib/state.svelte';

  const { target }: { target: CaptureTarget } = $props();

  const SCAN_EVERY_MS = 250;

  let code = $state('');
  let note = $state('');
  let video = $state<HTMLVideoElement>();
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let scanning = $state(false);
  let gone = false;
  const live = canScanLive();
  const photo = canDetect();

  function stopCamera(): void {
    clearInterval(timer);
    timer = undefined;
    for (const track of stream?.getTracks() ?? []) {
      track.stop();
    }
    stream = null;
    scanning = false;
  }

  async function startCamera(): Promise<void> {
    note = '';
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
    } catch {
      note = 'The camera isn’t available. Photograph the barcode or type its number instead.';
      return;
    }
    if (gone || !video) {
      stopCamera();
      return;
    }
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    scanning = true;
    let busy = false;
    timer = setInterval(async () => {
      if (busy || !video || video.readyState < 2) {
        return;
      }
      busy = true;
      try {
        const found = await detectCode(video);
        if (found && scanning) {
          stopCamera();
          await use(found);
        }
      } catch {
        /* a frame that couldn't be read: try the next one */
      } finally {
        busy = false;
      }
    }, SCAN_EVERY_MS);
  }

  /* the camera starts as soon as the tab is open */
  $effect(() => {
    if (live && video && !stream) {
      void startCamera();
    }
  });

  async function use(found: string): Promise<void> {
    code = found;
    await findBarcode(found, target);
  }

  async function onPhoto(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    note = 'Reading the barcode…';
    try {
      const found = await detectCode(await createImageBitmap(file));
      note = found ? '' : 'No barcode found in that photo. Try closer, straight on, or type it.';
      if (found) {
        await use(found);
      }
    } catch {
      note = 'That photo couldn’t be read. Try again, or type the number.';
    }
  }

  onDestroy(() => {
    gone = true;
    stopCamera();
  });
</script>

<div data-barcode-panel>
  {#if live}
    <video bind:this={video} playsinline muted></video>
    {#if scanning}
      <div class="hint">Hold the barcode inside the frame.</div>
    {:else if !ui.busy}
      <div class="pickrow">
        <button type="button" class="btn" data-act="rescan" onclick={startCamera}>Scan again</button
        >
      </div>
    {/if}
  {:else}
    <div class="drop">
      <span class="cam" aria-hidden="true"></span>
      <b>{photo ? 'Photograph the barcode' : 'Type the barcode'}</b>
      <small
        >{photo
          ? 'Close up and straight on, or type the number below'
          : 'This browser can’t read barcodes: type the number under the stripes'}</small
      >
    </div>
  {/if}
  {#if photo}
    <div class="pickrow">
      <label class="btn" for="barcodePhoto"
        >{live ? 'Photograph it instead' : 'Take photo'}<input
          class="vh"
          type="file"
          id="barcodePhoto"
          accept="image/*"
          capture="environment"
          onchange={onPhoto}
        /></label
      >
    </div>
  {/if}
  {#if note}<div class="hint">{note}</div>{/if}
  <label class="fl" for="barcodeIn">Barcode number</label>
  <div class="coderow">
    <input
      type="text"
      id="barcodeIn"
      inputmode="numeric"
      autocomplete="off"
      placeholder="e.g. 8600043000000"
      bind:value={code}
      onkeydown={(event) => {
        if (event.key === 'Enter') {
          void use(code);
        }
      }}
    />
    <button
      type="button"
      class="btn primary"
      data-act="lookup"
      disabled={!code.trim() || !!ui.busy}
      onclick={() => use(code)}>Look up</button
    >
  </div>
  <div class="hint">From Open Food Facts, filled in by volunteers: check the numbers.</div>
</div>

<style>
  video {
    display: block;
    width: 100%;
    max-height: 260px;
    object-fit: cover;
    border-radius: 10px;
    background: #000;
    margin-bottom: 8px;
  }
  .coderow {
    display: flex;
    gap: 8px;
  }
  .coderow input {
    flex: 1;
    min-width: 0;
  }
</style>
