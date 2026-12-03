import { startMockServer } from "./mock-api.mjs";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

// Supply a locally installed Lighthouse CLI and an output path. The server is always loopback.
const [cli, output] = process.argv.slice(2);
if (!cli || !output) throw new Error("Expected lighthouse CLI path and report.json path");
const { server, origin } = await startMockServer({ dist: "dist" });
const route = "/projects/aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa/repositories/cccccccc-cccc-4ccc-bccc-cccccccccccc/runs/11111111-1111-4111-b111-111111111111";
try {
  const child = spawn(process.execPath, [cli, origin + route, "--quiet", "--chrome-flags=--headless=new",
    "--only-categories=performance,accessibility", "--output=json", "--output-path=" + resolve(output)], { stdio: "inherit" });
  const code = await new Promise((done, reject) => { child.on("error", reject); child.on("exit", done); });
  if (code !== 0) throw new Error("Lighthouse exited " + code);
  const report = JSON.parse(await readFile(output, "utf8"));
  if (report.runtimeError || !report.finalDisplayedUrl.endsWith(route)) throw new Error("Explorer navigation failed");
  console.log(JSON.stringify({ performance: report.categories.performance.score * 100,
    accessibility: report.categories.accessibility.score * 100, lcpMs: report.audits["largest-contentful-paint"].numericValue }));
} finally {
  server.closeAllConnections();
  server.close();
}
