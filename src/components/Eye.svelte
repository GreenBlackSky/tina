<!--
  Tina's eye: how much of the day's calories is eaten, as one of six
  drawings. A yellow iris all day; the pupil is wide and round when she's
  hungry and narrows to a slit near the target. Over the target the upper
  lid comes down (drowsy), and well over she's asleep.

  She's alive on top of that: she blinks now and then (slow and heavy when
  drowsy, not at all asleep), glances down at the number and the bars, looks
  toward a tap, follows the page down as it scrolls, and after a meal is
  saved looks at the list and gives a slow, pleased blink. With the system's
  "reduce motion" on she stays still.
-->
<script module lang="ts">
  /** How full the day was when the eye was last on screen, to notice a meal
      saved meanwhile (the eye is drawn again when Today comes back). */
  let lastSeen: { date: string; fraction: number } | null = null;
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { eyeState } from '../lib/eye';

  const { fraction, label, date }: { fraction: number; label: string; date: string } = $props();

  const drawing = $derived(eyeState(fraction));
  const ALMOND = 'M6 36Q60 -12 114 36 60 84 6 36Z';
  /** how far the blinking lid comes down, in the 120 × 72 drawing */
  const SHUT = 72;
  const SQUINT = 46;

  let px = $state(0);
  let py = $state(0);
  let lid = $state(0);
  let lidMs = $state(150);
  let svg = $state<SVGSVGElement>();

  /* the pupil can move further when it's a slit than when it's wide */
  const reach = (): number => Math.max(6, 26 - drawing.pupil);

  function look(x: number, y: number): void {
    const max = reach();
    px = Math.max(-max, Math.min(max, x));
    py = Math.max(-6, Math.min(7, y));
  }

  $effect(() => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still) {
      return;
    }
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const later = (fn: () => void, ms: number): void => {
      timers.push(setTimeout(fn, ms));
    };
    const id = (): string => eyeState(fraction).id;

    function blink(twice: boolean): void {
      if (id() === 'asleep') {
        return;
      }
      const slow = id() === 'drowsy';
      const down = slow ? 300 : 150;
      lidMs = down;
      lid = SHUT;
      later(
        () => {
          lidMs = slow ? 460 : 200;
          lid = 0;
        },
        down + (slow ? 260 : 110),
      );
      if (twice) {
        later(() => blink(false), down * 2 + 420);
      }
    }
    function nextBlink(): void {
      const wait = (id() === 'drowsy' ? 6500 : 4000) + Math.random() * 6000;
      later(() => {
        blink(Math.random() < 0.15);
        nextBlink();
      }, wait);
    }
    /* now and then: straight ahead, down at the number, along the bars, aside */
    function glance(): void {
      const max = reach();
      const r = Math.random();
      if (r < 0.3) {
        look(0, 0);
      } else if (r < 0.5) {
        look(0, 5);
      } else if (r < 0.7) {
        look(-max * 0.4, 7);
        later(() => look(max * 0.3, 7), 1000);
      } else if (r < 0.85) {
        look(-max * 0.8, 0);
      } else {
        look(max * 0.8, -2);
      }
    }
    function nextGlance(): void {
      later(
        () => {
          glance();
          nextGlance();
        },
        2600 + Math.random() * 3400,
      );
    }

    /* a tap anywhere: she looks toward it */
    function onTap(event: PointerEvent): void {
      const box = svg?.getBoundingClientRect();
      if (!box) {
        return;
      }
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      const distance = Math.max(1, Math.hypot(dx, dy));
      const pull = Math.min(1, distance / 120);
      look((dx / distance) * reach() * pull, (dy / distance) * 7 * pull);
    }
    /* scrolling down the page: her gaze follows */
    function onScroll(): void {
      look(px * 0.5, 2 + Math.min(1, window.scrollY / 400) * 5);
    }

    /* a meal saved since she last looked: she looks at the list, pleased
       (read untracked, so this effect runs once, when the eye appears) */
    const before = lastSeen;
    const fuller = untrack(() => before?.date === date && fraction > before.fraction);
    if (fuller && untrack(id) !== 'asleep') {
      later(() => look(-2, 7), 300);
      later(() => {
        lidMs = 500;
        lid = SQUINT;
        later(() => {
          lidMs = 560;
          lid = 0;
        }, 1100);
      }, 1400);
    }

    nextBlink();
    nextGlance();
    window.addEventListener('pointerdown', onTap, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
      window.removeEventListener('pointerdown', onTap);
      window.removeEventListener('scroll', onScroll);
    };
  });

  /* remember how full the day looked, for the next time Today is drawn */
  $effect(() => {
    lastSeen = { date, fraction };
  });
</script>

<svg
  bind:this={svg}
  class="eye"
  viewBox="0 0 120 72"
  role="img"
  aria-label={label}
  data-eye={drawing.id}
>
  <defs>
    <clipPath id="eye-clip"><path d={ALMOND} /></clipPath>
  </defs>
  {#if drawing.id === 'asleep'}
    <path
      d="M8 36Q60 64 112 36"
      fill="none"
      stroke="var(--pupil)"
      stroke-width="3"
      stroke-linecap="round"
    />
    <path
      d="M8 36Q60 64 112 36"
      fill="none"
      stroke="var(--over)"
      stroke-width="1.5"
      stroke-linecap="round"
    />
    <text class="z z1" x="98" y="20" font-size="13" fill="var(--muted)">z</text>
    <text class="z z2" x="106" y="11" font-size="10" fill="var(--muted)">z</text>
  {:else}
    <g clip-path="url(#eye-clip)">
      <rect width="120" height="72" fill="var(--accent)" />
      <g class="pupil" style="transform: translate({px}px, {py}px)">
        <ellipse
          cx="60"
          cy={drawing.lid ? 38 : 36}
          rx={drawing.pupil}
          ry="22"
          fill="var(--pupil)"
        />
        {#if drawing.glint}
          <circle cx={60 + drawing.pupil * 0.4} cy="27" r="3" fill="var(--ink)" opacity="0.65" />
        {/if}
      </g>
      {#if drawing.lid}
        <path d="M0 0H120V36H114Q60 26 6 36H0Z" fill="var(--fur)" />
      {/if}
      <path
        class="blink"
        d="M-6 -90H126V0Q60 16 -6 0Z"
        fill="var(--fur)"
        style="transform: translateY({lid}px); transition-duration: {lidMs}ms"
      />
    </g>
    {#if drawing.lid}
      {#if lid < SQUINT}
        <path d="M6 36Q60 26 114 36" fill="none" stroke="var(--pupil)" stroke-width="3" />
      {/if}
      <path d="M6 36Q60 84 114 36" fill="none" stroke="var(--pupil)" stroke-width="2.5" />
    {:else}
      <path d={ALMOND} fill="none" stroke="var(--pupil)" stroke-width="2.5" />
    {/if}
  {/if}
</svg>

<style>
  .pupil {
    transition: transform 0.65s cubic-bezier(0.3, 0.7, 0.3, 1);
  }
  .blink {
    transition-property: transform;
    transition-timing-function: ease-in-out;
  }
  .z {
    animation: drift 3.2s ease-in-out infinite;
  }
  .z2 {
    animation-delay: -1.6s;
  }
  @keyframes drift {
    50% {
      transform: translateY(-3px);
      opacity: 0.45;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pupil,
    .blink {
      transition: none;
    }
    .z {
      animation: none;
    }
  }
</style>
