// Apple's SwiftUI components and their parameters, read from the installed SDK.
// The SDK ships them as text (.swiftinterface): a few megabytes and instant to
// read, where the compiler's own symbol graph of SwiftUI is over 500 MB.
import path from "node:path";
import { spawnSync } from "node:child_process";
import { UserError } from "../../lib/workspace.mjs";
import { must } from "./tools.mjs";
import { IPHONE, readInterface, targetOf } from "./platforms.mjs";

/** @typedef {{ views: Map<string, string[]>, modifiers: Map<string, string[]>, styles: Map<string, string[]> }} Sdk */

const MODULES = ["SwiftUICore", "SwiftUI"];
const SHOWN = 8;
/** Building blocks that never appear in page code. */
const INTERNAL = /^(AnyView|EmptyView|ModifiedContent|Tuple\w+|DebugReplaceableView|SubscriptionView|EquatableView|DefaultDocumentGroupLaunchActions|NewDocumentButton|DocumentLaunchView|PlaceholderContentView)$/;
/** If any of these is missing, the text was not understood. */
const EXPECTED = {
  views: ["Button", "DatePicker", "Form", "HStack", "Image", "Label", "List", "Menu", "NavigationLink", "NavigationStack", "Picker", "ProgressView", "ScrollView", "Section", "Slider", "Stepper", "TabView", "Text", "TextField", "Toggle", "VStack"],
  modifiers: ["alert", "background", "buttonStyle", "font", "foregroundStyle", "frame", "listStyle", "navigationTitle", "overlay", "padding", "searchable", "sheet", "toolbar"],
  styles: ["PrimitiveButtonStyle", "ListStyle", "PickerStyle", "ToggleStyle"],
};

/** A signature as someone would write the call: no attributes, module names or duplicate forms. */
function tidy(/** @type {string} */ text) {
  // Only a text parameter reads as String; other generics keep their name.
  const strings = [...text.matchAll(/\b(\w+) : StringProtocol/g)].map(([, name]) => name);
  return text
    .replace(/ \{(\s*get\s*\})?\s*$/, "")
    .replace(/ where [^{}]*$/, "")
    .replace(/ -> some View$/, "")
    .replace(/@\w+(\.\w+)*(\([^()]*\))? /g, "")
    .replace(/\b(DeveloperToolsSupport|CoreFoundation|Foundation|_Concurrency|UniformTypeIdentifiers|CoreTransferable|Combine|Observation)\./g, "")
    .replace(/\b(nonisolated|public|static|mutating|borrowing|consuming|sending) /g, "")
    .replace(/ (rethrows|throws)\b/g, "")
    .replace(/^init\??(<.*?>)?\(/, "(")
    .replace(/^func (\w+)(<.*?>)?\(/, "$1(")
    .replace(/titleKey: LocalizedStringKey/, "title: String")
    .replace(/: (\w+)\b(?=[,)?])/g, (whole, type) => (strings.includes(type) ? ": String" : whole))
    .replace(/\w+<Label>\.(?=\w)/g, "")
    .replace(/LocalizedStringKey/g, "String")
    .trim();
}

/**
 * Parse the text of one or more module interfaces. Exported for the tests.
 * @param {string} text @param {string} [os]  Leaves out what this system does not have.
 * @returns {Sdk}
 */
export function parseInterface(text, os = "iOS") {
  const absent = new RegExp(`(${os}|\\*), unavailable|\\b${os}[^)]*(deprecated|obsoleted)|\\*,[^)]*(deprecated|obsoleted)`);
  /** @type {Sdk} */
  const sdk = { views: new Map(), modifiers: new Map(), styles: new Map() };
  /** @type {Map<string, string[]>} */
  const inits = new Map();
  const viewNames = new Set();
  const push = (/** @type {Map<string, string[]>} */ map, /** @type {string} */ key, /** @type {string} */ value) => {
    const list = map.get(key) ?? [];
    if (!list.includes(value)) map.set(key, [...list, value]);
  };
  // Attributes sit on their own lines above a declaration.
  let owner = "";
  let styleOf = "";
  let hidden = false;
  let ownerHidden = false;
  for (const raw of text.split("\n")) {
    // Xcode 27 writes module selectors, SwiftUICore::View; earlier ones write SwiftUICore.View.
    const line = raw.replace(/\b\w+::|\b(SwiftUICore|SwiftUI|Swift)\./g, "");
    if (/^\s*@available\(/.test(line)) {
      if (absent.test(line)) hidden = true;
      // A one-line declaration may follow its attribute.
      if (!/\)\s+\S.*\b(struct|extension|init|func|var)\b/.test(line)) continue;
    }
    const top = /^(?:@\S+(?:\([^)]*\))? )*(?:nonisolated )?(?:public )?(?:nonisolated )?(?:struct|enum|class|protocol|extension) (\w+)(.*)$/.exec(line);
    if (top) {
      [, owner] = top;
      ownerHidden = hidden;
      hidden = false;
      styleOf = /^(\w+Style|\w+Behavior)$/.test(owner) && /where Self ==/.test(top[2]) ? owner : "";
      if (!ownerHidden && !owner.startsWith("_") && /^(<.*?>)? : (.*, )?(View|TabContent|ToolbarContent)\b/.test(top[2].split(" where ")[0])) viewNames.add(owner);
      continue;
    }
    // Two spaces: a member of the type itself, not of a nested type or a function body.
    const declaration = /^ {2}\S/.test(line) && !/\b(internal|private)\b/.test(line) && !ownerHidden && !hidden;
    if (declaration && styleOf) {
      const value = /\bstatic (?:var (\w+): |func (\w+\([^)]*\)))/.exec(line);
      if (value) push(sdk.styles, styleOf, `.${value[1] ?? value[2]}`);
    } else if (declaration && /(\binit[?<(]|\bfunc )/.test(line)) {
      // Left out: internals, and copies of the String forms for other text and image types.
      if (!/\b_\w+:|func _|init\(_internal|configuration: \w+StyleConfiguration|LocalizedStringResource|ImageResource|from decoder/.test(line)) {
        const signature = tidy(line.trim());
        if (/\binit[?<(]/.test(line)) push(inits, owner, signature);
        else if (owner === "View" && line.includes("-> some View")) push(sdk.modifiers, /^(\w+)/.exec(signature)?.[1] ?? "", signature);
      }
    }
    if (line.trim() && !/^\s*(@\w+(\([^)]*\))?\s*$|#)/.test(line)) hidden = false;
  }
  for (const name of [...viewNames].sort()) if (inits.has(name) && !INTERNAL.test(name)) sdk.views.set(name, inits.get(name) ?? []);

  const lost = [
    ...EXPECTED.views.filter((name) => !sdk.views.get(name)?.length),
    ...EXPECTED.modifiers.filter((name) => !sdk.modifiers.has(name)),
    ...EXPECTED.styles.filter((name) => (sdk.styles.get(name)?.length ?? 0) < 2),
  ];
  if (lost.length || sdk.views.size < 50 || sdk.modifiers.size < 250)
    throw new UserError(
      `Could not read Apple's component list from this Xcode: found ${sdk.views.size} views and ${sdk.modifiers.size} modifiers${lost.length ? `, without ${lost.slice(0, 8).join(", ")}` : ""}. Apple probably changed the format of its SDK text. Update the design-prototype skill, or tell the user; do not work from memory instead.`,
    );
  return sdk;
}

/** @type {Map<string, Promise<Sdk>>} */
const loaded = new Map();
export function appleSdk(platform = IPHONE) {
  const sdk = loaded.get(platform) ?? load(platform);
  loaded.set(platform, sdk);
  return sdk;
}

async function load(/** @type {string} */ platform) {
  const target = targetOf(platform);
  const sdk = (await must("xcrun", ["--sdk", target.sdk, "--show-sdk-path"])).trim();
  const texts = MODULES.map((module) => {
    const { dir, text } = readInterface(target, sdk, module);
    if (text === null) throw new UserError(`This Xcode has no readable list of Apple's components (${dir}). Update the design-prototype skill, or tell the user; do not work from memory instead.`);
    return text;
  });
  return parseInterface(texts.join("\n"), target.os);
}

/** Short enough to scan: the common forms first, the rest counted. */
function listed(/** @type {string} */ name, /** @type {string[]} */ signatures, /** @type {boolean} */ all) {
  const shown = all ? signatures : signatures.toSorted((a, b) => a.length - b.length).slice(0, SHOWN);
  const lines = signatures.filter((s) => shown.includes(s)).map((s) => `  ${name}${s.slice(0, 400)}`);
  return [...lines, ...(shown.length < signatures.length ? [`  ... ${signatures.length - shown.length} more forms: add --all`] : [])];
}

/** Parameters of one Apple view or modifier, or null. */
export function describeApple(/** @type {Sdk} */ sdk, /** @type {string} */ name, all = false) {
  const view = sdk.views.get(name);
  if (view) return [`${name}  (Apple)`, ...listed(name, view, all)].join("\n");
  const modifier = sdk.modifiers.get(name);
  if (!modifier) return null;
  // buttonStyle takes a PrimitiveButtonStyle or a ButtonStyle: show the ready-made values.
  const kind = name[0].toUpperCase() + name.slice(1);
  const values = [...sdk.styles].filter(([style]) => style === kind || style === `Primitive${kind}`).flatMap(([, list]) => list);
  return [`.${name}  (Apple)`, ...listed(".", modifier, all), ...(values.length ? [`  values: ${[...new Set(values)].join(", ")}`] : [])].join("\n");
}

export function describeAppleList(/** @type {Sdk} */ sdk) {
  // The long tail is still found by name; the list only has to show what exists.
  const rare = /^(accessibility|fileDialog|fileExporter|fileImporter|fileMover|speech|preview|assistive|drag|drop|onDrop|onDrag|findN|findD|replaceD|focused[A-Z]|digitalCrown|window|immersive|document|dialog|navigationDocument|onPencil|handlesExternal|itemProvider|importable|exportable|interactionActivity|scenePadding|sceneAccessory|allowedDynamic|allowsWindow|asyncImage|attributedText|defersSystem|materialActive|writingTools|userActivity|onContinue|quickLook|table|touchBar|transformEnv|transformAnchor|transformPref|anchorPref|preference|backgroundPref|overlayPref|onPreference|layoutValue|containerValue|coordinateSpace|geometryGroup|drawingGroup|compositingGroup|projectionEffect|colorEffect|distortionEffect|layerEffect|visualEffect|handGesture|hoverEffect|defaultHover|onHover|onContinuousHover|copyable|cuttable|pasteDestination|exportsItem|importsItem|splitArr|arrangement|overlayArr|reorder)/;
  const modifiers = [...sdk.modifiers.keys()].sort();
  return [
    `Apple's components: ${sdk.views.size}`,
    `  ${[...sdk.views.keys()].join(", ")}`,
    "",
    `Common modifiers (${modifiers.length} in all; any of them can be looked up by name):`,
    `  ${modifiers.filter((name) => !rare.test(name)).join(", ")}`,
  ].join("\n");
}

/** Names of all icons in the system version prototypes run on, or null if they cannot be read. */
export async function symbolNames(platform = IPHONE) {
  const folder = await targetOf(platform).icons();
  const read = (/** @type {string} */ file) => {
    const { status, stdout } = spawnSync("plutil", ["-convert", "json", "-o", "-", path.join(folder, file)], { encoding: "utf8", maxBuffer: 1e8 });
    return status === 0 ? JSON.parse(stdout) : {};
  };
  const names = [...Object.keys(read("name_availability.plist").symbols ?? {}), ...Object.keys(read("name_aliases.strings"))];
  return names.length > 1000 ? new Set(names) : null;
}
