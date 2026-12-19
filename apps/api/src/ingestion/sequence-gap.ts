/**
 * Pure: decides whether messages were never delivered to us.
 *
 * The simulator increments `sequence` by 1 per message and restarts at 1 when it restarts,
 * so a sequence at or below the last one seen is a redelivery or a restart, never a gap.
 */
export interface Gap {
  fromSequence: number;
  toSequence: number;
  missingCount: number;
}

export function detectGap(lastSequence: number | null, sequence: number): Gap | null {
  if (lastSequence === null) return null; // first message we ever see for this monitor
  if (sequence <= lastSequence + 1) return null; // in order, redelivered, or restarted
  return {
    fromSequence: lastSequence + 1,
    toSequence: sequence - 1,
    missingCount: sequence - lastSequence - 1,
  };
}
