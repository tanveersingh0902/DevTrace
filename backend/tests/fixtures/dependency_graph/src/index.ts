import "./side_effect";
import Logger, { log as writeLog } from "./logger";
import * as math from "./math";
import type { AppConfig as ConfigOptions } from "@app/config";
import React from "react";
import { Injectable } from "@angular/core/testing";
import { ghost } from "./missing_module";

export function bootstrap(cfg: ConfigOptions) {
  writeLog(String(math.add(cfg.port, 1)));
  return new Logger();
}
