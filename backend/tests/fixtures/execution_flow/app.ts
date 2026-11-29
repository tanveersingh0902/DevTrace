import express from "express";
import { start as handle } from "./service";
import * as service from "./service";

const app = express();
app.get("/users", handle);
app.post("/users", () => service.start());

class Server {
  static listen() { handle(); }
}
Server.listen();
function shadow(handle: Function) { handle(); }
function unknown(key: string) { service[key](); missing(); }
