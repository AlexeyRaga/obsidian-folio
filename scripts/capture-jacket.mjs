/** Stable screenshots of the fixed test vault through Obsidian's developer CLI. */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const name = process.argv[2];
if (!/^[a-z0-9-]+$/.test(name ?? ""))
  throw new Error("Supply a screenshot name");
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 15000,
    maxBuffer: 8 * 1024 * 1024,
  }).trim();
assert.equal(
  cli("vault", "info=path").replace(/^\/private\/tmp\//, "/tmp/"),
  "/tmp/Folio-Test-Vault",
);
cli(
  "eval",
  "code=await Promise.race([new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))),new Promise(r=>setTimeout(r,500))]);true",
);
const params = { format: "png", captureBeyondViewport: false };
if (name === "toolbar") {
  const raw = cli(
    "eval",
    'code=JSON.stringify((()=>{const r=document.querySelector(".jacket-view-filters").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:2};})())',
  );
  params.clip = JSON.parse(raw.slice(3));
}
const result = JSON.parse(
  cli(
    "dev:cdp",
    "method=Page.captureScreenshot",
    `params=${JSON.stringify(params)}`,
  ),
);
const path = `/tmp/jacket-0.3-${name}.png`;
await writeFile(path, Buffer.from(result.data, "base64"));
console.log(path);
