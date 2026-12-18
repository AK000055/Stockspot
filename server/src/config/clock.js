let currentClock = () => Date.now();

export function now() {
  return currentClock();
}

export function setClockForTests(clockFn) {
  if (typeof clockFn !== "function") {
    throw new TypeError("Clock implementation must be a function");
  }
  currentClock = clockFn;
}

export function resetClockForTests() {
  currentClock = () => Date.now();
}
