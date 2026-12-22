export const stops = [0, 0.5, 1];
export function ease(t: number) {
  return t * t * (3 - 2 * t);
}
