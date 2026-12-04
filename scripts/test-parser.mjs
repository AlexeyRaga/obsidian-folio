/** Run retained upstream parser assertions against the hardened runtime copies. */
import { build } from "esbuild";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
const shim = `import assert from 'node:assert/strict';export const describe=(_name,fn)=>fn();let count=0;export const test=(name,fn)=>{fn();count++;console.log('PASS upstream '+name);};test.each=rows=>(name,fn)=>{for(const row of rows)test(name,()=>fn(...row));};export const expect=value=>({toBe:expected=>assert.equal(value,expected),toEqual:expected=>assert.deepEqual(value,expected),toBeUndefined:()=>assert.equal(value,undefined),toHaveLength:expected=>assert.equal(value.length,expected),toThrow:expected=>assert.throws(value,error=>expected===undefined||String(error).includes(expected))});process.on('beforeExit',()=>console.log(count+' retained parser tests passed'));`;
const root = await mkdtemp(join(tmpdir(), "jacket-parser-"));
await writeFile(join(root, "shim.ts"), shim);
const output = join(root, "tests.cjs");
const result = await build({
  stdin: {
    contents: 'import "rm5-tests";import "rm6-tests";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  write: false,
  plugins: [
    {
      name: "retained-source",
      setup(b) {
        b.onResolve({ filter: /^bun:test$/ }, () => ({
          path: join(root, "shim.ts"),
        }));
        b.onResolve({ filter: /^rm[56]-tests$/ }, (args) => ({
          path: args.path.slice(0, 3),
          namespace: "upstream-tests",
        }));
        b.onLoad(
          { filter: /.*/, namespace: "upstream-tests" },
          async (args) => ({
            contents: await readFile(
              `upstream/rmapi-js/src/${args.path}.spec.ts`,
              "utf8",
            ),
            loader: "ts",
            resolveDir: process.cwd(),
          }),
        );
        b.onResolve({ filter: /^\.\/(rm5|rm6|codes)\.js$/ }, (args) => ({
          path: join(
            process.cwd(),
            "src/remarkable/parser",
            args.path.slice(2, -3) + ".ts",
          ),
        }));
        b.onResolve({ filter: /^\.\/raw\.js$/ }, () => ({
          path: join(process.cwd(), "tests/parser-dispatch.ts"),
        }));
      },
    },
  ],
});
await writeFile(output, result.outputFiles[0].contents);
execFileSync(process.execPath, [output], { stdio: "inherit" });
