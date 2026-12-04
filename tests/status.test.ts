import * as assert from "node:assert/strict";
import { readingStatusPatch } from "../src/remarkable/status";
import { applyUserPatch, Properties } from "../src/books";
import { position as devicePosition } from "../src/remarkable/model";
const position = (percent: number) => ({
  page: percent === 0 ? 1 : percent === 100 ? 3 : 2,
  count: 3,
  percent,
});
let count = 0;
function test(name: string, fn: () => void) {
  fn();
  count++;
  console.log("PASS " + name);
}
test("First valid snapshot classifies only the new/unset/default state", () => {
  for (const [percent, status] of [
    [0, "To read"],
    [12.3, "Reading"],
    [100, "Finished"],
  ] as const) {
    const patch = readingStatusPatch(
      { status: "To read", "status-source": "default" },
      position(percent),
    );
    assert.equal(patch.status, status);
    assert.equal(patch["remarkable-progress-initialized"], true);
  }
  assert.equal(readingStatusPatch({}, position(100)).status, "Finished");
});
test("Missing first position stays uninitialized until a valid position arrives", () => {
  const p: Properties = { status: "To read", "status-source": "default" };
  assert.deepEqual(readingStatusPatch(p), {});
  Object.assign(p, readingStatusPatch(p, position(60)));
  assert.equal(p.status, "Reading");
});
test("Manual and unknown existing statuses survive initial classification", () => {
  for (const status of [
    "To read",
    "Reading",
    "Finished",
    "Paused",
    "Abandoned",
    "Custom state",
  ]) {
    const p: Properties = { status, "status-source": "manual" };
    Object.assign(p, readingStatusPatch(p, position(100)));
    assert.equal(p.status, status);
    assert.equal(p["remarkable-progress-initialized"], true);
  }
  assert.equal(
    readingStatusPatch({ status: "To read" }, position(100)).status,
    undefined,
  );
});
test("Later 0-to-positive movement starts only To read; even 0-to-100 starts Reading", () => {
  for (const percent of [1, 25, 100])
    assert.equal(
      readingStatusPatch(
        {
          status: "To read",
          "remarkable-progress-initialized": true,
          "remarkable-progress": 0,
        },
        position(percent),
      ).status,
      "Reading",
    );
  for (const status of ["Reading", "Finished", "Paused", "Abandoned", "Other"])
    assert.deepEqual(
      readingStatusPatch(
        {
          status,
          "remarkable-progress-initialized": true,
          "remarkable-progress": 0,
        },
        position(50),
      ),
      {},
    );
});
test("Later completion, reread/reset, unchanged and nonzero positions do not set a status", () => {
  for (const [before, after] of [
    [50, 100],
    [100, 0],
    [10, 30],
    [0, 0],
  ])
    assert.deepEqual(
      readingStatusPatch(
        {
          status: "To read",
          "remarkable-progress-initialized": true,
          "remarkable-progress": before,
        },
        position(after),
      ),
      {},
    );
});
test("Manual selection before first position is tracked; no events or dates are manufactured", () => {
  const p: Properties = {
    status: "To read",
    "status-source": "default",
    rating: 4.5,
    custom: "keep",
  };
  applyUserPatch(p, { status: "Paused" });
  Object.assign(p, readingStatusPatch(p, position(100)));
  assert.equal(p.status, "Paused");
  assert.equal(p["status-source"], "manual");
  assert.equal(p.rating, 4.5);
  assert.equal(p.custom, "keep");
  assert.equal(p.finished, undefined);
  assert.equal(p["reading-history"], undefined);
});
test("Only actual endpoints classify as To read or Finished, even in very long books", () => {
  const pages = Array.from({ length: 2501 }, (_, index) => String(index));
  for (const [index, percent, status] of [
    [0, 0, "To read"],
    [1, 0.1, "Reading"],
    [2499, 99.9, "Reading"],
    [2500, 100, "Finished"],
  ] as const) {
    const snapshot = devicePosition({ pages }, { lastOpenedPage: index });
    assert.equal(snapshot?.percent, percent);
    assert.equal(readingStatusPatch({}, snapshot).status, status);
  }
  assert.equal(readingStatusPatch({}, position(0)).status, "To read");
  assert.equal(
    readingStatusPatch({}, { page: 1, count: 1, percent: 0 }).status,
    "To read",
  );
  const oldSnapshot = {
    status: "To read",
    "remarkable-progress-initialized": true,
    "remarkable-progress": 0,
    "remarkable-page": 2,
    "remarkable-page-count": 2501,
  };
  const next = { page: 3, count: 2501, percent: 0.1 };
  assert.deepEqual(readingStatusPatch(oldSnapshot, next), {});
  assert.equal(
    readingStatusPatch({ ...oldSnapshot, "remarkable-page": 1 }, next).status,
    "Reading",
  );
});
console.log(`${count} reading-status policy tests passed`);
