<!--
  The AI for photo, label and text estimates: Gemini (through the app's
  Firebase project, for someone signed in; no key) or Claude (the person's
  own API key, kept on this device only), and which model. Without either,
  Search still works.
-->
<script lang="ts">
  import {
    DEFAULT_MODEL,
    GEMINI_MODELS,
    maskKey,
    MODELS,
    saveClaudeSettings,
    saveGeminiModel,
    savedGeminiModel,
    savedKey,
    savedModel,
    savedProvider,
    saveProvider,
    type Provider,
  } from '../lib/estimate';
  import { account } from '../lib/account.svelte';
  import { clearRecords, countRecords, downloadLog, logOn, setLogOn } from '../lib/ailog';
  import { ui } from '../lib/state.svelte';
  import { toast } from '../lib/ui/toast.svelte';

  const KEYS_PAGE = 'https://platform.claude.com/settings/keys';

  let provider = $state(savedProvider());
  let current = $state(savedKey());
  let keyInput = $state('');
  let model = $state(savedModel());
  let geminiModel = $state(savedGeminiModel());

  function choose(next: Provider): void {
    provider = next;
    saveProvider(next);
    ui.estimatorVersion++;
  }

  function pickGeminiModel(): void {
    saveGeminiModel(geminiModel);
    ui.estimatorVersion++;
  }

  function save(): void {
    const key = keyInput.trim() || current;
    if (!key) {
      toast('Paste an API key first.');
      return;
    }
    saveClaudeSettings(key, model);
    current = key;
    keyInput = '';
    ui.estimatorVersion++;
    toast('Claude is set up on this device');
  }

  /* the AI log */
  let logging = $state(logOn());
  let logCount = $state<number | null>(null);
  let clearArmed = $state(false);

  async function recount(): Promise<void> {
    try {
      logCount = await countRecords();
    } catch {
      logCount = null;
    }
  }
  void recount();

  function setLogging(on: boolean): void {
    logging = on;
    setLogOn(on);
    toast(on ? 'AI log on: estimates are kept on this device' : 'AI log off');
  }

  async function saveLog(): Promise<void> {
    try {
      const count = await downloadLog();
      toast(`Saved ${count} estimate${count === 1 ? '' : 's'}`);
    } catch {
      toast('Couldn’t save the AI log.');
    }
  }

  async function clearLog(): Promise<void> {
    if (!clearArmed) {
      clearArmed = true;
      setTimeout(() => (clearArmed = false), 3500);
      return;
    }
    clearArmed = false;
    await clearRecords();
    await recount();
    toast('AI log cleared');
  }

  function remove(): void {
    saveClaudeSettings('', DEFAULT_MODEL);
    current = '';
    keyInput = '';
    model = DEFAULT_MODEL;
    ui.estimatorVersion++;
    toast('Key removed from this device');
  }
</script>

<h2>AI</h2>
<section class="review" style="box-shadow:none" id="aiCard">
  <div class="seg" role="group" aria-label="Which AI" style="grid-template-columns:1fr 1fr">
    <button
      type="button"
      data-act="provider"
      data-provider="gemini"
      aria-pressed={provider === 'gemini'}
      onclick={() => choose('gemini')}>Gemini</button
    >
    <button
      type="button"
      data-act="provider"
      data-provider="claude"
      aria-pressed={provider === 'claude'}
      onclick={() => choose('claude')}>Claude</button
    >
  </div>

  {#if provider === 'gemini'}
    <p class="hint">
      Photo, label and text estimates use Google's Gemini, through this app's own Firebase project:
      no key to set up, and nothing to pay. It needs you signed in with Google. There's a free daily
      limit, and on the free tier Google may use what's sent (your photos and descriptions) to
      improve its products.
    </p>
    <div class="banner" data-gemini-status>
      {#if account.now.status === 'signed-in'}
        Ready — signed in as <b>{account.now.email || account.now.name}</b>.
      {:else}
        Sign in with Google (Account, above) to use Gemini. Search works without it.
      {/if}
    </div>
    <label class="fl" for="geminiModel">Model</label>
    <select id="geminiModel" bind:value={geminiModel} onchange={pickGeminiModel}>
      {#each GEMINI_MODELS as option (option.id)}<option value={option.id}>{option.label}</option
        >{/each}
    </select>
  {:else}
    <p class="hint" id="claudeCard">
      Photo, label and text estimates use Claude through the Anthropic API, with your own API key
      (create one at <a href={KEYS_PAGE} target="_blank" rel="noreferrer">platform.claude.com</a>).
      Usage is billed to that account, separately from a Claude subscription — set a monthly spend
      limit there. The key is kept in this browser only: not in backups, not synced. Anyone who can
      use this browser could find it, so don't set it on a shared device.
    </p>
    <div class="banner num" data-claude-status>
      {#if current}
        Key saved: <b>{maskKey(current)}</b>
      {:else}
        No key on this device — estimates are off; Search still works.
      {/if}
    </div>
    <label class="fl" for="claudeKey">{current ? 'Replace the key' : 'API key'}</label>
    <input
      type="password"
      id="claudeKey"
      autocomplete="off"
      placeholder="sk-ant-…"
      bind:value={keyInput}
    />
    <label class="fl" for="claudeModel">Model</label>
    <select id="claudeModel" bind:value={model}>
      {#each MODELS as option (option.id)}<option value={option.id}>{option.label}</option>{/each}
    </select>
    <div class="row-actions">
      <button type="button" class="btn primary" data-act="saveclaude" onclick={save}>Save</button>
      {#if current}
        <button type="button" class="btn danger" data-act="removeclaude" onclick={remove}
          >Remove key</button
        >
      {/if}
    </div>
  {/if}

  <!-- svelte-ignore a11y_label_has_associated_control (a heading for the chips) -->
  <label class="fl">AI log</label>
  <div class="chips" role="group" aria-label="AI log">
    <button
      type="button"
      data-act="ailog"
      data-on="0"
      aria-pressed={!logging}
      onclick={() => setLogging(false)}>Off</button
    >
    <button
      type="button"
      data-act="ailog"
      data-on="1"
      aria-pressed={logging}
      onclick={() => setLogging(true)}>On</button
    >
  </div>
  <p class="hint">
    Keeps every estimate on this device — what was sent (with a small copy of the photo), what came
    back, and what you saved in the end — so you can save it as a file and see how good the
    estimates are. Not in backups, not synced. The last 14 days are kept.
  </p>
  {#if logCount}
    <div class="hint num" data-ailog-count>
      {logCount} estimate{logCount === 1 ? '' : 's'} logged.
    </div>
  {/if}
  <div class="row-actions">
    <button type="button" class="btn" data-act="saveailog" onclick={saveLog}>Save AI log</button>
    <button
      type="button"
      class="btn danger"
      class:armed={clearArmed}
      data-act="clearailog"
      onclick={clearLog}>{clearArmed ? 'Tap again to clear' : 'Clear'}</button
    >
  </div>
</section>
