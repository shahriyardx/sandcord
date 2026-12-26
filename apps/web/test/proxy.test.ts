import { expect, test } from "bun:test";
import { devOrigin } from "../vite.config.ts";

test("the development proxy changes the origin of its own page only", () => {
  expect(devOrigin("http://localhost:5173", "localhost:5173")).toBe("http://127.0.0.1:4500");
  expect(devOrigin("https://bad.example", "localhost:5173")).toBe("https://bad.example");
  expect(devOrigin(undefined, "localhost:5173")).toBeUndefined();
});
