import { flightFrames } from '../data/flight.ts';

/**
 * Throws a paper plane (approved) or a paper ball (rejected) from the reply card to its tab. Decoration only: it says
 * where the reply went, and nothing waits for it.
 */
export function fly(kind: 'plane' | 'ball', from: Element | null | undefined, to: Element | null) {
  if (!from || !to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const flyer = document.createElement('div');
  flyer.className = `flyer flyer-${kind}`;
  flyer.setAttribute('aria-hidden', 'true');
  document.body.append(flyer);
  const flight = flyer.animate(flightFrames(from.getBoundingClientRect(), to.getBoundingClientRect()), {
    duration: 900,
    easing: 'cubic-bezier(0.45, 0, 0.35, 1)',
  });
  flight.onfinish = () => {
    flyer.remove();
    to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });
  };
  flight.oncancel = () => flyer.remove();
}
