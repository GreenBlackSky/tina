import { AnthropicEstimator, DEFAULT_MODEL } from './anthropic';
import { DEFAULT_GEMINI_MODEL, GeminiEstimator } from './gemini';
import type { Estimator, Provider } from './types';

/* Which estimator the app uses: Claude with the key saved on this device, or
   Gemini through the app's Firebase project for someone signed in. The
   choice, key and models are kept per device in localStorage — not in the
   database, so they never end up in a backup or in Firestore. */

const KEY_STORAGE = 'tina.anthropic-key';
const MODEL_STORAGE = 'tina.anthropic-model';
const PROVIDER_STORAGE = 'tina.ai-provider';
const GEMINI_MODEL_STORAGE = 'tina.gemini-model';

/* The app was called Macro Lens before: a key and model saved under the old
   names are copied to the new ones on first start. */
for (const [name, old] of [
  [KEY_STORAGE, 'macro-lens.anthropic-key'],
  [MODEL_STORAGE, 'macro-lens.anthropic-model'],
]) {
  try {
    const value = localStorage.getItem(old);
    if (localStorage.getItem(name) === null && value !== null) {
      localStorage.setItem(name, value);
    }
  } catch {
    /* storage blocked: nothing to carry over */
  }
}

function read(name: string): string {
  try {
    return localStorage.getItem(name) ?? '';
  } catch {
    return '';
  }
}

function write(name: string, value: string): void {
  try {
    if (value) {
      localStorage.setItem(name, value);
    } else {
      localStorage.removeItem(name);
    }
  } catch {
    /* private mode: not remembered */
  }
}

export const savedKey = (): string => read(KEY_STORAGE);
export const savedModel = (): string => read(MODEL_STORAGE) || DEFAULT_MODEL;
export const savedGeminiModel = (): string => read(GEMINI_MODEL_STORAGE) || DEFAULT_GEMINI_MODEL;

/** The chosen AI; when none was chosen, Claude if a key is set, else Gemini. */
export function savedProvider(): Provider {
  const chosen = read(PROVIDER_STORAGE);
  if (chosen === 'claude' || chosen === 'gemini') {
    return chosen;
  }
  return savedKey() ? 'claude' : 'gemini';
}

export function saveProvider(provider: Provider): void {
  write(PROVIDER_STORAGE, provider);
}

export function saveClaudeSettings(key: string, model: string): void {
  write(KEY_STORAGE, key.trim());
  write(MODEL_STORAGE, model === DEFAULT_MODEL ? '' : model);
}

export function saveGeminiModel(model: string): void {
  write(GEMINI_MODEL_STORAGE, model === DEFAULT_GEMINI_MODEL ? '' : model);
}

/** The estimator to use, or null when the chosen one can't be used yet (no
    Claude key; Gemini while signed out). */
export function currentEstimator(signedIn: boolean): Estimator | null {
  if (savedProvider() === 'gemini') {
    return signedIn ? new GeminiEstimator(savedGeminiModel()) : null;
  }
  const key = savedKey();
  return key ? new AnthropicEstimator(key, savedModel()) : null;
}

/** Why there is no estimator, in words for the Add screen. */
export function noEstimatorReason(): string {
  return savedProvider() === 'gemini'
    ? 'Photo and text estimates use Gemini once you sign in with Google (Targets → Account), or add a Claude key under Targets → AI. Search works without either.'
    : 'Photo and text estimates need a Claude API key. Add one under Targets → AI, or switch to Gemini there; Search works without it.';
}

/** "sk-ant-…a1b2", for showing which key is saved without showing it. */
export function maskKey(key: string): string {
  return key.length > 12 ? `${key.slice(0, 7)}…${key.slice(-4)}` : '••••';
}

export { errorMessage, EstimateError, type Estimator, type Provider } from './types';
export { MODELS, DEFAULT_MODEL } from './anthropic';
export { GEMINI_MODELS, DEFAULT_GEMINI_MODEL } from './gemini';
