import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps dashboard styles from forcing text to uppercase", () => {
  const uppercaseStyle = /\b(?:text-transform|textTransform)["']?\s*:\s*["'`]?uppercase\b/i;
  const files = globSync("src/dashboard/**/*.{css,html,js,jsx,ts,tsx}");
  const offenders = files.filter((path) => uppercaseStyle.test(readFileSync(path, "utf8")));

  expect(offenders).toEqual([]);
});
