// Prepares an example project and opens its collection: `npm run example` for
// web and mobile, `npm run example:swiftui` for iPhone and `npm run example:mac` for
// the Mac (both need a Mac with Xcode).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** One checked-in Swift prototype each: its project and id. @type {Record<string, [string, string] | undefined>} */
const swift = { swiftui: ["garden", "watering"], mac: ["calendar", "calendar"] };
const [folder, id] = swift[process.argv[2] ?? ""] ?? ["shop", null];
const project = fileURLToPath(new URL(`./${folder}`, import.meta.url));
const cli = fileURLToPath(new URL("../skills/design-prototype/scripts/proto.mjs", import.meta.url));

/** @param {string} command @param {string[]} args */
function run(command, args) {
  console.log(`\n> ${[command === process.execPath ? "proto" : command, ...args.filter((a) => a !== cli)].join(" ")}`);
  const { status } = spawnSync(command, args, { cwd: project, stdio: "inherit", shell: process.platform === "win32" });
  if (status) process.exit(status);
}
const proto = (/** @type {string[]} */ ...args) => run(process.execPath, [cli, ...args]);

if (id) proto("check", id);
else {
  run("npm", ["install", "--no-audit", "--no-fund"]);
  proto("add-system", "shadcn");
  proto("add-system", "paper");
  proto("find", "--platform", "web");
  proto("confirm", "project", "--all");
  for (const id of ["refund-desk", "class-booking", "restock", "gift-box", "shelf-count"]) proto("check", id);
}
proto("serve");
