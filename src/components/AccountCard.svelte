<!--
  "Account", first on Targets: Google sign-in (optional). Today's corner
  button signs in too, and once signed in it leads here.
-->
<script lang="ts">
  import { account, signIn, signOut } from '../lib/account.svelte';
</script>

<h2>Account</h2>
<section class="review" style="box-shadow:none" id="accountCard">
  <div class="banner" style="margin-top:0" data-account={account.now.status}>
    {#if account.now.status === 'signed-in'}
      Signed in as <b>{account.now.email || account.now.name}</b> — your log syncs with this account.
    {:else if account.now.status === 'unavailable'}
      Sign-in isn't available right now — check the connection.
    {:else}
      Not signed in. Sign in with Google to keep your log in your account and sync it between
      devices — optional; signed out, everything stays in this browser.
    {/if}
  </div>
  <div class="row-actions">
    {#if account.now.status === 'signed-in'}
      <button type="button" class="btn" data-act="signout" disabled={account.busy} onclick={signOut}
        >Sign out</button
      >
    {:else}
      <button
        type="button"
        class="btn primary"
        data-act="signin"
        disabled={account.busy || account.now.status === 'loading'}
        onclick={signIn}>Sign in with Google</button
      >
    {/if}
  </div>
</section>
