export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const centre = (box: Box) => [box.left + box.width / 2, box.top + box.height / 2] as const;

/** An arc from the middle of one box to the middle of another, shrinking as it goes. */
export function flightFrames(from: Box, to: Box) {
  const [x1, y1] = centre(from);
  const [x2, y2] = centre(to);
  // The turning point is above both ends, so it reads as a throw and not a slide.
  const [midX, midY] = [(x1 + x2) / 2, Math.min(y1, y2) - 90];
  const frame = (x: number, y: number, scale: number, turn: number, opacity: number, offset: number) => ({
    transform: `translate(${x}px, ${y}px) scale(${scale}) rotate(${turn}deg)`,
    opacity,
    offset,
  });
  return [frame(x1, y1, 1, 0, 1, 0), frame(midX, midY, 1.15, -14, 1, 0.5), frame(x2, y2, 0.35, -28, 0, 1)];
}
