// V4 §1: every request an automated suite makes is marked as test traffic, so the runs it creates are
// stored with source = "test" and never appear in the founder's views. Import this first.
const plainFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set("X-Creator-Desk-Source", "test");
  return plainFetch(input, { ...init, headers });
};
export {};
