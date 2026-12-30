// Writes the Xcode project of a prototype. Nobody opens it: it only tells
// xcodebuild which files make the app and which make the walk.
import fs from "node:fs";
import path from "node:path";
import { IPHONE, isMac } from "./platforms.mjs";

/** @typedef {{ path: string, products: string[], inner?: string[] }} PackageUse  A local Swift package, by its folder. */

/** Write only what changed, so an unchanged project is not planned again. */
export function writeIfChanged(/** @type {string} */ file, /** @type {string} */ text) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const iphoneSettings = (/** @type {string} */ target) => ({
  project: { SDKROOT: "iphoneos", IPHONEOS_DEPLOYMENT_TARGET: target, TARGETED_DEVICE_FAMILY: "1" },
  app: { INFOPLIST_KEY_UILaunchScreen_Generation: "YES", INFOPLIST_KEY_UIApplicationSceneManifest_Generation: "YES", INFOPLIST_KEY_UISupportedInterfaceOrientations: "UIInterfaceOrientationPortrait" },
});

const macSettings = (/** @type {string} */ target) => ({
  project: { SDKROOT: "macosx", MACOSX_DEPLOYMENT_TARGET: target },
  // Without an icon in the Dock while it is walked. The copy for "Open the app" gets one.
  app: { INFOPLIST_KEY_LSUIElement: "YES" },
});

/**
 * @param {string} dir  Where Prototype.xcodeproj goes.
 * @param {{ platform?: string, app: string[], walk?: string[], packages?: PackageUse[], conditions?: string[], target: string, language: string }} content
 *   Absolute paths. `conditions` are names for #if.
 */
export function writeProject(dir, { platform = IPHONE, app, walk = [], packages = [], conditions = [], target, language }) {
  const settings = isMac(platform) ? macSettings(target) : iphoneSettings(target);
  /** @type {Record<string, any>} */
  const objects = {};
  let count = 0;
  const add = (/** @type {string} */ isa, /** @type {Record<string, any>} */ values) => {
    const id = `50524F54${String(++count).padStart(16, "0")}`;
    objects[id] = { isa, ...values };
    return id;
  };
  const configuration = (/** @type {Record<string, string>} */ buildSettings) =>
    add("XCConfigurationList", { buildConfigurations: [add("XCBuildConfiguration", { name: "Debug", buildSettings })], defaultConfigurationName: "Debug" });

  /** @type {string[]} */
  const children = [];
  const TYPES = /** @type {Record<string, string>} */ ({ ".swift": "sourcecode.swift", ".xcassets": "folder.assetcatalog" });
  const buildFiles = (/** @type {string[]} */ files) =>
    files.map((file) => {
      const fileRef = add("PBXFileReference", { path: file, name: path.basename(file), sourceTree: "<absolute>", lastKnownFileType: TYPES[path.extname(file)] ?? "file" });
      children.push(fileRef);
      return add("PBXBuildFile", { fileRef });
    });
  const phase = (/** @type {string} */ isa, /** @type {string[]} */ files) => add(isa, { buildActionMask: "2147483647", files, runOnlyForDeploymentPostprocessing: "0" });
  const makeTarget = (/** @type {string} */ name, /** @type {string} */ type, /** @type {string[]} */ files, /** @type {Record<string, string>} */ settings, extra = {}, /** @type {string[]} */ frameworks = []) => {
    const code = files.filter((file) => file.endsWith(".swift"));
    const productReference = add("PBXFileReference", { explicitFileType: type === "application" ? "wrapper.application" : "wrapper.cfbundle", includeInIndex: "0", path: `${name}.${type === "application" ? "app" : "xctest"}`, sourceTree: "BUILT_PRODUCTS_DIR" });
    children.push(productReference);
    return add("PBXNativeTarget", {
      name,
      productName: name,
      productType: `com.apple.product-type.${type}`,
      productReference,
      buildConfigurationList: configuration({ PRODUCT_NAME: "$(TARGET_NAME)", GENERATE_INFOPLIST_FILE: "YES", ...settings }),
      buildPhases: [phase("PBXSourcesBuildPhase", buildFiles(code)), phase("PBXFrameworksBuildPhase", frameworks), phase("PBXResourcesBuildPhase", buildFiles(files.filter((file) => !code.includes(file))))],
      buildRules: [],
      dependencies: [],
      ...extra,
    });
  };

  const packageReferences = packages.map((p) => add("XCLocalSwiftPackageReference", { relativePath: path.relative(dir, p.path) }));
  const products = packages.flatMap((p) => p.products).map((productName) => add("XCSwiftPackageProductDependency", { productName }));
  const appTarget = makeTarget(
    "Prototype",
    "application",
    app,
    { PRODUCT_BUNDLE_IDENTIFIER: "local.design-prototype.app", ...settings.app },
    { packageProductDependencies: products },
    products.map((productRef) => add("PBXBuildFile", { productRef })),
  );
  const targets = [appTarget];
  const rootObject = `50524F54${"F".repeat(16)}`;
  if (walk.length) {
    const targetProxy = add("PBXContainerItemProxy", { containerPortal: rootObject, proxyType: "1", remoteGlobalIDString: appTarget, remoteInfo: "Prototype" });
    targets.push(makeTarget("Walk", "bundle.ui-testing", walk, { PRODUCT_BUNDLE_IDENTIFIER: "local.design-prototype.walk", TEST_TARGET_NAME: "Prototype" }, { dependencies: [add("PBXTargetDependency", { target: appTarget, targetProxy })] }));
  }
  objects[rootObject] = {
    isa: "PBXProject",
    attributes: { BuildIndependentTargetsInParallel: "1" },
    buildConfigurationList: configuration({
      ...settings.project,
      // Swift 5 mode on the main actor: prototype code needs no concurrency annotations.
      SWIFT_VERSION: "5.0",
      SWIFT_DEFAULT_ACTOR_ISOLATION: "MainActor",
      SWIFT_OPTIMIZATION_LEVEL: "-Onone",
      ENABLE_TESTABILITY: "YES",
      ALWAYS_SEARCH_USER_PATHS: "NO",
      ENABLE_USER_SCRIPT_SANDBOXING: "YES",
      ...(conditions.length ? { SWIFT_ACTIVE_COMPILATION_CONDITIONS: conditions.join(" ") } : {}),
    }),
    // System words such as Cancel and Done follow the prototype's language.
    developmentRegion: language,
    knownRegions: [language, "Base"],
    mainGroup: add("PBXGroup", { children, sourceTree: "<group>" }),
    packageReferences,
    projectDirPath: "",
    projectRoot: "",
    targets,
  };
  const project = path.join(dir, "Prototype.xcodeproj");
  writeIfChanged(path.join(project, "project.pbxproj"), `${JSON.stringify({ archiveVersion: "1", classes: {}, objectVersion: "77", objects, rootObject }, null, 1)}\n`);

  const reference = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ product) =>
    `<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="${id}" BuildableName="${product}" BlueprintName="${name}" ReferencedContainer="container:Prototype.xcodeproj"/>`;
  const appReference = reference(appTarget, "Prototype", "Prototype.app");
  writeIfChanged(
    path.join(project, "xcshareddata/xcschemes/Prototype.xcscheme"),
    `<?xml version="1.0" encoding="UTF-8"?>
<Scheme version="1.7">
<BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES"><BuildActionEntries><BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="NO" buildForArchiving="NO" buildForAnalyzing="NO">${appReference}</BuildActionEntry></BuildActionEntries></BuildAction>
<TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.PosixSpawn"><Testables>${walk.length ? `<TestableReference skipped="NO">${reference(targets[1], "Walk", "Walk.xctest")}</TestableReference>` : ""}</Testables></TestAction>
<LaunchAction buildConfiguration="Debug"><BuildableProductRunnable>${appReference}</BuildableProductRunnable></LaunchAction>
</Scheme>
`,
  );
  return project;
}
