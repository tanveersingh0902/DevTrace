import path = require("node:path");

export function joinPath(a: string, b: string) {
  return a + path.sep + b;
}
