// What differs between the two kinds of SwiftUI prototype: iPhone and Mac. The
// rest of this folder works for both and takes the platform as a parameter.
import fs from "node:fs";
import path from "node:path";
import { phoneFor, runtime } from "./simulator.mjs";
import { must, spawnText } from "./tools.mjs";

export const IPHONE = "swiftui";
export const MAC = "swiftui-mac";
export const isMac = (/** @type {string} */ platform) => platform === MAC;

/**
 * @typedef {object} Target
 * @property {string} device  For messages.
 * @property {string} os  Its name in availability attributes.
 * @property {string} sdk  Its name for xcrun.
 * @property {string} destination  Its name for xcodebuild.
 * @property {string} products  Where xcodebuild puts what it built.
 * @property {string[]} interfaces  File names of the component lists in the SDK, best first.
 * @property {() => Promise<string>} version  The system version prototypes run on.
 * @property {(arch: string, version: string) => string} triple
 * @property {() => Promise<string>} icons  The folder with the names of all SF Symbols.
 * @property {(size: string) => Promise<string | null>} refuses  Why a further size of prototype.json cannot be taken, or null.
 */

/** The windows every Mac prototype is taken in. */
export const MAC_SIZES = /** @type {Record<string, string>} */ ({ small: "900x600", large: "1440x900" });
/** Smaller is no window of a Mac app. Larger, one picture takes hundreds of megabytes of memory. */
const [LEAST, MOST] = [[300, 200], [3840, 2160]];

const ICONS = "System/Library/CoreServices/CoreGlyphs.bundle";

/** @type {Record<string, Target>} */
const TARGETS = {
  [IPHONE]: {
    device: "iPhone",
    os: "iOS",
    sdk: "iphonesimulator",
    destination: "generic/platform=iOS Simulator",
    products: "Debug-iphonesimulator",
    interfaces: ["arm64-apple-ios-simulator", "x86_64-apple-ios-simulator"],
    version: async () => (await runtime()).version,
    triple: (arch, version) => `${arch}-apple-ios${version}-simulator`,
    icons: async () => path.join((await runtime()).root, ICONS),
    refuses: async (size) => {
      const { problem } = phoneFor(await runtime(), size);
      return problem ?? null;
    },
  },
  [MAC]: {
    device: "Mac",
    os: "macOS",
    sdk: "macosx",
    destination: "generic/platform=macOS",
    products: "Debug",
    interfaces: ["arm64e-apple-macos", "arm64-apple-macos", "x86_64-apple-macos"],
    version: () => (macVersion ??= findMacVersion()),
    triple: (arch, version) => `${arch}-apple-macos${version}`,
    icons: async () => path.join("/", ICONS),
    refuses: async (size) => {
      if (Object.values(MAC_SIZES).includes(size)) return `"sizes" in prototype.json lists ${size}, which is always taken. List only further sizes.`;
      const fits = size.split("x").every((side, i) => Number(side) >= LEAST[i] && Number(side) <= MOST[i]);
      return fits ? null : `"sizes" in prototype.json lists ${size}. A window can be from ${LEAST.join("x")} to ${MOST.join("x")} points.`;
    },
  },
};

export const targetOf = (/** @type {string} */ platform) => TARGETS[platform];

/** @type {Promise<string> | undefined} */
let macVersion;
/** The app runs on this Mac, so neither its system nor the SDK may be older than what is built for. */
async function findMacVersion() {
  const versions = [spawnText("sw_vers", ["-productVersion"]), (await must("xcrun", ["--sdk", "macosx", "--show-sdk-version"])).trim()];
  const order = (/** @type {string} */ v) => v.split(".").map(Number).reduce((sum, n, i) => sum + n / 1000 ** i, 0);
  return versions.sort((a, b) => order(a) - order(b))[0].split(".").slice(0, 2).join(".");
}

/** Text of the SDK's component list for one module. */
export function readInterface(/** @type {Target} */ target, /** @type {string} */ sdk, /** @type {string} */ module) {
  const dir = path.join(sdk, `System/Library/Frameworks/${module}.framework/Modules/${module}.swiftmodule`);
  const file = target.interfaces.map((name) => path.join(dir, `${name}.swiftinterface`)).find((candidate) => fs.existsSync(candidate));
  return { dir, text: file ? fs.readFileSync(file, "utf8") : null };
}

/**
 * What code is built for, for reading its `#if`. Apple's SDKs say which modules there are. A name that no SDK
 * of this Xcode has can still come from somewhere else, so that stays open.
 * @param {string} platform @param {string} arch @param {string[]} [built]  Modules of the project's own packages.
 * @returns {Promise<import("./source.mjs").Setting>}
 */
export async function settingFor(platform, arch, built = []) {
  const target = targetOf(platform);
  const sdk = (await must("xcrun", ["--sdk", target.sdk, "--show-sdk-path"])).trim();
  const has = (/** @type {string} */ root, /** @type {string} */ module) => {
    const modules = path.join(root, `System/Library/Frameworks/${module}.framework/Modules`);
    if (fs.existsSync(path.join(root, `usr/lib/swift/${module}.swiftmodule`))) return true;
    // Some are there for another kind of app only.
    const swift = path.join(modules, `${module}.swiftmodule`);
    return fs.existsSync(swift) ? target.interfaces.some((name) => fs.existsSync(path.join(swift, `${name}.swiftinterface`))) : fs.existsSync(path.join(modules, "module.modulemap"));
  };
  // .../Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
  const platforms = path.resolve(sdk, "../../../..");
  const everySdk = () => fs.readdirSync(platforms).filter((name) => name.endsWith(".platform")).flatMap((name) => {
    const dir = path.join(platforms, name, "Developer/SDKs");
    return fs.existsSync(dir) ? fs.readdirSync(dir).map((each) => path.join(dir, each)) : [];
  });
  return {
    os: target.os,
    arch,
    canImport: (module) => built.includes(module) || has(sdk, module) || (everySdk().some((other) => fs.existsSync(path.join(other, `System/Library/Frameworks/${module}.framework`))) ? false : null),
  };
}
