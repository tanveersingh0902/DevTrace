import { languageFor } from "./highlight";

describe("languageFor", () => {
  it("maps every analysed language family to a bundled grammar", () => {
    expect(languageFor("src/app.py")).toBe("python");
    expect(languageFor("typings/api.PYI")).toBe("python");
    expect(languageFor("src/view.jsx")).toBe("tsx");
    expect(languageFor("src/index.mjs")).toBe("javascript");
    expect(languageFor("package.json")).toBe("json");
    expect(languageFor("src/app.ts")).toBe("typescript");
    expect(languageFor(null)).toBe("typescript");
  });
});
