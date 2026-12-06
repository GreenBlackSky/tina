import './app.css';
import { mount } from 'svelte';
import { registerSW } from 'virtual:pwa-register';
import App from './App.svelte';
import { startAccount } from './lib/account.svelte';
import { startSync } from './lib/db';
import { startState } from './lib/state.svelte';

startState();
mount(App, { target: document.body });
startAccount();
startSync();

/* installable and offline: the service worker caches the app and updates
   itself in the background the next time you open it online */
registerSW({ immediate: true });
