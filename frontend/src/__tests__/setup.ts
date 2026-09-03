import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// The app smoke tests mount the real tree — router, React Query, lazily
// loaded route chunks and Recharts. Testing Library waits 1s by default,
// which a cold first paint exceeds when the five test files run in
// parallel, so the suite failed intermittently at ~50%. Raising the async
// query budget changes only how long a query waits, never what it asserts.
configure({ asyncUtilTimeout: 5000 });

// Testing Library only auto-registers cleanup when vitest globals are enabled.
// Without this every test queries the previous test's DOM as well as its own.
afterEach(cleanup);

// Radix and Recharts both measure layout; jsdom reports zero for everything.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
