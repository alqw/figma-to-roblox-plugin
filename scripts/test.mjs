import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const compiled = await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      'export { generateVide } from "./src/generators/vide.ts";',
      'export { generateReactRoblox } from "./src/generators/reactRoblox.ts";',
      'export { figmaRotationToRoblox, rotatedTopLeftOffset } from "./src/generators/rotation.ts";',
      'export { cleanNodeName } from "./src/extract.ts";',
    ].join("\n"),
    resolveDir: root,
    sourcefile: "generator-tests.ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  write: false,
  logLevel: "silent",
});

const moduleUrl = `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString("base64")}`;
const { cleanNodeName, generateReactRoblox, generateVide, figmaRotationToRoblox, rotatedTopLeftOffset } = await import(moduleUrl);

assert.equal(cleanNodeName("Scrollbar Thumb @scrollthumb"), "Scrollbar Thumb");
assert.equal(cleanNodeName("Quest List @scroll:y @scrollbar:thin"), "Quest List");

assert.equal(figmaRotationToRoblox(90), -90);
assert.equal(figmaRotationToRoblox(-45), 45);
assert.equal(figmaRotationToRoblox(0), 0);

const offset = rotatedTopLeftOffset(90, 40, 20);
assert.ok(Math.abs(offset.x - -10) < 1e-9);
assert.ok(Math.abs(offset.y - -30) < 1e-9);

const rotatedChild = makeNode({
  id: "child",
  name: "Rotated",
  x: 10,
  y: 20,
  width: 40,
  height: 20,
  rotation: 90,
});
const rootNode = makeNode({
  id: "root",
  name: "Root",
  width: 100,
  height: 100,
  children: [rotatedChild],
});
const document = {
  name: "RotationTest",
  width: 100,
  height: 100,
  nodes: [rootNode],
  assets: [],
  warnings: [],
};

const commonSettings = {
  includeScreenGui: false,
  includeStory: false,
  mobileOnly: false,
  ignoreGuiInset: "off",
  rootName: "RotationTest",
  sizingMode: "offset",
  rootSizing: "design",
  useFigmaConstraints: false,
  aspectRatioMode: "none",
  includeSizeConstraints: false,
  minSizeScale: 0.5,
  maxSizeScale: 1.5,
  textScaling: false,
  minTextSize: 9,
  maxTextScale: 1.15,
  includeGradients: false,
  includeLayout: false,
  includePadding: false,
  assetProvider: "placeholder",
  exportAssetFiles: false,
  asphaltCreatorType: "user",
  asphaltCreatorId: 0,
  asphaltAssetsPath: "assets/images",
  asphaltOutputPath: "src/shared/assets",
  asphaltRequirePath: "@shared/assets/images",
  asphaltCodegenStyle: "flat",
  asphaltStripExtensions: true,
  asphaltContent: false,
  asphaltBleed: true,
  animationProvider: "none",
  animateButtons: false,
  animateTaggedNodes: false,
  autoCenterAnchorForAnimated: false,
  autoScaleToDesign: false,
  hoverScale: 1.04,
  pressScale: 0.96,
  enterScale: 0.96,
  hoverTintAmount: 0.15,
  pressTintAmount: 0.2,
  videRequirePath: "@pkg/Vide",
  videUtilRequirePath: "@shared/utils/VideUtil",
  reactRequirePath: "@pkg/React",
  reactRobloxRequirePath: "@pkg/ReactRoblox",
  storyRequirePath: "@client/ui/RotationTest",
  rippleRequirePath: "@pkg/Ripple",
  videRippleRequirePath: "@pkg/VideRipple",
};

for (const [name, code] of [
  ["Vide", generateVide(document, { ...commonSettings, target: "vide" }).code],
  ["React Roblox", generateReactRoblox(document, { ...commonSettings, target: "react-roblox" }).code],
]) {
  assert.match(code, /Name = "Rotated",/u, `${name} should emit the rotated node`);
  assert.match(code, /Position = UDim2\.fromOffset\(0, -10\),/u, `${name} should compensate for center-pivot rotation`);
  assert.match(code, /Rotation = -90,/u, `${name} should invert Figma's rotation direction`);
}

for (const [family, expected] of [["Special Elite", "SpecialElite"], ["Permanent Marker", "PermanentMarker"], ["Amatic SC", "AmaticSC"]]) {
  const text = makeNode({id: "handwritten", name: "Handwritten", figmaType: "TEXT", kind: "text", text: {characters: "Pool cleanup", fontFamily: family, fontStyle: "Regular", fontSize: 20, horizontalAlign: "left", verticalAlign: "top"}});
  for (const generate of [generateVide, generateReactRoblox]) {
    const code = generate({...document, nodes: [text]}, commonSettings).code;
    assert.ok(code.includes(`Font = Enum.Font.${expected},`), `${family} should retain its native Roblox font in both frameworks`);
  }
}

for (const generate of [generateVide, generateReactRoblox]) {
  const code=generate(document,{...commonSettings,includeScreenGui:true}).code;
  assert.match(code,/ZIndexBehavior = Enum\.ZIndexBehavior\.Sibling,/u,'Nested text must render above its own paper background');
}

console.log("Plugin generator tests passed.");

function makeNode(overrides) {
  const name = overrides.name ?? "Node";
  return {
    id: overrides.id ?? name,
    name,
    rawName: name,
    figmaType: "FRAME",
    kind: "frame",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    zIndex: 1,
    visible: true,
    opacity: 1,
    rotation: 0,
    fills: [],
    gradients: [],
    strokes: [],
    interactions: [],
    children: [],
    ...overrides,
  };
}
