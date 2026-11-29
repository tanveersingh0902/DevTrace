export default class Logger {
  info(msg: string) {
    return msg;
  }
}

export function log(msg: string) {
  return msg;
}

export * from "./utils";
export { add as sum } from "./math";
