// Prepares the example shop and opens its collection: `npm run example`.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const shop = fileURLToPath(new URL("./shop", import.meta.url));
const proto = fileURLToPath(new URL("../skills/design-prototype/scripts/proto.mjs", import.meta.url));

/** @param {string} command @param {string[]} args */
function run(command, args) {
  console.log(`\n> ${[command === process.execPath ? "proto" : command, ...args.filter((a) => a !== proto)].join(" ")}`);
  const { status } = spawnSync(command, args, { cwd: shop, stdio: "inherit", shell: process.platform === "win32" });
  if (status) process.exit(status);
}

run("npm", ["install", "--no-audit", "--no-fund"]);
run(process.execPath, [proto, "add-system", "shadcn"]);
run(process.execPath, [proto, "add-system", "paper"]);
run(process.execPath, [proto, "add-system", "project", "--platform", "web", "--dir", "src/components"]);
for (const id of ["refund-desk", "class-booking", "restock"]) run(process.execPath, [proto, "check", id]);
run(process.execPath, [proto, "serve"]);
