import type { AIError, GenerateContentResult } from 'firebase/ai';
import type { FirebaseApp } from 'firebase/app';
import { appCheck, firebaseConfig } from '../firebase-config';
import { extractJson, toBase64 } from './anthropic';
import { EstimateError, type EstimateOptions, type Estimator } from './types';

/* Gemini through Firebase AI Logic. The request goes to Google through the
   app's own Firebase project, so there is no key to set up: it runs on the
   project's quota (the free Gemini Developer API tier, with daily limits).
   To keep strangers from using that up, the app offers Gemini only to
   someone signed in (index.ts), and App Check (below), enforced for AI
   Logic in the Firebase console, is the real lock.

   On the free tier Google may use what is sent to improve its products.
   AI Logic has to be turned on once in the Firebase console (AI Logic →
   Get started → Gemini Developer API); until then requests fail with
   'not_enabled'. Firebase's AI module is loaded only when first used. */

export const GEMINI_MODELS: Array<{ id: string; label: string }> = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen — newest (default)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash — fast' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite — fastest, lightest' },
];
export const DEFAULT_GEMINI_MODEL = GEMINI_MODELS[0].id;

/** how long to wait for an answer (a photo usually takes a few seconds) */
const TIMEOUT_MS = 90_000;

type Generate = (
  parts: Array<string | { inlineData: { mimeType: string; data: string } }>,
  signal?: AbortSignal,
) => Promise<GenerateContentResult>;

const models = new Map<string, Promise<Generate>>();

let appCheckStarted = false;

/** App Check: each request carries a token showing it comes from this app
    on its real address (reCAPTCHA checks the page, invisibly). The dev
    server isn't a registered address, so there the SDK makes a debug token
    instead and prints it in the console once; registered in the Firebase
    console (App Check → Apps → Manage debug tokens), it lets that browser
    through. */
async function startAppCheck(app: FirebaseApp): Promise<void> {
  if (appCheckStarted || !appCheck.siteKey) {
    return;
  }
  appCheckStarted = true;
  const host = location.hostname;
  if (!host.endsWith('.web.app') && !host.endsWith('.firebaseapp.com')) {
    (self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  const mod = await import('firebase/app-check');
  mod.initializeAppCheck(app, {
    provider:
      appCheck.provider === 'enterprise'
        ? new mod.ReCaptchaEnterpriseProvider(appCheck.siteKey)
        : new mod.ReCaptchaV3Provider(appCheck.siteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

function load(model: string): Promise<Generate> {
  let loading = models.get(model);
  if (!loading) {
    loading = (async () => {
      const [{ initializeApp }, ai] = await Promise.all([
        import('firebase/app'),
        import('firebase/ai'),
      ]);
      /* the same app sign-in uses: initializeApp returns it when the
         settings match */
      const app = initializeApp(firebaseConfig);
      await startAppCheck(app);
      const service = ai.getAI(app, { backend: new ai.GoogleAIBackend() });
      const generative = ai.getGenerativeModel(service, {
        model,
        generationConfig: { responseMimeType: 'application/json' },
      });
      return (parts, signal) => generative.generateContent(parts, { signal, timeout: TIMEOUT_MS });
    })();
    loading.catch(() => models.delete(model)); // e.g. offline: try again next time
    models.set(model, loading);
  }
  return loading;
}

/** Map what Firebase's AI module threw to one of our codes. */
function errorFor(e: unknown): EstimateError {
  const error = e as Partial<AIError> & Error;
  if (error?.name === 'AbortError') {
    /* "Stop" is handled before this: here the SDK gave up waiting */
    return new EstimateError('overloaded', 'No answer in time', 'gemini');
  }
  if (error?.code === 'api-not-enabled') {
    return new EstimateError('not_enabled', error.message, 'gemini');
  }
  const status = error?.customErrorData?.status;
  const message = String(error?.message ?? e);
  if (status === 429) {
    /* a 429 is either a quota running out (the details name it, e.g.
       "…PerDay…" or "…PerMinute…") or Google's shared free-tier capacity
       being busy */
    const details = message + JSON.stringify(error?.customErrorData?.errorDetails ?? '');
    return new EstimateError(
      /per ?day/i.test(details) ? 'daily_limit' : 'rate_limited',
      message,
      'gemini',
    );
  }
  if (status === 503 || status === 500) {
    return new EstimateError('overloaded', message, 'gemini');
  }
  if (/app check/i.test(message)) {
    return new EstimateError('app_check', message, 'gemini');
  }
  if (status === 401 || status === 403) {
    return new EstimateError('permission', message, 'gemini');
  }
  if (status === 400 && message.toLowerCase().includes('image')) {
    return new EstimateError('image_rejected', message, 'gemini');
  }
  if (!status && (error?.code === 'error' || error instanceof TypeError)) {
    return new EstimateError('network', message, 'gemini');
  }
  return new EstimateError('unknown', message.slice(0, 300), 'gemini');
}

const BLOCKED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'IMAGE_SAFETY']);

export class GeminiEstimator implements Estimator {
  readonly canImages = true;

  constructor(private readonly model: string = DEFAULT_GEMINI_MODEL) {}

  get name(): string {
    return `Gemini (${this.model})`;
  }

  async json(prompt: string, options: EstimateOptions = {}): Promise<unknown> {
    if (options.signal?.aborted) {
      throw new EstimateError('cancelled', 'Stopped', 'gemini');
    }
    const images = await Promise.all(
      (options.images ?? []).map(async (image) => ({
        inlineData: { mimeType: image.type || 'image/jpeg', data: await toBase64(image) },
      })),
    );
    let result: GenerateContentResult;
    try {
      const generate = await load(this.model);
      result = await generate([...images, prompt], options.signal);
    } catch (e) {
      if (options.signal?.aborted) {
        throw new EstimateError('cancelled', 'Stopped', 'gemini');
      }
      throw errorFor(e);
    }
    const reply = result.response;
    const candidate = reply.candidates?.[0];
    if (reply.promptFeedback?.blockReason || BLOCKED.has(candidate?.finishReason ?? '')) {
      throw new EstimateError('refused', 'Gemini declined', 'gemini');
    }
    const text = (candidate?.content?.parts ?? [])
      .map((part) => ('text' in part && !('thought' in part && part.thought) ? part.text : ''))
      .join('');
    if (!text.trim()) {
      throw new EstimateError('empty_completion', 'Empty reply', 'gemini');
    }
    return extractJson(text);
  }
}
