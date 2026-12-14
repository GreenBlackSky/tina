/* Whatever turns a photo or a description into numbers: Claude through the
   Anthropic API with your own key (anthropic.ts), or Gemini through Firebase
   AI Logic on the app's own Firebase project (gemini.ts). The rest of the app
   only sees this interface, so models can change without touching the
   screens. */

export interface EstimateOptions {
  /** photos to send along with the prompt (JPEG) */
  images?: Blob[];
  /** to stop a request when "Stop" is tapped */
  signal?: AbortSignal;
}

export interface Estimator {
  /** for the settings screen, e.g. "Claude (claude-sonnet-5-5)" */
  readonly name: string;
  /** whether photos can be sent */
  readonly canImages: boolean;
  /** Send a prompt; resolves to the JSON object the model answered with. */
  json(prompt: string, options?: EstimateOptions): Promise<unknown>;
}

/** Things that can go wrong, by code; errorMessage() turns them into words. */
export type EstimateErrorCode =
  | 'no_key'
  | 'invalid_key'
  | 'permission'
  | 'billing'
  | 'rate_limited'
  | 'overloaded'
  | 'image_rejected'
  | 'refused'
  | 'invalid_json'
  | 'empty_completion'
  | 'network'
  | 'cancelled'
  | 'not_enabled'
  | 'daily_limit'
  | 'app_check'
  | 'unknown';

export type Provider = 'claude' | 'gemini';

export class EstimateError extends Error {
  constructor(
    readonly code: EstimateErrorCode,
    message: string,
    readonly provider: Provider = 'claude',
  ) {
    super(message);
  }
}

/** What to tell the person, in plain words ('' when they cancelled). */
export function errorMessage(error: unknown): string {
  const code = error instanceof EstimateError ? error.code : 'unknown';
  if (error instanceof EstimateError && error.provider === 'gemini') {
    return geminiMessage(code);
  }
  switch (code) {
    case 'cancelled':
      return '';
    case 'no_key':
      return 'Photo and text estimates need a Claude API key. Add one under Targets → AI. You can still add foods with Search.';
    case 'invalid_key':
      return 'Your Claude API key was refused. Check it under Targets → AI.';
    case 'permission':
      return 'This API key isn’t allowed to use that model. Pick another model under Targets → AI.';
    case 'billing':
      return 'Your Anthropic account is out of credit. Add credit in the Anthropic Console, then try again.';
    case 'rate_limited':
      return 'You’ve hit a usage limit for now. Try again in a little while.';
    case 'overloaded':
      return 'Claude is busy right now. Try again in a minute.';
    case 'image_rejected':
      return 'That image couldn’t be used. Try a JPEG or PNG photo.';
    case 'refused':
      return 'Claude couldn’t help with that input. Try a different photo or description.';
    case 'invalid_json':
    case 'empty_completion':
      return 'The answer came back garbled. Tap the button to try again.';
    case 'network':
      return 'Couldn’t reach Claude. Check your connection and try again.';
    default:
      return 'Something went wrong reaching Claude. Tap the button to try again.';
  }
}

function geminiMessage(code: EstimateErrorCode): string {
  switch (code) {
    case 'cancelled':
      return '';
    case 'not_enabled':
      return 'Gemini isn’t turned on for this app yet (Firebase console → AI Logic). Until then, use a Claude key under Targets → AI, or Search.';
    case 'permission':
      return 'Gemini refused this request. Try another model under Targets → AI.';
    case 'app_check':
      return 'Gemini didn’t accept this copy of the app (App Check). On the dev server, add the debug token from the browser console in the Firebase console. Until then, use Claude or Search.';
    case 'daily_limit':
      return 'Gemini’s free daily limit is used up. Try again tomorrow, or switch model or to Claude under Targets → AI.';
    case 'rate_limited':
      return 'Gemini is getting too many requests right now. Wait a minute and try again, or pick another model under Targets → AI.';
    case 'overloaded':
      return 'Gemini is busy or slow right now. Try again in a minute, or pick another model under Targets → AI.';
    case 'image_rejected':
      return 'That image couldn’t be used. Try a JPEG or PNG photo.';
    case 'refused':
      return 'Gemini couldn’t help with that input. Try a different photo or description.';
    case 'invalid_json':
    case 'empty_completion':
      return 'The answer came back garbled. Tap the button to try again.';
    case 'network':
      return 'Couldn’t reach Gemini. Check your connection and try again.';
    default:
      return 'Something went wrong reaching Gemini. Tap the button to try again.';
  }
}
