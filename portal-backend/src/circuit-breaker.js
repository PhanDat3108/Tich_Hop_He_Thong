export const DEFAULT_FAILURE_THRESHOLD = 3;
export const DEFAULT_COOLDOWN_MS = 10000;

// One instance per upstream per Portal process. Only lookup traffic drives recovery.
export function createCircuitBreaker({ failureThreshold, cooldownMs, now, onStateChange }) {
  let state = 'closed';
  let failures = 0;
  let nextProbeAt = 0;
  let generation = 0;

  function transition(next) {
    state = next;
    generation++;
    failures = 0;
    if (next === 'open') nextProbeAt = now() + cooldownMs;
    onStateChange(next);
  }

  return async function run(operation) {
    if (state === 'half-open' || (state === 'open' && now() < nextProbeAt)) {
      return { ok: false, kind: 'circuit_open' };
    }
    // Claim the sole recovery probe before awaiting any I/O.
    if (state === 'open') transition('half-open');
    const startedIn = generation;
    let unavailable = true;
    try {
      const result = await operation();
      unavailable = result.kind === 'network' || result.kind === 'timeout' ||
        result.status >= 500 || result.status === 429;
      return result;
    } finally {
      // An old in-flight response must not change a circuit that has since reopened or recovered.
      if (generation === startedIn) {
        if (unavailable) {
          failures++;
          if (state === 'half-open' || failures >= failureThreshold) transition('open');
        } else if (state === 'half-open') {
          transition('closed');
        } else {
          failures = 0;
        }
      }
    }
  };
}
