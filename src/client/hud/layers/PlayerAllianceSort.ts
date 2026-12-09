import { PlayerView } from "../../view";

/** 10 simulation ticks per second, used for the alliance countdown labels. */
export const TICKS_PER_SECOND = 10;

/**
 * Sort allies so the alliance that expires soonest comes first; ties and
 * allies without expiry info fall back to a locale-aware name comparison.
 * `remainingSecondsFor` returns null when an ally has no expiry.
 */
export function sortAlliesByExpiry(
  allies: readonly PlayerView[],
  remainingSecondsFor: (ally: PlayerView) => number | null,
): PlayerView[] {
  const nameCollator = new Intl.Collator(undefined, { sensitivity: "base" });
  return [...allies].sort((a, b) => {
    const remainingA = remainingSecondsFor(a) ?? Infinity;
    const remainingB = remainingSecondsFor(b) ?? Infinity;
    if (remainingA !== remainingB) return remainingA - remainingB;
    return nameCollator.compare(a.displayName(), b.displayName());
  });
}
