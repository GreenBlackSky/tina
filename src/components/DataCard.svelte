<!--
  "Your data": where the log is kept (this browser, or the signed-in
  account), and saving and restoring a backup file of it. The backup
  exported from the original claude.ai app restores here too.
-->
<script lang="ts">
  import { APP_ID, database, type Backup } from '../lib/db';
  import { countDocs, downloadBackup, readBackupFile } from '../lib/db/backup';
  import { storage } from '../lib/state.svelte';
  import { toast } from '../lib/ui/toast.svelte';

  let fileInput: HTMLInputElement;
  /** a backup read from a file, waiting for "Replace" */
  let pending = $state<Backup | null>(null);

  async function choose(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    try {
      pending = await readBackupFile(file, APP_ID);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function save(): Promise<void> {
    try {
      await downloadBackup(await database(), APP_ID);
    } catch (e) {
      console.error(e);
      toast('Couldn’t save the backup. Try again.');
    }
  }

  async function replace(): Promise<void> {
    const backup = pending;
    pending = null;
    if (!backup) {
      return;
    }
    try {
      await (await database()).importAll(backup);
      toast('Backup restored');
    } catch (e) {
      console.error(e);
      toast('Couldn’t restore the backup. Try again.');
    }
  }
</script>

<h2>Your data</h2>
<section class="review" style="box-shadow:none" data-storage={storage.where}>
  <p class="hint" style="margin-top:0">
    {#if storage.where === 'account'}
      Your log, meals and foods are kept in your Google account and sync between your devices; they
      work offline too. A backup saves a copy of what's in the account.
    {:else if storage.where === 'waiting'}
      Opening your account…
    {:else}
      Your log, meals and foods are saved in this browser only. Save a backup now and then — and
      before clearing browser data.
    {/if}
  </p>
  {#if pending}
    <div class="err" data-confirm>
      Replace everything {storage.where === 'account' ? 'in your account' : 'on this device'} with the
      backup from {new Date(pending.exportedAt).toLocaleString()} ({countDocs(pending)} items)?
    </div>
    <div class="row-actions">
      <button type="button" class="btn danger armed" data-replace onclick={replace}>Replace</button>
      <button type="button" class="btn" onclick={() => (pending = null)}>Cancel</button>
    </div>
  {:else}
    <div class="row-actions">
      <button
        type="button"
        class="btn"
        data-export
        disabled={storage.where === 'waiting'}
        onclick={save}>Save backup</button
      >
      <button
        type="button"
        class="btn"
        data-import
        disabled={storage.where === 'waiting'}
        onclick={() => fileInput.click()}>Restore backup…</button
      >
    </div>
  {/if}
  <input
    bind:this={fileInput}
    type="file"
    accept="application/json,.json"
    hidden
    onchange={choose}
  />
</section>
