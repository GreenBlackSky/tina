<!--
  Tina's own camera for meal and label photos. "Take photo" used to hand over
  to the phone's camera app; Android may close the browser meanwhile to free
  memory, and the photo is lost when it comes back. This keeps the page on
  screen: a live view, Snap takes the frame (already small enough to send).
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { frameToJpeg } from '../lib/image';

  const {
    onshot,
    onclose,
    onfail,
  }: {
    onshot: (photo: Blob) => void;
    onclose: () => void;
    /** the camera couldn't be opened (no permission, no camera) */
    onfail: () => void;
  } = $props();

  let video = $state<HTMLVideoElement>();
  let stream: MediaStream | null = null;
  let ready = $state(false);
  let gone = false;

  function stopCamera(): void {
    for (const track of stream?.getTracks() ?? []) {
      track.stop();
    }
    stream = null;
    ready = false;
  }

  async function startCamera(): Promise<void> {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1920 } },
        audio: false,
      });
    } catch {
      onfail();
      return;
    }
    if (gone || !video) {
      stopCamera();
      return;
    }
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    ready = true;
  }

  $effect(() => {
    if (video && !stream) {
      void startCamera();
    }
  });

  async function snap(): Promise<void> {
    if (!video) {
      return;
    }
    const photo = await frameToJpeg(video);
    if (photo) {
      stopCamera();
      onshot(photo);
    }
  }

  function cancel(): void {
    stopCamera();
    onclose();
  }

  onDestroy(() => {
    gone = true;
    stopCamera();
  });
</script>

<div class="camera" data-camera>
  <video bind:this={video} playsinline muted></video>
  <div class="pickrow">
    <button type="button" class="btn primary" data-act="snap" disabled={!ready} onclick={snap}
      >Snap</button
    >
    <button type="button" class="btn" data-act="closecam" onclick={cancel}>Cancel</button>
  </div>
</div>

<style>
  video {
    display: block;
    width: 100%;
    max-height: 360px;
    object-fit: contain;
    border-radius: 10px;
    background: #000;
  }
  .pickrow .primary {
    flex: 1;
  }
</style>
