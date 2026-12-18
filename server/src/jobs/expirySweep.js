import { runExpirySweepOnce } from "../services/expiryService.js";

export { runExpirySweepOnce };

export function startExpirySweep({
  intervalMs = 60000,
  batchSize = 100,
} = {}) {
  let running = false;

  const timer = setInterval(async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      await runExpirySweepOnce(batchSize);
    } catch (err) {
      console.error("Expiry sweep failed:", err?.message || "Unknown error");
    } finally {
      running = false;
    }
  }, intervalMs);

  timer.unref?.();

  return function stopExpirySweep() {
    clearInterval(timer);
  };
}
