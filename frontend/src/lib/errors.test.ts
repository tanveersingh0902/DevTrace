import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { errorMessage } from "./errors";

const config = { headers: {} } as InternalAxiosRequestConfig;
const reply = (status: number, data: unknown = {}, headers: Record<string, string> = { "x-request-id": "r" }) =>
  new AxiosError("HTTP error", undefined, config, undefined, { data, status, statusText: "", headers, config });

it("explains an untrusted page origin instead of a permission problem", () => {
  expect(errorMessage(reply(403, { code: "csrf_failed" }))).toMatch(/CORS_ORIGINS/);
  expect(errorMessage(reply(403))).toBe("Your account does not have permission for this action.");
});

it("separates an unreachable API from a real server error", () => {
  expect(errorMessage(new AxiosError("Network Error", "ERR_NETWORK", config))).toMatch(/could not be reached/);
  expect(errorMessage(new AxiosError("timeout", "ECONNABORTED", config))).toMatch(/did not respond in time/);
  // The dev proxy answers 5xx without the API's request ID when the API is down.
  expect(errorMessage(reply(502, "", {}))).toMatch(/could not be reached/);
  expect(errorMessage(reply(500, {}))).toMatch(/could not be completed/);
  // Cross-origin deployments cannot read X-Request-ID; the problem body still identifies an API error.
  expect(errorMessage(reply(500, { code: "internal_error" }, {}))).toMatch(/could not be completed/);
});
