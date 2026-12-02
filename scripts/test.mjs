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
      'export { applyStagger, cleanNodeName } from "./src/extract.ts";',
      'export { applyInstanceNameStyle, toPascalCase } from "./src/naming.ts";',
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
const { applyInstanceNameStyle, toPascalCase, applyStagger, cleanNodeName, generateReactRoblox, generateVide, figmaRotationToRoblox, rotatedTopLeftOffset } = await import(moduleUrl);

assert.equal(cleanNodeName("Scrollbar Thumb @scrollthumb"), "Scrollbar Thumb");

// Instance names default to PascalCase.
assert.equal(toPascalCase("leave button"), "LeaveButton");
assert.equal(toPascalCase("Button / Primary"), "ButtonPrimary");
assert.equal(toPascalCase("shop_item-2"), "ShopItem2");
assert.equal(toPascalCase("HUD bar"), "HUDBar");
assert.equal(toPascalCase("playButton"), "PlayButton");
assert.equal(toPascalCase("кнопка магазина"), "КнопкаМагазина");
assert.equal(toPascalCase("///"), "///");
{
  const doc = { name: "main menu", nodes: [{ name: "play button", children: [{ name: "label", children: [] }] }] };
  applyInstanceNameStyle(doc, undefined);
  assert.equal(doc.name, "MainMenu");
  assert.equal(doc.nodes[0].name, "PlayButton");
  assert.equal(doc.nodes[0].children[0].name, "Label");
  const kept = { name: "main menu", nodes: [{ name: "play button", children: [] }] };
  applyInstanceNameStyle(kept, "original");
  assert.equal(kept.nodes[0].name, "play button");
}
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
    assert.ok(code.includes(`"rbxasset://fonts/families/${expected}.json"`), `${family} should retain its native Roblox font in both frameworks`);
  }
}

for (const generate of [generateVide, generateReactRoblox]) {
  const code=generate(document,{...commonSettings,includeScreenGui:true}).code;
  assert.match(code,/ZIndexBehavior = Enum\.ZIndexBehavior\.Sibling,/u,'Nested text must render above its own paper background');
}

// @leave without an in-design interaction follows the external `visible` prop.
{
  const animatedSettings = { ...commonSettings, animationProvider: "ripple", animateTaggedNodes: true };
  const panel = makeNode({ id: "panel", name: "Panel", animation: { enter: "pop", leave: "fade" } });
  const leaveDocument = { ...document, nodes: [panel], warnings: [] };

  const vide = generateVide(leaveDocument, { ...animatedSettings, target: "vide" });
  assert.match(vide.code, /local visible = props\.visible or function\(\)\n\s+return true\n\s+end/u, "Vide should default the external presence to shown");
  assert.match(vide.code, /local shown = visible\(\)\n/u, "Vide @leave should follow the external presence source");
  assert.match(vide.code, /panelReveal1PresenceSpring = useSpring\(0, springConfig\)/u, "Vide @enter + @leave should start hidden and animate in");
  assert.ok(!vide.warnings.some((w) => w.message.includes("@leave")), "Vide @leave should no longer warn without an interaction");

  const react = generateReactRoblox(leaveDocument, { ...animatedSettings, target: "react-roblox" });
  assert.match(react.code, /local visible = props\.visible ~= false/u, "React should default the external presence to shown");
  assert.match(react.code, /local shown = visible\n/u, "React @leave should follow the external presence flag");
  assert.match(react.code, /end, \{ visible \}\)/u, "React @leave effect should re-run when visible changes");
}

// @leave on an in-design show/hide target is gated by both the interaction and `visible`.
{
  const animatedSettings = { ...commonSettings, animationProvider: "ripple", animateTaggedNodes: true };
  const opener = makeNode({ id: "opener", name: "Open Button", kind: "button", interactions: [{ type: "visibility", role: "trigger", action: "toggle", target: "reward" }] });
  const popup = makeNode({ id: "popup", name: "Popup", animation: { leave: "shrink" }, interactions: [{ type: "visibility", role: "target", target: "reward", defaultVisible: false }] });
  const both = { ...document, nodes: [makeNode({ id: "screen", name: "Screen", width: 100, height: 100, children: [opener, popup] })], warnings: [] };

  const vide = generateVide(both, { ...animatedSettings, target: "vide" }).code;
  assert.match(vide, /local shown = visible\(\) and rewardVisible\(\)/u, "Vide should combine external presence with the interaction");
  const react = generateReactRoblox(both, { ...animatedSettings, target: "react-roblox" }).code;
  assert.match(react, /local shown = visible and rewardVisible/u, "React should combine external presence with the interaction");
  assert.match(react, /end, \{ visible, rewardVisible \}\)/u, "React effect should depend on both values");
}

// A `@leave` button keeps its hover/press feedback alongside the reveal transition.
{
  const animatedSettings = { ...commonSettings, animationProvider: "ripple", animateTaggedNodes: true };
  const button = makeNode({ id: "leave", name: "LeaveButton", kind: "button", animation: { hover: "grow", press: "shrink", enter: "slide-right", leave: "shrink" } });
  const buttonDocument = { ...document, nodes: [button], warnings: [] };

  const vide = generateVide(buttonDocument, { ...animatedSettings, target: "vide" }).code;
  assert.match(vide, /changed\("GuiState"/u, "Vide @leave button should keep its GuiState handler");
  assert.match(vide, /Scale = function\(\) return \(leaveButtonMotion1Scale\(\)\) \* \(leaveButtonReveal1Scale\(\)\) end,/u, "Vide UIScale should multiply hover/press and reveal scale");
  assert.match(vide, /Visible = function\(\) return leaveButtonReveal1Presence\(\) > 0\.001 end,/u, "Vide @leave button should hide after its exit");
  assert.ok(!/leaveButtonMotion1Fade/u.test(vide), "Vide @leave button should not also get a mount-only fade");

  const react = generateReactRoblox(buttonDocument, { ...animatedSettings, target: "react-roblox" }).code;
  assert.match(react, /\[React\.Change\.GuiState\]/u, "React @leave button should keep its GuiState handler");
  assert.match(react, /leaveButtonReveal1Scale/u, "React UIScale should include the reveal scale");
  assert.ok(!/leaveButtonMotion1Fade/u.test(react), "React @leave button should not also get a mount-only fade");
}

// @stagger delays reach @leave layers: the show waits, the hide does not.
{
  const animatedSettings = { ...commonSettings, animationProvider: "ripple", animateTaggedNodes: true };
  const first = makeNode({ id: "first", name: "First", animation: { enter: "fade", leave: "fade" }, enterDelay: 0 });
  const second = makeNode({ id: "second", name: "Second", animation: { enter: "fade", leave: "fade" }, enterDelay: 0.06 });
  const list = { ...document, nodes: [makeNode({ id: "list", name: "List", width: 100, height: 100, children: [first, second] })], warnings: [] };

  const vide = generateVide(list, { ...animatedSettings, target: "vide" }).code;
  assert.match(vide, /local delayShow = VideUtil\.delayShow/u, "Vide should import delayShow when a @leave layer is staggered");
  assert.match(vide, /local secondReveal2Apply = delayShow\(0\.06, function\(shown\)\n\s+secondReveal2PresenceSpring:setGoal\(shown and 1 or 0\)/u, "Vide staggered @leave should delay its show");
  assert.match(vide, /secondReveal2Apply\(visible\(\)\)/u, "Vide staggered @leave should still follow visible");
  assert.match(vide, /effect\(function\(\)\n\s+local shown = visible\(\)\n\s+firstReveal1PresenceSpring/u, "Vide unstaggered @leave keeps the plain effect");

  const react = generateReactRoblox(list, { ...animatedSettings, target: "react-roblox" }).code;
  assert.match(react, /local pending = task\.delay\(0\.06, function\(\)/u, "React staggered @leave should delay its show");
  assert.match(react, /task\.cancel\(pending\)/u, "React staggered @leave should cancel a pending show");
}


// @stagger order: free layout goes top-down in the layers panel (reverse of
// Figma's children), Auto Layout goes in layout order.
{
  const kids = () => ["Bottom", "Middle", "Top"].map((name) => makeNode({ id: name, name }));
  const free = makeNode({ id: "free", name: "Free", stagger: { delay: 0.1 }, children: kids() });
  applyStagger(free);
  assert.deepEqual(free.children.map((c) => [c.name, c.enterDelay]), [["Bottom", 0.2], ["Middle", 0.1], ["Top", 0]], "free-layout stagger should start at the top layer");

  const list = makeNode({ id: "list", name: "List", stagger: { delay: 0.1 }, layout: { direction: "vertical", itemSpacing: 0 }, children: kids() });
  applyStagger(list);
  assert.deepEqual(list.children.map((c) => [c.name, c.enterDelay]), [["Bottom", 0], ["Middle", 0.1], ["Top", 0.2]], "Auto Layout stagger should follow layout order");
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
