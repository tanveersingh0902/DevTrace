/** Workspace contract tests use desktop panels; mobile sheets have Playwright coverage. */
const original = window.matchMedia;
beforeAll(() => {
  window.matchMedia = query => ({ ...original(query), matches: /min-width: (768|1024|1280)px/.test(query) });
});
afterAll(() => { window.matchMedia = original; });
