import type {
  AnimationEffect,
  AssetRef,
  ConversionWarning,
  ExportResult,
  ExportSettings,
  FigmaConstraintValue,
  GradientPaintValue,
  LayoutAlign,
  LayoutValue,
  Rgba,
  ScrollAxis,
  TextValue,
  UiDocument,
  UiNode,
} from "../types";
import { requireExpression } from "./requireExpression";

type NormalizedSettings = ExportSettings;

type RenderContext = {
  parentHasLayout: boolean;
  parentWidth: number;
  parentHeight: number;
  isRoot: boolean;
  isStoryMode?: boolean;
};

type AnimationPlan = {
  nodeId: string;
  bindingName: string;
  springName: string;
  fadeBindingName?: string;
  fadeSpringName?: string;
  // Tint binding is a signed value in [-1, 1] consumed by tintColor:
  // positive = lighten toward white, negative = darken toward black.
  tintBindingName?: string;
  tintSpringName?: string;
  hoverTintGoal: number;
  pressTintGoal: number;
  // Independent channels — a node can have scale-only, tint-only, or both.
  // hasScale: emit UIScale + scale spring. hasTint: emit reactive
  // BackgroundColor3 + tint spring.
  hasScale: boolean;
  hasTint: boolean;
  initialScale: number;
  restScale: number;
  hoverScale: number;
  pressScale: number;
  hasInteraction: boolean;
  enterEffect?: AnimationEffect;
  // Press-state host hiding: the base layer hides its OWN visual while held so a
  // (possibly transparent) pressed overlay is a true swap, not a stack drawn on
  // top. The node stays Visible + Active so it keeps receiving the press —
  // we only drive its transparency. instant → step via the boolean state;
  // smooth → fade out via `1 - binding`.
  pressHideVariable?: string;
  pressHideFadeBinding?: string;
  // Reveal/leave transition: this node's Visible is driven by a presence
  // binding (`> 0` while it animates in/out) instead of a plain boolean, so an
  // exit animation can finish before the node is actually hidden.
  revealVisibleGetter?: string;
};

type TabGroupPlan = {
  group: string;
  variableName: string;
  setterName: string;
  defaultValue: string;
  firstButton?: string;
  firstPanel?: string;
};

type VisibilityPlan = {
  target: string;
  variableName: string;
  setterName: string;
  defaultVisible: boolean;
};

type InteractionPlans = {
  tabs: Map<string, TabGroupPlan>;
  visibility: Map<string, VisibilityPlan>;
};

// A `@pressed` variant swap. The host button's GuiState drives the state; the
// variant layer(s) bind their visibility (instant) or transparency (smooth) to
// it. `instant` → `variableName`/`setterName` are a `React.useState(false)`.
// `smooth` → `bindingName`/`springName` are a `useRippleSpring(0)`.
type PressStatePlan = {
  hostNodeId: string;
  transition: "smooth" | "instant";
  variableName?: string;
  setterName?: string;
  bindingName?: string;
  springName?: string;
  variantNodeIds: string[];
};

type PressPlans = {
  hosts: Map<string, PressStatePlan>;
  variants: Map<string, PressStatePlan>;
};

// An animated show/hide for a node that a tab/visibility interaction would
// otherwise toggle instantly. A presence spring (0 hidden … 1 shown) drives the
// fade + `Visible`; an optional scale spring drives a pop. A `React.useEffect`
// keyed on the visibility state retargets both springs.
type TransitionPlan = {
  nodeId: string;
  presenceBinding: string;
  presenceSpring: string;
  scaleBinding: string;
  scaleSpring: string;
  hasScale: boolean;
  presenceInit: number;
  scaleInit: number;
  leaveEndScale: number;
  shownExpr: string;
  depVar: string;
};

type CustomScrollbarTrack = {
  axis: "x" | "y";
  track: UiNode;
  thumb: UiNode | undefined;
};

type CustomScrollbarTrackPlan = {
  axis: "x" | "y";
  trackNodeId: string;
  thumbNodeId?: string;
  trackRefName: string;
  thumbRefName: string;
};

type CustomScrollbarPlan = {
  scrollNodeId: string;
  scrollerName: string;
  scrollRefName: string;
  tracks: CustomScrollbarTrackPlan[];
};

// Stand-in fill for gradient-only nodes — passed through renderBackgroundColor
// so tint animations get a chance to wrap it in their reactive map.
const WHITE_COLOR: Rgba = { r: 1, g: 1, b: 1, a: 1 };

const DEFAULT_SETTINGS: NormalizedSettings = {
  target: "react-roblox",
  includeScreenGui: true,
  includeStory: true,
  rootName: "App",
  sizingMode: "scale",
  rootSizing: "fill",
  useFigmaConstraints: true,
  aspectRatioMode: "all",
  includeSizeConstraints: false,
  minSizeScale: 0.5,
  maxSizeScale: 1.5,
  textScaling: true,
  minTextSize: 9,
  maxTextScale: 1.15,
  includeGradients: true,
  includeLayout: true,
  includePadding: true,
  assetProvider: "placeholder",
  exportAssetFiles: true,
  asphaltCreatorType: "user",
  asphaltCreatorId: 0,
  asphaltAssetsPath: "assets/images",
  asphaltOutputPath: "src/shared/assets",
  asphaltRequirePath: "@shared/assets/images",
  asphaltCodegenStyle: "flat",
  asphaltStripExtensions: true,
  asphaltContent: false,
  asphaltBleed: true,
  animationProvider: "ripple",
  animateButtons: true,
  animateTaggedNodes: true,
  autoCenterAnchorForAnimated: true,
  autoScaleToDesign: true,
  hoverScale: 1.04,
  pressScale: 0.96,
  enterScale: 0.96,
  hoverTintAmount: 0.15,
  pressTintAmount: 0.2,
  videRequirePath: "@pkg/Vide",
  reactRequirePath: "@pkg/React",
  reactRobloxRequirePath: "@pkg/ReactRoblox",
  storyRequirePath: "",
  rippleRequirePath: "@pkg/Ripple",
  videRippleRequirePath: "@pkg/VideRipple",
};

export function generateReactRoblox(document: UiDocument, rawSettings: ExportSettings): ExportResult {
  const settings = normalizeSettings(rawSettings);
  const interactionPlans = collectInteractionPlans(document.nodes);
  const transition = collectTransitionPlans(document.nodes, settings, interactionPlans, document.warnings);
  const animationPlans = collectAnimationPlans(document.nodes, settings, new Set(transition.animationPlans.keys()));
  transition.animationPlans.forEach((plan, id) => animationPlans.set(id, plan));
  const pressPlans = collectPressStatePlans(document.nodes, settings, document.warnings);
  const customScrollbarPlans = collectCustomScrollbarPlans(document.nodes);
  const customRefs = collectCustomScrollbarRefs(customScrollbarPlans);
  const hasInteractions = hasInteractionPlans(interactionPlans);
  const hasCustomScrollbars = customScrollbarPlans.length > 0;
  const hasPressStates = pressPlans.hosts.size > 0;
  const hasTransitions = transition.plans.length > 0;
  const usesRipple = animationPlans.size > 0 || hasSmoothPress(pressPlans);
  const componentName = sanitizeIdentifier(settings.rootName || document.name || "App");
  const usesAutoScale = settings.autoScaleToDesign && document.width > 0 && document.height > 0;
  const lines: string[] = [];

  lines.push("--[[");
  lines.push("    by miscliq");
  lines.push("    Generated by Figma to Roblox (React Luau target)");
  lines.push(
    settings.assetProvider === "asphalt"
      ? "    Assets: save exported PNGs, keep asphalt.toml at the project root, then run `asphalt sync`."
      : "    Replace ASSETS values with uploaded Roblox asset ids before using ImageLabels.",
  );
  lines.push(`    Sizing mode: ${settings.sizingMode === "scale" ? "responsive scale" : "pixel offsets"}`);
  lines.push("]]");
  lines.push("");
  lines.push(`local React = ${requireExpression(settings.reactRequirePath)}`);
  lines.push(`local ReactRoblox = ${requireExpression(settings.reactRobloxRequirePath)}`);
  lines.push("local e = React.createElement");

  if (usesRipple) {
    lines.push(`local ripple = ${requireExpression(settings.rippleRequirePath)}`);
    lines.push("local springConfig = ripple.config.stiff");
  }

  lines.push("");
  lines.push(...renderAssets(document.assets, settings));

  if (hasCustomScrollbars) {
    lines.push("");
    lines.push(...renderCustomScrollbarHelpers());
  }

  if (usesRipple) {
    lines.push("");
    lines.push(...renderAnimationHelpers());
  }

  if (usesAutoScale) {
    lines.push("");
    lines.push(...renderAutoScaleHelpers());
  }

  lines.push("");
  lines.push(`local function ${componentName}(props)`);
  lines.push(indent(1, "props = props or {}"));
  if (usesAutoScale) {
    lines.push(indent(1, `local screenScale, screenScaleRef = useAutoScale(${round(document.width)}, ${round(document.height)})`));
    lines.push("");
  }
  if (hasCustomScrollbars) {
    lines.push(...renderCustomScrollbarLocals(customScrollbarPlans, 1));
    lines.push("");
  }
  if (hasInteractions) {
    lines.push(...renderInteractionLocals(interactionPlans, 1));
    lines.push("");
  }
  if (animationPlans.size > 0) {
    lines.push(...renderAnimationLocals(animationPlans, 1));
    lines.push("");
  }
  if (hasPressStates) {
    lines.push(...renderPressStateLocals(pressPlans.hosts, 1));
    lines.push("");
  }
  if (hasTransitions) {
    lines.push(...renderTransitionLocals(transition.plans, 1));
    lines.push("");
  }

  if (settings.includeScreenGui) {
    lines.push(indent(1, "if props.storyMode then"));
    lines.push(...renderStoryRoot(document, settings, animationPlans, interactionPlans, pressPlans, customScrollbarPlans, customRefs, 2));
    lines.push(indent(1, "end"));
    lines.push("");
    lines.push(indent(1, "return e(\"ScreenGui\", {"));
    lines.push(indent(2, `Name = ${luaString(document.name)},`));
    lines.push(indent(2, "ResetOnSpawn = false,"));
    lines.push(indent(2, "IgnoreGuiInset = true,"));
    lines.push(indent(1, "}, {"));
    document.nodes.forEach((node) => {
      lines.push(
        ...renderChildElement(
          node,
          2,
          {
            parentHasLayout: false,
            parentWidth: document.width,
            parentHeight: document.height,
            isRoot: document.nodes.length === 1 && settings.rootSizing === "fill",
          },
          settings,
          animationPlans,
          interactionPlans,
          customScrollbarPlans,
          customRefs,
          pressPlans,
        ),
      );
    });
    lines.push(indent(1, "})"));
  } else if (document.nodes.length === 1) {
    const rendered = renderElement(
      document.nodes[0],
      1,
      {
        parentHasLayout: false,
        parentWidth: document.width,
        parentHeight: document.height,
        isRoot: settings.rootSizing === "fill",
      },
      settings,
      animationPlans,
      interactionPlans,
      customScrollbarPlans,
      customRefs,
      pressPlans,
    );
    rendered[0] = `${indent(1, "return ")}${rendered[0].trimStart()}`;
    lines.push(...rendered);
  } else {
    lines.push(indent(1, "return e(\"Frame\", {"));
    lines.push(indent(2, `Name = ${luaString(document.name)},`));
    lines.push(indent(2, "BackgroundTransparency = 1,"));
    lines.push(indent(2, settings.sizingMode === "scale" ? "Size = UDim2.fromScale(1, 1)," : `Size = ${udim2Offset(document.width, document.height)},`));
    lines.push(indent(1, "}, {"));
    document.nodes.forEach((node) => {
      lines.push(
        ...renderChildElement(
          node,
          2,
          {
            parentHasLayout: false,
            parentWidth: document.width,
            parentHeight: document.height,
            isRoot: false,
          },
          settings,
          animationPlans,
          interactionPlans,
          customScrollbarPlans,
          customRefs,
          pressPlans,
        ),
      );
    });
    lines.push(indent(1, "})"));
  }

  lines.push("end");
  lines.push("");
  lines.push("local function mount(parent)");
  lines.push(indent(1, "local root = ReactRoblox.createRoot(parent)"));
  lines.push(indent(1, `root:render(e(${componentName}))`));
  lines.push(indent(1, "return root"));
  lines.push("end");
  lines.push("");
  lines.push("return {");
  lines.push(indent(1, `Component = ${componentName},`));
  lines.push(indent(1, "mount = mount,"));
  lines.push("}");

  return {
    code: lines.join("\n"),
    ir: document,
    warnings: document.warnings,
  };
}

function normalizeSettings(settings: ExportSettings): NormalizedSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...settings,
    minSizeScale: clampNumber(settings.minSizeScale, 0.05, 10, DEFAULT_SETTINGS.minSizeScale),
    maxSizeScale: clampNumber(settings.maxSizeScale, 0.05, 20, DEFAULT_SETTINGS.maxSizeScale),
    minTextSize: Math.max(1, Math.round(settings.minTextSize || DEFAULT_SETTINGS.minTextSize)),
    maxTextScale: clampNumber(settings.maxTextScale, 0.1, 5, DEFAULT_SETTINGS.maxTextScale),
    assetProvider: settings.assetProvider === "asphalt" ? "asphalt" : DEFAULT_SETTINGS.assetProvider,
    exportAssetFiles: settings.exportAssetFiles !== false,
    asphaltCreatorType: settings.asphaltCreatorType === "group" ? "group" : DEFAULT_SETTINGS.asphaltCreatorType,
    asphaltCreatorId: Math.max(0, Math.round(Number(settings.asphaltCreatorId) || DEFAULT_SETTINGS.asphaltCreatorId)),
    asphaltAssetsPath: settings.asphaltAssetsPath || DEFAULT_SETTINGS.asphaltAssetsPath,
    asphaltOutputPath: settings.asphaltOutputPath || DEFAULT_SETTINGS.asphaltOutputPath,
    autoCenterAnchorForAnimated: settings.autoCenterAnchorForAnimated !== false,
    autoScaleToDesign: settings.autoScaleToDesign !== false,
    asphaltRequirePath: settings.asphaltRequirePath || DEFAULT_SETTINGS.asphaltRequirePath,
    asphaltCodegenStyle: settings.asphaltCodegenStyle === "nested" ? "nested" : DEFAULT_SETTINGS.asphaltCodegenStyle,
    asphaltStripExtensions: settings.asphaltStripExtensions !== false,
    asphaltContent: settings.asphaltContent !== false,
    asphaltBleed: settings.asphaltBleed !== false,
    hoverScale: clampNumber(settings.hoverScale, 0.1, 3, DEFAULT_SETTINGS.hoverScale),
    pressScale: clampNumber(settings.pressScale, 0.1, 3, DEFAULT_SETTINGS.pressScale),
    enterScale: clampNumber(settings.enterScale, 0.1, 3, DEFAULT_SETTINGS.enterScale),
    hoverTintAmount: clampNumber(settings.hoverTintAmount, 0, 1, DEFAULT_SETTINGS.hoverTintAmount),
    pressTintAmount: clampNumber(settings.pressTintAmount, 0, 1, DEFAULT_SETTINGS.pressTintAmount),
    videRequirePath: settings.videRequirePath || DEFAULT_SETTINGS.videRequirePath,
    reactRequirePath: settings.reactRequirePath || DEFAULT_SETTINGS.reactRequirePath,
    reactRobloxRequirePath: settings.reactRobloxRequirePath || DEFAULT_SETTINGS.reactRobloxRequirePath,
    storyRequirePath: settings.storyRequirePath || DEFAULT_SETTINGS.storyRequirePath,
    rippleRequirePath: settings.rippleRequirePath || DEFAULT_SETTINGS.rippleRequirePath,
    videRippleRequirePath: settings.videRippleRequirePath || DEFAULT_SETTINGS.videRippleRequirePath,
  };
}

function renderStoryRoot(
  document: UiDocument,
  settings: NormalizedSettings,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  pressPlans: PressPlans,
  customScrollbarPlans: CustomScrollbarPlan[],
  customRefs: Map<string, string>,
  level: number,
): string[] {
  const lines: string[] = [];

  lines.push(indent(level, "return e(\"Frame\", {"));
  lines.push(indent(level + 1, `Name = ${luaString(`${document.name} StoryRoot`)},`));
  lines.push(indent(level + 1, "BackgroundTransparency = 1,"));
  lines.push(indent(level + 1, "Size = UDim2.fromScale(1, 1),"));
  lines.push(indent(level + 1, "ClipsDescendants = true,"));
  lines.push(indent(level, "}, {"));

  document.nodes.forEach((node) => {
    lines.push(
      ...renderChildElement(
        node,
        level + 1,
        {
          parentHasLayout: false,
          parentWidth: document.width,
          parentHeight: document.height,
          isRoot: document.nodes.length === 1 && settings.rootSizing === "fill",
          isStoryMode: true,
        },
        settings,
        animationPlans,
        interactionPlans,
        customScrollbarPlans,
        customRefs,
        pressPlans,
      ),
    );
  });

  lines.push(indent(level, "})"));
  return lines;
}

// Builds an animated show/hide for every `@leave` node that an interaction
// actually toggles. Returns the transition plans (for the spring locals + the
// driving effect) and the synthesized AnimationPlans that re-use the existing
// fade/UIScale rendering. Nodes here are excluded from collectAnimationPlans so
// they don't also get a mount-only enter.
function collectTransitionPlans(
  nodes: UiNode[],
  settings: NormalizedSettings,
  interactionPlans: InteractionPlans,
  warnings: ConversionWarning[],
): { plans: TransitionPlan[]; animationPlans: Map<string, AnimationPlan> } {
  const plans: TransitionPlan[] = [];
  const animationPlans = new Map<string, AnimationPlan>();
  if (settings.animationProvider === "none" || !settings.animateTaggedNodes) {
    return { plans, animationPlans };
  }

  let index = 1;
  const visit = (node: UiNode) => {
    const leave = node.animation?.leave;
    if (leave) {
      const visibility = resolveVisibilityCondition(node, interactionPlans);
      if (!visibility) {
        warnings.push({
          nodeId: node.id,
          nodeName: node.name,
          message: `@leave on "${node.name}" has no effect — the node is never hidden by a tab or show/hide interaction.`,
        });
      } else {
        const enter = node.animation?.enter;
        const hasEnter = Boolean(enter);
        const enterStartScale = enter ? getEnterInitialScale(enter, settings) : 1;
        const leaveEndScale = leaveScaleFor(leave, settings);
        const hasScale = enterStartScale !== 1 || leaveEndScale !== 1;
        const base = `${lowerFirst(sanitizeIdentifier(node.name || "Node"))}Reveal${index}`;
        index += 1;

        const presenceBinding = `${base}Presence`;
        const presenceSpring = `${base}PresenceSpring`;
        const scaleBinding = `${base}Scale`;
        const scaleSpring = `${base}ScaleSpring`;

        plans.push({
          nodeId: node.id,
          presenceBinding,
          presenceSpring,
          scaleBinding,
          scaleSpring,
          hasScale,
          presenceInit: visibility.startsShown && !hasEnter ? 1 : 0,
          scaleInit: hasEnter ? enterStartScale : 1,
          leaveEndScale,
          shownExpr: visibility.shownExpr,
          depVar: visibility.depVar,
        });

        animationPlans.set(node.id, {
          nodeId: node.id,
          bindingName: hasScale ? scaleBinding : "",
          springName: hasScale ? scaleSpring : "",
          fadeBindingName: presenceBinding,
          revealVisibleGetter: presenceBinding,
          hoverTintGoal: 0,
          pressTintGoal: 0,
          hasScale,
          hasTint: false,
          initialScale: 1,
          restScale: 1,
          hoverScale: 1,
          pressScale: 1,
          hasInteraction: false,
        });
      }
    }

    node.children.forEach(visit);
  };

  nodes.forEach(visit);
  return { plans, animationPlans };
}

// The Lua condition (React state form) that's true while the node should show,
// whether it starts shown, and the state var to key the effect on.
function resolveVisibilityCondition(node: UiNode, plans: InteractionPlans): { shownExpr: string; startsShown: boolean; depVar: string } | undefined {
  for (const interaction of node.interactions) {
    if (interaction.type === "tab" && interaction.role === "panel") {
      const plan = plans.tabs.get(interaction.group);
      if (plan) {
        return { shownExpr: `${plan.variableName} == ${luaString(interaction.value)}`, startsShown: plan.defaultValue === interaction.value, depVar: plan.variableName };
      }
    }
    if (interaction.type === "visibility" && interaction.role === "target") {
      const plan = plans.visibility.get(interaction.target);
      if (plan) {
        return { shownExpr: `${plan.variableName}`, startsShown: plan.defaultVisible, depVar: plan.variableName };
      }
    }
  }
  return undefined;
}

// The scale a leaving node settles to: shrink collapses inward, grow/pop bursts
// outward, fade stays at full size (opacity only).
function leaveScaleFor(effect: AnimationEffect, settings: NormalizedSettings): number {
  if (effect === "shrink") return settings.enterScale;
  if (effect === "grow" || effect === "pop") return settings.hoverScale;
  return 1;
}

function renderTransitionLocals(plans: TransitionPlan[], level: number): string[] {
  const lines: string[] = [];
  plans.forEach((plan) => {
    lines.push(indent(level, `local ${plan.presenceBinding}, ${plan.presenceSpring} = useRippleSpring(${round(plan.presenceInit, 3)})`));
    if (plan.hasScale) {
      lines.push(indent(level, `local ${plan.scaleBinding}, ${plan.scaleSpring} = useRippleSpring(${round(plan.scaleInit, 3)})`));
    }
    lines.push(indent(level, "React.useEffect(function()"));
    lines.push(indent(level + 1, `local shown = ${plan.shownExpr}`));
    lines.push(indent(level + 1, `${plan.presenceSpring}:setGoal(shown and 1 or 0)`));
    if (plan.hasScale) {
      lines.push(indent(level + 1, `${plan.scaleSpring}:setGoal(shown and 1 or ${round(plan.leaveEndScale, 3)})`));
    }
    lines.push(indent(level, `end, { ${plan.depVar} })`));
  });
  return lines;
}

function renderAssets(assets: AssetRef[], settings: NormalizedSettings): string[] {
  if (settings.assetProvider === "asphalt") {
    if (assets.length === 0) {
      return ["local ASSETS = {} -- No raster assets detected."];
    }

    return [
      `local ASSETS = ${requireExpression(settings.asphaltRequirePath)}`,
      "-- Generated by Asphalt from exported Figma PNG assets.",
    ];
  }

  const lines = ["local ASSETS = {"];

  if (assets.length === 0) {
    lines.push(indent(1, "-- No raster assets detected."));
  }

  for (const asset of assets) {
    lines.push(indent(1, `[${luaString(asset.key)}] = "rbxassetid://0", -- ${asset.nodeName} -> ${asset.fileName}`));
  }

  lines.push("}");
  return lines;
}

function assetLookupKey(assetKey: string, settings: NormalizedSettings): string {
  if (settings.assetProvider === "asphalt" && !settings.asphaltStripExtensions) {
    return `${assetKey}.png`;
  }

  return assetKey;
}

function renderInteractionLocals(plans: InteractionPlans, level: number): string[] {
  const lines: string[] = [];

  plans.tabs.forEach((plan) => {
    lines.push(indent(level, `local ${plan.variableName}, ${plan.setterName} = React.useState(${luaString(plan.defaultValue)})`));
  });

  plans.visibility.forEach((plan) => {
    lines.push(indent(level, `local ${plan.variableName}, ${plan.setterName} = React.useState(${plan.defaultVisible ? "true" : "false"})`));
  });

  return lines;
}

function collectCustomScrollbarPlans(nodes: UiNode[]): CustomScrollbarPlan[] {
  const plans: CustomScrollbarPlan[] = [];
  let index = 1;

  const visit = (node: UiNode) => {
    if (node.kind === "scrolling-frame") {
      const scrollbars = getCustomScrollbarTracks(node);
      if (scrollbars.length > 0) {
        const baseName = sanitizeIdentifier(node.name || "Scroll");
        plans.push({
          scrollNodeId: node.id,
          scrollerName: generatedScrollerName(node),
          scrollRefName: `${lowerFirst(baseName)}ScrollRef${index}`,
          tracks: scrollbars.map((scrollbar, trackIndex) => ({
            axis: scrollbar.axis,
            trackNodeId: scrollbar.track.id,
            thumbNodeId: scrollbar.thumb?.id,
            trackRefName: `${lowerFirst(baseName)}TrackRef${index}_${trackIndex + 1}`,
            thumbRefName: `${lowerFirst(baseName)}ThumbRef${index}_${trackIndex + 1}`,
          })),
        });
        index += 1;
      }
    }

    node.children.forEach(visit);
  };

  nodes.forEach(visit);
  return plans;
}

function collectCustomScrollbarRefs(plans: CustomScrollbarPlan[]): Map<string, string> {
  const refs = new Map<string, string>();

  plans.forEach((plan) => {
    plan.tracks.forEach((track) => {
      refs.set(track.trackNodeId, track.trackRefName);
      if (track.thumbNodeId) {
        refs.set(track.thumbNodeId, track.thumbRefName);
      }
    });
  });

  return refs;
}

function renderCustomScrollbarLocals(plans: CustomScrollbarPlan[], level: number): string[] {
  const lines: string[] = [];

  plans.forEach((plan) => {
    lines.push(indent(level, `local ${plan.scrollRefName} = React.useRef(nil)`));
    plan.tracks.forEach((track) => {
      lines.push(indent(level, `local ${track.trackRefName} = React.useRef(nil)`));
      lines.push(indent(level, `local ${track.thumbRefName} = React.useRef(nil)`));
      lines.push(indent(level, `useCustomScrollbar(${plan.scrollRefName}, ${track.trackRefName}, ${track.thumbRefName}, ${luaString(track.axis)})`));
    });
  });

  return lines;
}

function renderCustomScrollbarHelpers(): string[] {
  return [
    "local function useCustomScrollbar(scrollRef, trackRef, thumbRef, axis)",
    "    React.useEffect(function()",
    "        local scroller = scrollRef.current",
    "        local track = trackRef.current",
    "        local thumb = thumbRef.current or track",
    "        if not scroller or not track or not thumb then",
    "            return nil",
    "        end",
    "",
    "        local connections = {}",
    "        local function update()",
    "            local window = scroller.AbsoluteWindowSize",
    "            local canvas = scroller.AbsoluteCanvasSize",
    "            local position = scroller.CanvasPosition",
    "",
    "            if axis == \"x\" then",
    "                local viewport = math.max(window.X, 1)",
    "                local total = math.max(canvas.X, viewport)",
    "                local trackLength = math.max(track.AbsoluteSize.X, 1)",
    "                local ratio = math.clamp(viewport / total, 0, 1)",
    "                local thumbLength = math.max(8, trackLength * ratio)",
    "                local maxCanvas = math.max(total - viewport, 1)",
    "                local progress = math.clamp(position.X / maxCanvas, 0, 1)",
    "                local maxTravel = math.max(trackLength - thumbLength, 0)",
    "                thumb.Size = UDim2.new(0, thumbLength, thumb.Size.Y.Scale, thumb.Size.Y.Offset)",
    "                thumb.Position = UDim2.new(0, maxTravel * progress, thumb.Position.Y.Scale, thumb.Position.Y.Offset)",
    "                track.Visible = total > viewport + 1",
    "            else",
    "                local viewport = math.max(window.Y, 1)",
    "                local total = math.max(canvas.Y, viewport)",
    "                local trackLength = math.max(track.AbsoluteSize.Y, 1)",
    "                local ratio = math.clamp(viewport / total, 0, 1)",
    "                local thumbLength = math.max(8, trackLength * ratio)",
    "                local maxCanvas = math.max(total - viewport, 1)",
    "                local progress = math.clamp(position.Y / maxCanvas, 0, 1)",
    "                local maxTravel = math.max(trackLength - thumbLength, 0)",
    "                thumb.Size = UDim2.new(thumb.Size.X.Scale, thumb.Size.X.Offset, 0, thumbLength)",
    "                thumb.Position = UDim2.new(thumb.Position.X.Scale, thumb.Position.X.Offset, 0, maxTravel * progress)",
    "                track.Visible = total > viewport + 1",
    "            end",
    "        end",
    "",
    "        table.insert(connections, scroller:GetPropertyChangedSignal(\"CanvasPosition\"):Connect(update))",
    "        table.insert(connections, scroller:GetPropertyChangedSignal(\"AbsoluteCanvasSize\"):Connect(update))",
    "        table.insert(connections, scroller:GetPropertyChangedSignal(\"AbsoluteWindowSize\"):Connect(update))",
    "        table.insert(connections, track:GetPropertyChangedSignal(\"AbsoluteSize\"):Connect(update))",
    "        update()",
    "",
    "        return function()",
    "            for _, connection in ipairs(connections) do",
    "                connection:Disconnect()",
    "            end",
    "        end",
    "    end, {})",
    "end",
  ];
}

function collectAnimationPlans(nodes: UiNode[], settings: NormalizedSettings, skip: Set<string>): Map<string, AnimationPlan> {
  const plans = new Map<string, AnimationPlan>();
  if (settings.animationProvider === "none") {
    return plans;
  }

  let index = 1;
  const visit = (node: UiNode) => {
    // `@leave` nodes are handled by the transition system (which owns their
    // enter + exit), so skip them here to avoid a duplicate mount-only enter.
    if (skip.has(node.id)) {
      node.children.forEach(visit);
      return;
    }

    const spec = settings.animateTaggedNodes ? node.animation : undefined;
    const tagged = Boolean(spec);
    const isButton = node.kind === "button" || node.kind === "image-button";
    // Auto-animate buttons ONLY when the user hasn't written any animation tag.
    // The moment a user adds a tag (scale or tint), they're in control — auto
    // grow/shrink stops being added on top.
    const useAutomatic = !tagged && Boolean(settings.animateButtons && isButton);

    const hoverEffect = tagged ? spec?.hover : undefined;
    const pressEffect = tagged ? spec?.press : undefined;
    const enterEffect = tagged ? spec?.enter : undefined;
    const hoverTint = tagged ? spec?.hoverTint : undefined;
    const pressTint = tagged ? spec?.pressTint : undefined;

    const hasExplicitScale = Boolean(hoverEffect || pressEffect || enterEffect);
    const hasScale = hasExplicitScale || useAutomatic;

    const hoverTintGoal = tintGoal(hoverTint, settings.hoverTintAmount);
    const pressTintGoal = tintGoal(pressTint, settings.pressTintAmount);
    const hasTint = hoverTintGoal !== 0 || pressTintGoal !== 0;

    if (hasScale || hasTint) {
      const baseName = sanitizeIdentifier(node.name || node.kind || "Node");
      const variableBase = `${lowerFirst(baseName)}Motion${index}`;
      index += 1;

      const hoverScale = !hasScale ? 1
        : hoverEffect ? scaleForEffect(hoverEffect, "hover", settings)
        : useAutomatic ? settings.hoverScale
        : 1;
      const pressScale = !hasScale ? 1
        : pressEffect ? scaleForEffect(pressEffect, "press", settings)
        : useAutomatic ? settings.pressScale
        : 1;
      const initialScale = hasScale && enterEffect
        ? getEnterInitialScale(enterEffect, settings)
        : 1;

      plans.set(node.id, {
        nodeId: node.id,
        bindingName: hasScale ? `${variableBase}Scale` : "",
        springName: hasScale ? `${variableBase}ScaleSpring` : "",
        fadeBindingName: hasScale && enterEffect === "fade" ? `${variableBase}Fade` : undefined,
        fadeSpringName: hasScale && enterEffect === "fade" ? `${variableBase}FadeSpring` : undefined,
        tintBindingName: hasTint ? `${variableBase}Tint` : undefined,
        tintSpringName: hasTint ? `${variableBase}TintSpring` : undefined,
        hoverTintGoal,
        pressTintGoal,
        hasScale,
        hasTint,
        initialScale,
        restScale: 1,
        hoverScale,
        pressScale,
        hasInteraction: hasScale || hasTint,
        enterEffect: hasScale ? enterEffect : undefined,
      });
    }

    node.children.forEach(visit);
  };

  nodes.forEach(visit);
  return plans;
}

function collectInteractionPlans(nodes: UiNode[]): InteractionPlans {
  const plans: InteractionPlans = {
    tabs: new Map(),
    visibility: new Map(),
  };

  const visit = (node: UiNode) => {
    node.interactions.forEach((interaction) => {
      if (interaction.type === "tab") {
        let plan = plans.tabs.get(interaction.group);
        if (!plan) {
          const groupName = sanitizeIdentifier(interaction.group);
          plan = {
            group: interaction.group,
            variableName: `${lowerFirst(groupName)}Tab`,
            setterName: `set${groupName.charAt(0).toUpperCase()}${groupName.slice(1)}Tab`,
            defaultValue: "",
          };
          plans.tabs.set(interaction.group, plan);
        }

        if (interaction.role === "button" && !plan.firstButton) {
          plan.firstButton = interaction.value;
        }

        if (interaction.role === "panel" && !plan.firstPanel) {
          plan.firstPanel = interaction.value;
        }

        if (interaction.default || !plan.defaultValue) {
          plan.defaultValue = interaction.value;
        }
      }

      if (interaction.type === "visibility" && interaction.role === "target") {
        const targetName = sanitizeIdentifier(interaction.target);
        plans.visibility.set(interaction.target, {
          target: interaction.target,
          variableName: `${lowerFirst(targetName)}Visible`,
          setterName: `set${targetName.charAt(0).toUpperCase()}${targetName.slice(1)}Visible`,
          defaultVisible: interaction.defaultVisible,
        });
      }
    });

    node.children.forEach(visit);
  };

  nodes.forEach(visit);

  plans.tabs.forEach((plan) => {
    plan.defaultValue = plan.defaultValue || plan.firstButton || plan.firstPanel || "default";
  });

  return plans;
}

function hasInteractionPlans(plans: InteractionPlans): boolean {
  return plans.tabs.size > 0 || plans.visibility.size > 0;
}

// Resolves every `@pressed` variant to the button whose GuiState drives it and
// builds one plan per host. Springs need Ripple, so smooth degrades to instant
// when animations are off. Unpaired variants get a warning and are left alone.
function collectPressStatePlans(nodes: UiNode[], settings: NormalizedSettings, warnings: ConversionWarning[]): PressPlans {
  const hosts = new Map<string, PressStatePlan>();
  const variants = new Map<string, PressStatePlan>();
  let index = 1;

  const visit = (node: UiNode, parent: UiNode | undefined) => {
    node.children.forEach((child) => visit(child, node));

    if (!node.pressedState) {
      return;
    }

    const host = resolvePressHost(node, parent);
    if (!host) {
      warnings.push({
        nodeId: node.id,
        nodeName: node.name,
        message: `@pressed layer "${node.name}" has no paired button nearby; it was left as a normal layer.`,
      });
      return;
    }

    const transition = node.pressedState.transition === "smooth" && settings.animationProvider !== "none" ? "smooth" : "instant";

    let plan = hosts.get(host.id);
    if (!plan) {
      const base = sanitizeIdentifier(host.name || "Button");
      const lower = lowerFirst(base);
      const cap = `${base.charAt(0).toUpperCase()}${base.slice(1)}`;
      const suffix = `Pressed${index}`;
      index += 1;
      plan = {
        hostNodeId: host.id,
        transition,
        variableName: transition === "instant" ? `${lower}${suffix}` : undefined,
        setterName: transition === "instant" ? `set${cap}${suffix}` : undefined,
        bindingName: transition === "smooth" ? `${lower}${suffix}` : undefined,
        springName: transition === "smooth" ? `${lower}${suffix}Spring` : undefined,
        variantNodeIds: [],
      };
      hosts.set(host.id, plan);
    }

    plan.variantNodeIds.push(node.id);
    variants.set(node.id, plan);
  };

  nodes.forEach((node) => visit(node, undefined));
  return { hosts, variants };
}

// Pairing priority: the parent if it's a button (nested overlay) → a sibling
// whose name matches the variant's base name (SprintButton ← SprintButtonPressed)
// → the nearest sibling button.
function resolvePressHost(variant: UiNode, parent: UiNode | undefined): UiNode | undefined {
  if (!parent) {
    return undefined;
  }

  if (isButtonKind(parent)) {
    return parent;
  }

  const siblings = parent.children.filter((child) => child.id !== variant.id);
  const base = pressBaseName(variant.name);
  const byName = base.length > 0 ? siblings.find((sibling) => normalizedName(sibling.name) === base) : undefined;
  if (byName) {
    return byName;
  }

  return siblings.find(isButtonKind);
}

function isButtonKind(node: UiNode): boolean {
  return node.kind === "button" || node.kind === "image-button";
}

function normalizedName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

// Strips a trailing state word so a variant pairs with its base sibling.
function pressBaseName(name: string): string {
  return normalizedName(name).replace(/(pressed|down|held|active|selected|press)$/, "");
}

function hasSmoothPress(plans: PressPlans): boolean {
  for (const plan of plans.hosts.values()) {
    if (plan.transition === "smooth") {
      return true;
    }
  }
  return false;
}

// A no-op plan that carries only a press-state transparency hook. Used when a
// host/variant node has no animation of its own.
function emptyPressPlan(nodeId: string): AnimationPlan {
  return {
    nodeId,
    bindingName: "",
    springName: "",
    hoverTintGoal: 0,
    pressTintGoal: 0,
    hasScale: false,
    hasTint: false,
    initialScale: 1,
    restScale: 1,
    hoverScale: 1,
    pressScale: 1,
    hasInteraction: false,
  };
}

// Smooth variants reuse the fade-transparency plumbing: hand the visual
// renderers a plan carrying the press spring's binding as `fadeBindingName`.
function withPressFade(plan: AnimationPlan | undefined, variant: PressStatePlan | undefined): AnimationPlan | undefined {
  if (!variant || variant.transition !== "smooth" || !variant.bindingName) {
    return plan;
  }
  return { ...(plan ?? emptyPressPlan(variant.hostNodeId)), fadeBindingName: variant.bindingName };
}

// The host hides its own visual while held (transparency, not Visible — so it
// keeps the press). instant → step off the boolean state; smooth → fade out
// against `1 - binding`, the mirror of the variant's fade-in.
function withPressHide(plan: AnimationPlan | undefined, host: PressStatePlan | undefined): AnimationPlan | undefined {
  if (!host) {
    return plan;
  }
  const base = plan ?? emptyPressPlan(host.hostNodeId);
  if (host.transition === "smooth" && host.bindingName) {
    return { ...base, pressHideFadeBinding: host.bindingName };
  }
  if (host.variableName) {
    return { ...base, pressHideVariable: host.variableName };
  }
  return base;
}

function pressSetLines(plan: PressStatePlan, level: number, pressed: boolean): string[] {
  if (plan.transition === "smooth" && plan.springName) {
    return [indent(level, `${plan.springName}:setGoal(${pressed ? "1" : "0"})`)];
  }

  if (plan.setterName) {
    return [indent(level, `${plan.setterName}(${pressed ? "true" : "false"})`)];
  }

  return [];
}

// GroupTransparency for a CanvasGroup-wrapped press host/variant: 0 = shown,
// 1 = hidden. Host hides on press; smooth variant fades in (mirror).
function renderPressGroupTransparency(
  level: number,
  pressHostPlan: PressStatePlan | undefined,
  pressVariantPlan: PressStatePlan | undefined,
  isGroupHost: boolean,
  isGroupVariant: boolean,
): string[] {
  if (isGroupHost && pressHostPlan) {
    if (pressHostPlan.transition === "smooth" && pressHostPlan.bindingName) {
      return [indent(level, `GroupTransparency = ${pressHostPlan.bindingName},`)];
    }
    if (pressHostPlan.variableName) {
      return [indent(level, `GroupTransparency = ${pressHostPlan.variableName} and 1 or 0,`)];
    }
  }
  if (isGroupVariant && pressVariantPlan && pressVariantPlan.bindingName) {
    return [indent(level, `GroupTransparency = ${pressVariantPlan.bindingName}:map(function(v) return 1 - v end),`)];
  }
  return [];
}

function renderPressStateLocals(hosts: Map<string, PressStatePlan>, level: number): string[] {
  const lines: string[] = [];

  hosts.forEach((plan) => {
    if (plan.transition === "smooth" && plan.bindingName && plan.springName) {
      lines.push(indent(level, `local ${plan.bindingName}, ${plan.springName} = useRippleSpring(0)`));
    } else if (plan.variableName && plan.setterName) {
      lines.push(indent(level, `local ${plan.variableName}, ${plan.setterName} = React.useState(false)`));
    }
  });

  return lines;
}

function getEnterInitialScale(effect: AnimationEffect | undefined, settings: NormalizedSettings): number {
  if (effect === "pop" || effect === "grow" || effect === "fade") {
    return settings.enterScale;
  }

  if (effect === "shrink") {
    return settings.hoverScale;
  }

  return 1;
}

// Tint goal as a signed value in [-1, 1] used by tintColor().
// Positive = lighten toward white, negative = darken toward black.
function tintGoal(effect: "lighten" | "darken" | undefined, amount: number): number {
  if (effect === "lighten") return Math.max(0, Math.min(1, amount));
  if (effect === "darken") return -Math.max(0, Math.min(1, amount));
  return 0;
}

function scaleForEffect(effect: AnimationEffect, trigger: "hover" | "press", settings: NormalizedSettings): number {
  if (effect === "grow" || effect === "pop") {
    return settings.hoverScale;
  }

  if (effect === "shrink") {
    return settings.pressScale;
  }

  if (effect === "none") {
    return 1;
  }

  return trigger === "hover" ? settings.hoverScale : settings.pressScale;
}

// Pixel values shrink on smaller viewports via the `screenScale` binding from
// useAutoScale. React-Lua bindings expose `.map(fn)` for derived values.
// Used for plain numbers (UIStroke.Thickness, UITextSizeConstraint min/max).
function pixelNumber(value: number, scaled: boolean): string {
  if (!scaled) return String(round(value));
  return `screenScale:map(function(s) return ${round(value)} * s end)`;
}

// For UDim properties prefer Scale — Roblox evaluates Scale × parent.AbsoluteSize.<axis>
// natively, so the value follows the container without React rerenders.
function axisScaleUDim(value: number, axisSize: number, scaled: boolean): string {
  if (value === 0) return "UDim.new(0, 0)";
  if (!scaled || axisSize <= 0) return `UDim.new(0, ${round(value)})`;
  return `UDim.new(${round(value / axisSize, 5)}, 0)`;
}

// UICorner.CornerRadius is emitted as a plain design-pixel UDim
// (`UDim.new(0, 20)`). The runtime `useAutoScale` hook's pixel-walker rescales
// every UICorner descendant by `target.AbsoluteSize.X / designWidth` so corners
// stay proportional across all viewports.
function cornerScaleUDim(value: number): string {
  if (value === 0) return "UDim.new(0, 0)";
  return `UDim.new(0, ${round(value)})`;
}

function autoScaleEnabledFor(context: RenderContext, settings: NormalizedSettings): boolean {
  // Story mode used to be excluded because of an earlier UIScale-wrapper
  // approach. That wrapper is gone; current mechanisms (Scale UDim, useAutoScale
  // hook keyed on root's AbsoluteSize, stroke walker) work in both contexts.
  void context;
  return Boolean(settings.autoScaleToDesign);
}

function renderAutoScaleHelpers(): string[] {
  return [
    "-- Watches a GuiObject's AbsoluteSize via a ref and returns a binding with",
    "-- the uniform scale needed to fit the design (width × height) inside it.",
    "-- Also walks descendants to rescale UIStroke.Thickness whenever the",
    "-- viewport changes (strokes added later are picked up automatically).",
    "local function useAutoScale(designWidth, designHeight)",
    "    local scale, setScale = React.useBinding(1)",
    "    local ref = React.useRef(nil)",
    "",
    "    React.useEffect(function()",
    "        local instance = ref.current",
    "        if not instance or not instance:IsA(\"GuiObject\") then return end",
    "        local function update()",
    "            local size = instance.AbsoluteSize",
    "            if size.X <= 0 or size.Y <= 0 then return end",
    "            setScale(math.min(size.X / designWidth, size.Y / designHeight))",
    "        end",
    "        update()",
    "        local conn = instance:GetPropertyChangedSignal(\"AbsoluteSize\"):Connect(update)",
    "        return function() conn:Disconnect() end",
    "    end, {})",
    "",
    "    React.useEffect(function()",
    "        local target = ref.current",
    "        if not target or not target:IsA(\"GuiObject\") then return end",
    "",
    "        local strokes = {}   -- UIStroke -> original Thickness",
    "        local corners = {}   -- UICorner -> original CornerRadius (UDim)",
    "        local function register(child)",
    "            if child:IsA(\"UIStroke\") and not strokes[child] then",
    "                strokes[child] = child.Thickness",
    "            elseif child:IsA(\"UICorner\") and not corners[child] then",
    "                corners[child] = child.CornerRadius",
    "            end",
    "        end",
    "        local function applyScale()",
    "            local size = target.AbsoluteSize",
    "            if size.X <= 0 then return end",
    "            local factor = size.X / designWidth",
    "            for stroke, original in pairs(strokes) do",
    "                if stroke.Parent then",
    "                    stroke.Thickness = original * factor",
    "                else",
    "                    strokes[stroke] = nil",
    "                end",
    "            end",
    "            for corner, original in pairs(corners) do",
    "                if corner.Parent then",
    "                    corner.CornerRadius = UDim.new(original.Scale, original.Offset * factor)",
    "                else",
    "                    corners[corner] = nil",
    "                end",
    "            end",
    "        end",
    "        for _, descendant in pairs(target:GetDescendants()) do",
    "            register(descendant)",
    "        end",
    "        local addedConn = target.DescendantAdded:Connect(function(d)",
    "            register(d)",
    "            applyScale()",
    "        end)",
    "        local sizeConn = target:GetPropertyChangedSignal(\"AbsoluteSize\"):Connect(applyScale)",
    "        applyScale()",
    "        return function()",
    "            addedConn:Disconnect()",
    "            sizeConn:Disconnect()",
    "        end",
    "    end, {})",
    "",
    "    return scale, ref",
    "end",
  ];
}

function renderAnimationHelpers(): string[] {
  return [
    "local function fadeTransparency(baseTransparency, progress)",
    "    return 1 - ((1 - baseTransparency) * progress)",
    "end",
    "",
    "-- Signed t: positive = lighten toward white, negative = darken toward black.",
    "local function tintColor(base, t)",
    "    if t > 0 then",
    "        return base:Lerp(Color3.fromRGB(255, 255, 255), math.min(1, t))",
    "    elseif t < 0 then",
    "        return base:Lerp(Color3.fromRGB(0, 0, 0), math.min(1, -t))",
    "    end",
    "    return base",
    "end",
    "",
    "local function cleanupRippleSubscription(cleanup)",
    "    if typeof(cleanup) == \"function\" then",
    "        cleanup()",
    "    elseif cleanup and cleanup.Disconnect then",
    "        cleanup:Disconnect()",
    "    end",
    "end",
    "",
    "local function useRippleSpring(initialValue)",
    "    local binding, setBinding = React.useBinding(initialValue)",
    "    local springRef = React.useRef(nil)",
    "",
    "    if springRef.current == nil then",
    "        springRef.current = ripple.createSpring(initialValue, {",
    "            tension = springConfig.tension,",
    "            friction = springConfig.friction,",
    "            mass = springConfig.mass,",
    "            precision = springConfig.precision,",
    "            start = true,",
    "        })",
    "    end",
    "",
    "    React.useEffect(function()",
    "        local spring = springRef.current",
    "        local cleanup = spring:onChange(function(value)",
    "            setBinding(value)",
    "        end)",
    "",
    "        return function()",
    "            cleanupRippleSubscription(cleanup)",
    "        end",
    "    end, {})",
    "",
    "    return binding, springRef.current",
    "end",
  ];
}

function renderAnimationLocals(plans: Map<string, AnimationPlan>, level: number): string[] {
  const lines: string[] = [];

  plans.forEach((plan) => {
    // Transition nodes declare their springs in renderTransitionLocals.
    if (plan.revealVisibleGetter) {
      return;
    }
    if (plan.hasScale) {
      lines.push(indent(level, `local ${plan.bindingName}, ${plan.springName} = useRippleSpring(${round(plan.initialScale, 3)})`));
      if (plan.initialScale !== plan.restScale) {
        lines.push(indent(level, "React.useEffect(function()"));
        lines.push(indent(level + 1, `${plan.springName}:setGoal(${round(plan.restScale, 3)})`));
        lines.push(indent(level, "end, {})"));
      }
      if (plan.fadeBindingName && plan.fadeSpringName) {
        lines.push(indent(level, `local ${plan.fadeBindingName}, ${plan.fadeSpringName} = useRippleSpring(0)`));
        lines.push(indent(level, "React.useEffect(function()"));
        lines.push(indent(level + 1, `${plan.fadeSpringName}:setGoal(1)`));
        lines.push(indent(level, "end, {})"));
      }
    }
    if (plan.hasTint && plan.tintBindingName && plan.tintSpringName) {
      lines.push(indent(level, `local ${plan.tintBindingName}, ${plan.tintSpringName} = useRippleSpring(0)`));
    }
  });

  return lines;
}

function renderChildElement(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  customScrollbarPlans: CustomScrollbarPlan[],
  customRefs: Map<string, string>,
  pressPlans: PressPlans,
): string[] {
  const lines = renderElement(node, level, context, settings, animationPlans, interactionPlans, customScrollbarPlans, customRefs, pressPlans);
  lines[0] = `${indent(level, `${childKey(node)} = `)}${lines[0].trimStart()}`;
  lines[lines.length - 1] = `${lines[lines.length - 1]},`;
  return lines;
}

function renderElement(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  customScrollbarPlans: CustomScrollbarPlan[],
  customRefs: Map<string, string>,
  pressPlans: PressPlans,
): string[] {
  const customScrollbarPlan = customScrollbarPlans.find((plan) => plan.scrollNodeId === node.id);
  if (node.kind === "scrolling-frame" && customScrollbarPlan) {
    return renderCustomScrollingFrameElement(node, customScrollbarPlan, level, context, settings, animationPlans, interactionPlans, customScrollbarPlans, customRefs, pressPlans);
  }

  const lines: string[] = [];
  const pressHostPlan = pressPlans.hosts.get(node.id);
  const pressVariantPlan = pressPlans.variants.get(node.id);
  // A press host/variant that is a CONTAINER can't hide via own-transparency
  // (children stay visible) or `Visible` (the host loses the press → it
  // oscillates). Render it as a CanvasGroup and drive `GroupTransparency`,
  // which hides the whole subtree at once while staying Active. CanvasGroup
  // isn't a GuiButton or ImageLabel, so only plain frames qualify.
  const canGroup = node.kind === "frame";
  const isGroupHost = Boolean(pressHostPlan) && node.children.length > 0 && canGroup;
  const isGroupVariant = Boolean(pressVariantPlan && pressVariantPlan.transition === "smooth") && node.children.length > 0 && canGroup;
  const isPressGroup = isGroupHost || isGroupVariant;
  // Grouped nodes hide via GroupTransparency, so don't also drive their own
  // transparency (that path only covers the node's own fill, not children).
  const animationPlan = isPressGroup
    ? animationPlans.get(node.id)
    : withPressHide(withPressFade(animationPlans.get(node.id), pressVariantPlan), pressHostPlan);
  const className = isPressGroup ? "CanvasGroup" : getRobloxClass(node);

  lines.push(indent(level, `e("${className}", {`));
  lines.push(...renderProps(node, level + 1, context, settings, animationPlan, interactionPlans, customRefs, pressHostPlan, pressVariantPlan));
  lines.push(...renderPressGroupTransparency(level + 1, pressHostPlan, pressVariantPlan, isGroupHost, isGroupVariant));
  lines.push(indent(level, "}, {"));
  renderReactChildren(node, level + 1, context, settings, animationPlans, interactionPlans, customScrollbarPlans, customRefs, animationPlan, pressPlans).forEach((line) => lines.push(line));
  lines.push(indent(level, "})"));
  return lines;
}

function renderCustomScrollingFrameElement(
  node: UiNode,
  plan: CustomScrollbarPlan,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  customScrollbarPlans: CustomScrollbarPlan[],
  customRefs: Map<string, string>,
  pressPlans: PressPlans,
): string[] {
  const lines: string[] = [];
  const animationPlan = animationPlans.get(node.id);
  const contentChildren = node.children.filter((child) => !isCustomScrollbarTrack(child));
  const trackIds = new Set(plan.tracks.map((track) => track.trackNodeId));

  lines.push(indent(level, "e(\"Frame\", {"));
  lines.push(...renderWrapperFrameProps(node, level + 1, context, settings, interactionPlans));
  lines.push(indent(level + 1, "BackgroundTransparency = 1,"));
  lines.push(indent(level, "}, {"));
  lines.push(indent(level + 1, "GeneratedScroller = e(\"ScrollingFrame\", {"));
  lines.push(indent(level + 2, `Name = ${luaString(plan.scrollerName)},`));
  lines.push(indent(level + 2, `ref = ${plan.scrollRefName},`));
  lines.push(indent(level + 2, "Size = UDim2.fromScale(1, 1),"));
  lines.push(indent(level + 2, "Position = UDim2.fromScale(0, 0),"));
  lines.push(indent(level + 2, "LayoutOrder = 1,"));
  lines.push(indent(level + 2, `ZIndex = ${Math.max(1, node.zIndex)},`));
  lines.push(indent(level + 2, "ClipsDescendants = true,"));
  lines.push(...renderVisualProps(node, level + 2, settings, animationPlan));
  lines.push(...renderScrollingFrameProps(node, level + 2, true));
  lines.push(...renderAnimationEventProps(node, level + 2, animationPlan, pressPlans.hosts.get(node.id)));
  lines.push(...renderInteractionEventProps(node, level + 2, interactionPlans));
  lines.push(indent(level + 1, "}, {"));
  renderReactChildren(
    {
      ...node,
      children: contentChildren,
    },
    level + 2,
    context,
    settings,
    animationPlans,
    interactionPlans,
    customScrollbarPlans,
    customRefs,
    animationPlan,
    pressPlans,
  ).forEach((line) => lines.push(line));
  lines.push(indent(level + 1, "}),"));

  node.children
    .filter((child) => trackIds.has(child.id))
    .forEach((track) => {
      lines.push(
        ...renderChildElement(
          track,
          level + 1,
          {
            parentHasLayout: false,
            parentWidth: Math.max(1, node.width),
            parentHeight: Math.max(1, node.height),
            isRoot: false,
          },
          settings,
          animationPlans,
          interactionPlans,
          customScrollbarPlans,
          customRefs,
          pressPlans,
        ),
      );
    });

  lines.push(indent(level, "})"));
  return lines;
}

function renderReactChildren(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  customScrollbarPlans: CustomScrollbarPlan[],
  customRefs: Map<string, string>,
  animationPlan: AnimationPlan | undefined,
  pressPlans: PressPlans,
): string[] {
  const lines: string[] = [];

  // No UIScale wrapper here — that would double-scale together with
  // UDim2.fromScale sizes. Instead screenScale (set by the useAutoScale hook
  // through the root frame's ref) is used to bind individual pixel-based
  // properties (UIStroke.Thickness, UICorner.CornerRadius, padding offsets).

  if (animationPlan?.hasScale) {
    lines.push(indent(level, "GeneratedScale = e(\"UIScale\", {"));
    lines.push(indent(level + 1, `Scale = ${animationPlan.bindingName},`));
    lines.push(indent(level, "}),"));
  }

  const scaled = autoScaleEnabledFor(context, settings);

  if (node.cornerRadius && node.cornerRadius > 0) {
    lines.push(indent(level, "GeneratedCorner = e(\"UICorner\", {"));
    lines.push(indent(level + 1, `CornerRadius = ${cornerScaleUDim(node.cornerRadius)},`));
    lines.push(indent(level, "}),"));
  }

  const stroke = node.strokes[0];
  if (stroke && node.strokeWeight && node.strokeWeight > 0) {
    // Plain design pixels — useAutoScale's stroke effect rescales every
    // UIStroke descendant of the root on mount and on viewport changes.
    lines.push(indent(level, "GeneratedStroke = e(\"UIStroke\", {"));
    lines.push(indent(level + 1, `Color = ${color3(stroke.color)},`));
    lines.push(indent(level + 1, `Transparency = ${transparency(stroke.color.a)},`));
    lines.push(indent(level + 1, `Thickness = ${round(node.strokeWeight)},`));
    lines.push(indent(level, "}),"));
  }

  if (settings.includeGradients && node.gradients.length > 0) {
    lines.push(...renderGradientChild(node.gradients[0], level));
  }

  if (shouldRenderAspectRatio(node, settings)) {
    lines.push(indent(level, "GeneratedAspectRatio = e(\"UIAspectRatioConstraint\", {"));
    lines.push(indent(level + 1, `AspectRatio = ${round(node.width / Math.max(node.height, 1), 4)},`));
    // FitWithinMaxSize keeps the frame inside the parent on aspects that
    // differ from the design (ultrawide, iPhone landscape, mobile portrait) —
    // ScaleWithParentSize + DominantAxis.Width would force width-fill and let
    // height overflow the viewport.
    lines.push(indent(level + 1, "AspectType = Enum.AspectType.FitWithinMaxSize,"));
    lines.push(indent(level + 1, "DominantAxis = Enum.DominantAxis.Width,"));
    lines.push(indent(level, "}),"));
  }

  if (settings.includeSizeConstraints && !context.isRoot && node.width > 0 && node.height > 0) {
    lines.push(indent(level, "GeneratedSizeConstraint = e(\"UISizeConstraint\", {"));
    lines.push(indent(level + 1, `MinSize = Vector2.new(${round(node.width * settings.minSizeScale)}, ${round(node.height * settings.minSizeScale)}),`));
    lines.push(indent(level + 1, `MaxSize = Vector2.new(${round(node.width * settings.maxSizeScale)}, ${round(node.height * settings.maxSizeScale)}),`));
    lines.push(indent(level, "}),"));
  }

  if (settings.textScaling && node.kind === "text" && node.text) {
    const minTextSize = Math.max(1, settings.minTextSize);
    const maxTextSize = Math.max(settings.minTextSize, round(node.text.fontSize * settings.maxTextScale));
    lines.push(indent(level, "GeneratedTextSizeConstraint = e(\"UITextSizeConstraint\", {"));
    lines.push(indent(level + 1, `MinTextSize = ${pixelNumber(minTextSize, scaled)},`));
    lines.push(indent(level + 1, `MaxTextSize = ${pixelNumber(maxTextSize, scaled)},`));
    lines.push(indent(level, "}),"));
  }

  if (node.layout && settings.includeLayout) {
    lines.push(...renderLayoutChild(node.layout, level, scaled, node.width, node.height));
  }

  if (node.layout && settings.includePadding) {
    lines.push(...renderPaddingChild(node.layout, level, scaled, node.width, node.height));
  }

  node.children.forEach((child) => {
    lines.push(
      ...renderChildElement(
        child,
        level,
        {
          parentHasLayout: Boolean(node.layout && settings.includeLayout),
          parentWidth: Math.max(1, node.width),
          parentHeight: Math.max(1, node.height),
          isRoot: false,
        },
        settings,
        animationPlans,
        interactionPlans,
        customScrollbarPlans,
        customRefs,
        pressPlans,
      ),
    );
  });

  return lines;
}

function renderProps(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlan: AnimationPlan | undefined,
  interactionPlans: InteractionPlans,
  customRefs: Map<string, string>,
  pressHostPlan: PressStatePlan | undefined,
  pressVariantPlan: PressStatePlan | undefined,
): string[] {
  const lines: string[] = [];
  const anchor = getAnchor(node, settings, context);
  const visibilityExpression = renderVisibilityExpression(node, interactionPlans);

  lines.push(indent(level, `Name = ${luaString(node.name)},`));
  if (customRefs.has(node.id)) {
    lines.push(indent(level, `ref = ${customRefs.get(node.id)},`));
  } else if (context.isRoot && settings.autoScaleToDesign && context.parentWidth > 0 && context.parentHeight > 0) {
    // Same ref both in real-mode and storyMode — useAutoScale keys off the
    // root's AbsoluteSize, which is correct in both contexts.
    lines.push(indent(level, "ref = screenScaleRef,"));
  }
  lines.push(indent(level, `Size = ${renderSize(node, context, settings)},`));

  // Text nodes get a separate sizing path. Using hugAutomaticSize for them
  // would emit AutomaticSize.X for HUG text, shrinking the label to the
  // text's Roblox-font width — usually narrower than the design width.
  // textAutomaticSize keeps the Figma width on X and only auto-fits height.
  const automaticSize = node.kind === "text" ? textAutomaticSize(node) : hugAutomaticSize(node);
  if (automaticSize) {
    lines.push(indent(level, `AutomaticSize = ${automaticSize},`));
  }

  if (anchor.x !== 0 || anchor.y !== 0) {
    lines.push(indent(level, `AnchorPoint = Vector2.new(${round(anchor.x)}, ${round(anchor.y)}),`));
  }

  if (!context.parentHasLayout) {
    lines.push(indent(level, `Position = ${renderPosition(node, context, settings, anchor)},`));
  }

  lines.push(indent(level, `LayoutOrder = ${node.zIndex},`));
  lines.push(indent(level, `ZIndex = ${Math.max(1, node.zIndex)},`));

  // A `@leave` node drives Visible off its presence binding so the exit
  // animation can finish before it disappears (and it auto-shows when the
  // binding rises again). Highest priority — it replaces the raw tab/show-hide
  // binding, which instead feeds the spring goal via a useEffect.
  if (animationPlan?.revealVisibleGetter) {
    lines.push(indent(level, `Visible = ${animationPlan.revealVisibleGetter}:map(function(v) return v > 0.001 end),`));
  } else if (pressVariantPlan && pressVariantPlan.transition === "instant" && pressVariantPlan.variableName) {
    lines.push(indent(level, `Visible = ${pressVariantPlan.variableName},`));
  } else if (pressVariantPlan && pressVariantPlan.transition === "smooth") {
    lines.push(indent(level, "Visible = true,"));
  } else if (visibilityExpression) {
    lines.push(indent(level, `Visible = ${visibilityExpression},`));
  } else if (!node.visible) {
    lines.push(indent(level, "Visible = false,"));
  }

  if (node.clipsContent || node.kind === "scrolling-frame") {
    lines.push(indent(level, "ClipsDescendants = true,"));
  }

  lines.push(...renderVisualProps(node, level, settings, animationPlan));
  lines.push(...renderClassProps(node, level, settings, animationPlan));
  lines.push(...renderAnimationEventProps(node, level, animationPlan, pressHostPlan));
  lines.push(...renderInteractionEventProps(node, level, interactionPlans));
  return lines;
}

function renderWrapperFrameProps(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  interactionPlans: InteractionPlans,
): string[] {
  const lines: string[] = [];
  const anchor = getAnchor(node, settings, context);
  const visibilityExpression = renderVisibilityExpression(node, interactionPlans);

  lines.push(indent(level, `Name = ${luaString(node.name)},`));
  lines.push(indent(level, `Size = ${renderSize(node, context, settings)},`));

  // Text nodes get a separate sizing path. Using hugAutomaticSize for them
  // would emit AutomaticSize.X for HUG text, shrinking the label to the
  // text's Roblox-font width — usually narrower than the design width.
  // textAutomaticSize keeps the Figma width on X and only auto-fits height.
  const automaticSize = node.kind === "text" ? textAutomaticSize(node) : hugAutomaticSize(node);
  if (automaticSize) {
    lines.push(indent(level, `AutomaticSize = ${automaticSize},`));
  }

  if (anchor.x !== 0 || anchor.y !== 0) {
    lines.push(indent(level, `AnchorPoint = Vector2.new(${round(anchor.x)}, ${round(anchor.y)}),`));
  }

  if (!context.parentHasLayout) {
    lines.push(indent(level, `Position = ${renderPosition(node, context, settings, anchor)},`));
  }

  lines.push(indent(level, `LayoutOrder = ${node.zIndex},`));
  lines.push(indent(level, `ZIndex = ${Math.max(1, node.zIndex)},`));

  if (visibilityExpression) {
    lines.push(indent(level, `Visible = ${visibilityExpression},`));
  } else if (!node.visible) {
    lines.push(indent(level, "Visible = false,"));
  }

  if (node.clipsContent || node.kind === "scrolling-frame") {
    lines.push(indent(level, "ClipsDescendants = true,"));
  }

  return lines;
}

function renderVisualProps(
  node: UiNode,
  level: number,
  settings: NormalizedSettings,
  animationPlan: AnimationPlan | undefined,
): string[] {
  const lines: string[] = [];
  const fill = node.fills[0];
  const hasGradient = settings.includeGradients && node.gradients.length > 0;
  const backgroundTransparency = fill ? transparency(fill.color.a * node.opacity) : hasGradient ? 0 : 1;

  if (node.kind === "text") {
    lines.push(indent(level, "BackgroundTransparency = 1,"));
    return lines;
  }

  if (node.kind === "image" || node.kind === "image-button") {
    if (fill) {
      lines.push(indent(level, `BackgroundColor3 = ${renderBackgroundColor(fill.color, animationPlan)},`));
      lines.push(indent(level, `BackgroundTransparency = ${renderTransparency(backgroundTransparency, animationPlan)},`));
    } else {
      lines.push(indent(level, "BackgroundTransparency = 1,"));
    }
    lines.push(indent(level, `ImageTransparency = ${renderTransparency(transparency(node.opacity), animationPlan)},`));
    lines.push(indent(level, "ScaleType = Enum.ScaleType.Fit,"));
    if (node.assetKey) {
      lines.push(indent(level, `Image = ASSETS[${luaString(assetLookupKey(node.assetKey, settings))}],`));
    }
    return lines;
  }

  if (fill) {
    lines.push(indent(level, `BackgroundColor3 = ${renderBackgroundColor(fill.color, animationPlan)},`));
    lines.push(indent(level, `BackgroundTransparency = ${renderTransparency(backgroundTransparency, animationPlan)},`));
  } else if (hasGradient) {
    // No solid fill, only a UIGradient. The gradient's Color stops are
    // multiplied by BackgroundColor3 at render time, so keeping it white shows
    // the true colors — and a tint spring can darken/lighten the whole
    // gradient by lerping the multiplier away from white. Route the white
    // through renderBackgroundColor so the tint reactivity gets injected.
    lines.push(indent(level, `BackgroundColor3 = ${renderBackgroundColor(WHITE_COLOR, animationPlan)},`));
    lines.push(indent(level, `BackgroundTransparency = ${renderTransparency(0, animationPlan)},`));
  } else {
    lines.push(indent(level, "BackgroundTransparency = 1,"));
  }

  lines.push(indent(level, "BorderSizePixel = 0,"));
  return lines;
}

function renderClassProps(
  node: UiNode,
  level: number,
  settings: NormalizedSettings,
  animationPlan: AnimationPlan | undefined,
): string[] {
  if (node.kind === "text") {
    const hasGradient = settings.includeGradients && node.gradients.length > 0;
    return renderTextProps(node.text, level, settings, animationPlan, hasGradient);
  }

  if (node.kind === "button") {
    return [
      indent(level, "Text = \"\","),
      indent(level, "AutoButtonColor = false,"),
    ];
  }

  if (node.kind === "image-button") {
    return [indent(level, "AutoButtonColor = false,")];
  }

  if (node.kind === "scrolling-frame") {
    return renderScrollingFrameProps(node, level, false);
  }

  return [];
}

function renderScrollingFrameProps(node: UiNode, level: number, hideScrollbar: boolean): string[] {
  const axis = getScrollAxis(node);
  const thickness = hideScrollbar || node.scroll?.scrollbar === "hidden" || node.scroll?.scrollbar === "custom" ? 0 : node.scroll?.thickness ?? (node.scroll?.scrollbar === "thin" ? 4 : 6);

  return [
    indent(level, `ScrollBarThickness = ${thickness},`),
    indent(level, "CanvasSize = UDim2.fromScale(0, 0),"),
    indent(level, `ScrollingDirection = ${scrollingDirectionEnum(axis)},`),
    indent(level, `AutomaticCanvasSize = ${automaticSizeEnum(axis)},`),
  ];
}

function renderTextProps(
  text: TextValue | undefined,
  level: number,
  settings: NormalizedSettings,
  animationPlan: AnimationPlan | undefined,
  hasGradient: boolean,
): string[] {
  if (!text) {
    return [];
  }

  const lines = [
    indent(level, `Text = ${luaString(text.characters)},`),
    indent(level, "RichText = false,"),
    indent(level, "TextWrapped = true,"),
    indent(level, settings.textScaling ? "TextScaled = true," : `TextSize = ${text.fontSize},`),
    indent(level, `Font = ${fontEnum(text.fontFamily, text.fontStyle)},`),
    indent(level, `TextXAlignment = ${textHorizontalEnum(text.horizontalAlign)},`),
    indent(level, `TextYAlignment = ${textVerticalEnum(text.verticalAlign)},`),
  ];

  if (text.color) {
    lines.push(indent(level, `TextColor3 = ${color3(text.color)},`));
    lines.push(indent(level, `TextTransparency = ${renderTransparency(transparency(text.color.a), animationPlan)},`));
  } else if (hasGradient) {
    // Roblox UIGradient on a TextLabel multiplies the gradient stops by
    // TextColor3. Default TextColor3 is black (0,0,0), which would multiply
    // the whole gradient to black. Force white so the gradient renders its
    // true colors. (Figma text with only a gradient fill has no solid color,
    // so text.color is undefined here.)
    lines.push(indent(level, "TextColor3 = Color3.fromRGB(255, 255, 255),"));
  }

  if (text.lineHeight) {
    lines.push(indent(level, `LineHeight = ${round(text.lineHeight / Math.max(text.fontSize, 1), 3)},`));
  }

  return lines;
}

// One GuiState handler drives both the node's own hover/press animation and,
// when this node is a `@pressed` host, the variant swap — a React props table
// can carry only a single `[React.Change.GuiState]`.
function renderAnimationEventProps(
  node: UiNode,
  level: number,
  animationPlan: AnimationPlan | undefined,
  pressHostPlan: PressStatePlan | undefined,
): string[] {
  const animates = Boolean(animationPlan?.hasInteraction);
  if (!animates && !pressHostPlan) {
    return [];
  }

  const lines: string[] = [];
  if (node.kind !== "button" && node.kind !== "image-button") {
    lines.push(indent(level, "Active = true,"));
  }

  const scaleSpring = animates && animationPlan!.hasScale ? animationPlan!.springName : undefined;
  const tintSpring = animates && animationPlan!.hasTint ? animationPlan!.tintSpringName : undefined;

  lines.push(indent(level, "[React.Change.GuiState] = function(rbx)"));
  lines.push(indent(level + 1, "if rbx.GuiState == Enum.GuiState.Press then"));
  if (scaleSpring) {
    lines.push(indent(level + 2, `${scaleSpring}:setGoal(${round(animationPlan!.pressScale, 3)})`));
  }
  if (tintSpring) {
    lines.push(indent(level + 2, `${tintSpring}:setGoal(${round(animationPlan!.pressTintGoal, 3)})`));
  }
  if (pressHostPlan) {
    lines.push(...pressSetLines(pressHostPlan, level + 2, true));
  }
  lines.push(indent(level + 1, "elseif rbx.GuiState == Enum.GuiState.Hover then"));
  if (scaleSpring) {
    lines.push(indent(level + 2, `${scaleSpring}:setGoal(${round(animationPlan!.hoverScale, 3)})`));
  }
  if (tintSpring) {
    lines.push(indent(level + 2, `${tintSpring}:setGoal(${round(animationPlan!.hoverTintGoal, 3)})`));
  }
  if (pressHostPlan) {
    lines.push(...pressSetLines(pressHostPlan, level + 2, false));
  }
  lines.push(indent(level + 1, "else"));
  if (scaleSpring) {
    lines.push(indent(level + 2, `${scaleSpring}:setGoal(${round(animationPlan!.restScale, 3)})`));
  }
  if (tintSpring) {
    lines.push(indent(level + 2, `${tintSpring}:setGoal(0)`));
  }
  if (pressHostPlan) {
    lines.push(...pressSetLines(pressHostPlan, level + 2, false));
  }
  lines.push(indent(level + 1, "end"));
  lines.push(indent(level, "end,"));

  return lines;
}

function renderInteractionEventProps(node: UiNode, level: number, plans: InteractionPlans): string[] {
  const actions = renderInteractionActions(node, plans);
  if (actions.length === 0) {
    return [];
  }

  const lines: string[] = [];
  lines.push(indent(level, "[React.Event.Activated] = function()"));
  actions.forEach((actionLine) => {
    lines.push(indent(level + 1, actionLine));
  });
  lines.push(indent(level, "end,"));
  return lines;
}

function renderInteractionActions(node: UiNode, plans: InteractionPlans): string[] {
  const lines: string[] = [];

  node.interactions.forEach((interaction) => {
    if (interaction.type === "tab" && interaction.role === "button") {
      const plan = plans.tabs.get(interaction.group);
      if (plan) {
        lines.push(`${plan.setterName}(${luaString(interaction.value)})`);
      }
    }

    if (interaction.type === "visibility" && interaction.role === "trigger") {
      const plan = plans.visibility.get(interaction.target);
      if (!plan) {
        return;
      }

      if (interaction.action === "show") {
        lines.push(`${plan.setterName}(true)`);
      } else if (interaction.action === "hide") {
        lines.push(`${plan.setterName}(false)`);
      } else {
        lines.push(`${plan.setterName}(function(current) return not current end)`);
      }
    }
  });

  return lines;
}

function renderVisibilityExpression(node: UiNode, plans: InteractionPlans): string | undefined {
  for (const interaction of node.interactions) {
    if (interaction.type === "tab" && interaction.role === "panel") {
      const plan = plans.tabs.get(interaction.group);
      if (plan) {
        return `${plan.variableName} == ${luaString(interaction.value)}`;
      }
    }

    if (interaction.type === "visibility" && interaction.role === "target") {
      const plan = plans.visibility.get(interaction.target);
      if (plan) {
        return plan.variableName;
      }
    }
  }

  return undefined;
}

// Maps Figma's `layoutSizing*` "HUG" axes to the corresponding Roblox
// `AutomaticSize` enum. We can only safely emit `AutomaticSize` on an axis if
// no child uses `UDim2.fromScale` on that axis — Roblox treats fromScale
// children as contributing 0 to the hug calculation, which collapses the
// container. A child contributes a real size only when it has an explicit
// `Fixed` sizing on that axis (renderSize emits an offset for it).
//
// (Distinct from `automaticSizeEnum(axis)` further down which handles scroll
// axes for ScrollingFrame.)
// For text nodes: always preserve the Figma-defined width. Roblox shrinks
// HUG text via AutomaticSize.X to the Roblox-font-rendered width, which is
// often noticeably narrower than the designer's intent (especially for long
// paragraphs that *visually* span a card in Figma even when their bounding
// box is technically HUG). Only emit AutomaticSize.Y, and only when the user
// asked for auto height in Figma (textAutoResize HEIGHT or WIDTH_AND_HEIGHT,
// or layoutSizingVertical=HUG inside auto-layout).
function textAutomaticSize(node: UiNode): string | undefined {
  if (node.kind !== "text" || !node.text) return undefined;
  const autoResize = node.text.textAutoResize;
  const yHugged =
    node.sizingVertical === "hug" ||
    autoResize === "height" ||
    autoResize === "width-and-height";
  return yHugged ? "Enum.AutomaticSize.Y" : undefined;
}

function hugAutomaticSize(node: UiNode): string | undefined {
  const hugX = node.sizingHorizontal === "hug" && node.children.every((child) => child.sizingHorizontal === "fixed");
  const hugY = node.sizingVertical === "hug" && node.children.every((child) => child.sizingVertical === "fixed");
  if (hugX && hugY) return "Enum.AutomaticSize.XY";
  if (hugX) return "Enum.AutomaticSize.X";
  if (hugY) return "Enum.AutomaticSize.Y";
  return undefined;
}

function getRobloxClass(node: UiNode): "Frame" | "TextLabel" | "ImageLabel" | "TextButton" | "ImageButton" | "ScrollingFrame" {
  switch (node.kind) {
    case "text":
      return "TextLabel";
    case "image":
      return "ImageLabel";
    case "image-button":
      return "ImageButton";
    case "button":
      return "TextButton";
    case "scrolling-frame":
      return "ScrollingFrame";
    default:
      return "Frame";
  }
}

// Roblox UIStroke always draws OUTWARD, so a Figma inside/center stroke renders
// `thickness` (or half) larger than the design and can overflow its parent.
// Inset the box by the part of the stroke that would poke out so the rendered
// outer edge matches Figma. Leaf-only — insetting a container would shift its
// children (which are positioned against the un-inset size).
function strokeInsetPx(node: UiNode): number {
  if (node.children.length > 0) {
    return 0;
  }
  const stroke = node.strokes[0];
  if (!stroke || !node.strokeWeight || node.strokeWeight <= 0) {
    return 0;
  }
  if (node.strokeAlign === "inside") {
    return node.strokeWeight;
  }
  if (node.strokeAlign === "center") {
    return node.strokeWeight / 2;
  }
  return 0;
}

function effectiveBox(node: UiNode): { x: number; y: number; width: number; height: number } {
  const inset = strokeInsetPx(node);
  if (inset <= 0) {
    return { x: node.x, y: node.y, width: node.width, height: node.height };
  }
  return {
    x: node.x + inset,
    y: node.y + inset,
    width: Math.max(1, node.width - 2 * inset),
    height: Math.max(1, node.height - 2 * inset),
  };
}

function renderSize(node: UiNode, context: RenderContext, settings: NormalizedSettings): string {
  const box = effectiveBox(node);
  if (context.isRoot) {
    if (settings.rootSizing === "fill") {
      return settings.sizingMode === "scale" ? "UDim2.fromScale(1, 1)" : udim2Offset(box.width, box.height);
    }

    return udim2Offset(box.width, box.height);
  }

  if (settings.sizingMode === "scale") {
    return udim2Scale(safeRatio(box.width, context.parentWidth), safeRatio(box.height, context.parentHeight));
  }

  return udim2Offset(box.width, box.height);
}

function renderPosition(node: UiNode, context: RenderContext, settings: NormalizedSettings, anchor: { x: number; y: number }): string {
  if (context.isRoot) {
    if (settings.rootSizing === "fill") {
      // Center the root frame so any UIAspectRatioConstraint letterboxing is
      // symmetric. Anchor is forced to (0.5, 0.5) in getAnchor for the same
      // root, so the frame still covers the same area.
      return settings.sizingMode === "scale" ? "UDim2.fromScale(0.5, 0.5)" : udim2Offset(0, 0);
    }
    return settings.sizingMode === "scale" ? "UDim2.fromScale(0, 0)" : udim2Offset(0, 0);
  }

  const box = effectiveBox(node);
  const x = box.x + box.width * anchor.x;
  const y = box.y + box.height * anchor.y;

  if (settings.sizingMode === "scale") {
    return udim2Scale(safeRatio(x, context.parentWidth), safeRatio(y, context.parentHeight));
  }

  return udim2Offset(x, y);
}

function getAnchor(node: UiNode, settings: NormalizedSettings, context?: RenderContext): { x: number; y: number } {
  // Priority: explicit `@anchor:*` tag → centered root frame (for symmetric
  // letterboxing under UIAspectRatioConstraint) → auto-center for animated
  // nodes → Figma constraints → default top-left.
  if (node.anchorOverride) {
    return node.anchorOverride;
  }

  if (context && context.isRoot && settings.rootSizing === "fill") {
    return { x: 0.5, y: 0.5 };
  }

  if (settings.autoCenterAnchorForAnimated && nodeHasAnimation(node, settings)) {
    return { x: 0.5, y: 0.5 };
  }

  if (!settings.useFigmaConstraints || !node.constraints) {
    return { x: 0, y: 0 };
  }

  return {
    x: axisAnchor(node.constraints.horizontal),
    y: axisAnchor(node.constraints.vertical),
  };
}

function nodeHasAnimation(node: UiNode, settings: NormalizedSettings): boolean {
  if (settings.animationProvider === "none") {
    return false;
  }
  const isButton = node.kind === "button" || node.kind === "image-button";
  const taggedAnimated = Boolean(settings.animateTaggedNodes && node.animation);
  const autoAnimated = Boolean(settings.animateButtons && isButton);
  return taggedAnimated || autoAnimated;
}

function axisAnchor(value: FigmaConstraintValue): number {
  switch (value) {
    case "center":
      return 0.5;
    case "max":
      return 1;
    default:
      return 0;
  }
}

function shouldRenderAspectRatio(node: UiNode, settings: NormalizedSettings): boolean {
  if (settings.aspectRatioMode === "none" || node.width <= 0 || node.height <= 0) {
    return false;
  }

  if (settings.aspectRatioMode === "images") {
    return node.kind === "image" || node.kind === "image-button";
  }

  return true;
}

function getCustomScrollbarTracks(node: UiNode): CustomScrollbarTrack[] {
  return node.children
    .filter(isCustomScrollbarTrack)
    .map((track) => ({
      axis: track.scrollbar?.axis || firstScrollbarAxis(getScrollAxis(node)),
      track,
      thumb: findScrollbarThumb(track),
    }));
}

function isCustomScrollbarTrack(node: UiNode): boolean {
  return node.scrollbar?.role === "track";
}

function findScrollbarThumb(track: UiNode): UiNode | undefined {
  return track.children.find((child) => child.scrollbar?.role === "thumb") || track.children[0];
}

function firstScrollbarAxis(axis: ScrollAxis): "x" | "y" {
  return axis === "x" ? "x" : "y";
}

function getScrollAxis(node: UiNode): ScrollAxis {
  if (node.scroll?.axis) {
    return node.scroll.axis;
  }

  if (node.layout?.direction === "horizontal") {
    return "x";
  }

  return "y";
}

function scrollingDirectionEnum(axis: ScrollAxis): string {
  switch (axis) {
    case "x":
      return "Enum.ScrollingDirection.X";
    case "xy":
      return "Enum.ScrollingDirection.XY";
    default:
      return "Enum.ScrollingDirection.Y";
  }
}

function automaticSizeEnum(axis: ScrollAxis): string {
  switch (axis) {
    case "x":
      return "Enum.AutomaticSize.X";
    case "xy":
      return "Enum.AutomaticSize.XY";
    default:
      return "Enum.AutomaticSize.Y";
  }
}

function generatedScrollerName(node: UiNode): string {
  return `${node.name} Scroll`;
}

function renderGradientChild(gradient: GradientPaintValue, level: number): string[] {
  const lines = [
    indent(level, "GeneratedGradient = e(\"UIGradient\", {"),
    indent(level + 1, `Rotation = ${round(gradient.rotation)},`),
    indent(level + 1, "Color = ColorSequence.new({"),
  ];

  gradient.stops.forEach((stop, index) => {
    const suffix = index === gradient.stops.length - 1 ? "" : ",";
    lines.push(indent(level + 2, `ColorSequenceKeypoint.new(${round(stop.position, 3)}, ${color3(stop.color)})${suffix}`));
  });

  lines.push(indent(level + 1, "}),"));

  if (gradient.stops.some((stop) => stop.color.a < 1)) {
    lines.push(indent(level + 1, "Transparency = NumberSequence.new({"));
    gradient.stops.forEach((stop, index) => {
      const suffix = index === gradient.stops.length - 1 ? "" : ",";
      lines.push(indent(level + 2, `NumberSequenceKeypoint.new(${round(stop.position, 3)}, ${transparency(stop.color.a)})${suffix}`));
    });
    lines.push(indent(level + 1, "}),"));
  }

  lines.push(indent(level, "}),"));
  return lines;
}

function renderLayoutChild(layout: LayoutValue, level: number, scaled: boolean, parentWidth: number, parentHeight: number): string[] {
  const fillAxis = layout.direction === "horizontal" ? parentWidth : parentHeight;
  const lines = [
    indent(level, "GeneratedLayout = e(\"UIListLayout\", {"),
    indent(level + 1, `FillDirection = Enum.FillDirection.${layout.direction === "horizontal" ? "Horizontal" : "Vertical"},`),
    indent(level + 1, "SortOrder = Enum.SortOrder.LayoutOrder,"),
    indent(level + 1, `Padding = ${axisScaleUDim(layout.itemSpacing, fillAxis, scaled)},`),
  ];

  if (layout.direction === "horizontal") {
    lines.push(indent(level + 1, `HorizontalAlignment = ${horizontalAlignment(layout.primaryAlign)},`));
    lines.push(indent(level + 1, `VerticalAlignment = ${verticalAlignment(layout.counterAlign)},`));
  } else {
    lines.push(indent(level + 1, `HorizontalAlignment = ${horizontalAlignment(layout.counterAlign)},`));
    lines.push(indent(level + 1, `VerticalAlignment = ${verticalAlignment(layout.primaryAlign)},`));
  }

  lines.push(indent(level, "}),"));
  return lines;
}

function renderPaddingChild(layout: LayoutValue, level: number, scaled: boolean, parentWidth: number, parentHeight: number): string[] {
  return [
    indent(level, "GeneratedPadding = e(\"UIPadding\", {"),
    indent(level + 1, `PaddingTop = ${axisScaleUDim(layout.paddingTop, parentHeight, scaled)},`),
    indent(level + 1, `PaddingRight = ${axisScaleUDim(layout.paddingRight, parentWidth, scaled)},`),
    indent(level + 1, `PaddingBottom = ${axisScaleUDim(layout.paddingBottom, parentHeight, scaled)},`),
    indent(level + 1, `PaddingLeft = ${axisScaleUDim(layout.paddingLeft, parentWidth, scaled)},`),
    indent(level, "}),"),
  ];
}

function horizontalAlignment(align: LayoutAlign): string {
  switch (align) {
    case "center":
      return "Enum.HorizontalAlignment.Center";
    case "max":
      return "Enum.HorizontalAlignment.Right";
    default:
      return "Enum.HorizontalAlignment.Left";
  }
}

function verticalAlignment(align: LayoutAlign): string {
  switch (align) {
    case "center":
      return "Enum.VerticalAlignment.Center";
    case "max":
      return "Enum.VerticalAlignment.Bottom";
    default:
      return "Enum.VerticalAlignment.Top";
  }
}

function fontEnum(fontFamily: string | undefined, fontStyle: string | undefined): string {
  const family = (fontFamily || "").toLowerCase();
  const weight = detectFontWeight(fontStyle);

  if (family.includes("mono")) {
    return "Enum.Font.Code";
  }

  if (family.includes("source")) {
    if (weight === "black" || weight === "bold") return "Enum.Font.SourceSansBold";
    if (weight === "semibold" || weight === "medium") return "Enum.Font.SourceSansSemibold";
    if (weight === "light") return "Enum.Font.SourceSansLight";
    return /italic|oblique/i.test(fontStyle || "") ? "Enum.Font.SourceSansItalic" : "Enum.Font.SourceSans";
  }

  if (family.includes("arial")) {
    return weight === "regular" || weight === "light" ? "Enum.Font.Arial" : "Enum.Font.ArialBold";
  }

  switch (weight) {
    case "black":
      return "Enum.Font.GothamBlack";
    case "bold":
      return "Enum.Font.GothamBold";
    case "semibold":
      return "Enum.Font.GothamSemibold";
    case "medium":
      return "Enum.Font.GothamMedium";
    default:
      return "Enum.Font.Gotham";
  }
}

// Figma's `fontStyle` is the human-readable weight name ("Black", "Bold",
// "Semibold", "Bold Italic", …). Map it to the nearest Roblox weight bucket.
// Order matters — "Semibold" contains "bold" and must be matched first.
function detectFontWeight(fontStyle: string | undefined): "black" | "bold" | "semibold" | "medium" | "light" | "regular" {
  const style = (fontStyle || "").toLowerCase();
  if (/black|heavy|extra[\s-]?bold|ultra[\s-]?bold/.test(style)) return "black";
  if (/semi[\s-]?bold|demi[\s-]?bold/.test(style)) return "semibold";
  if (/bold/.test(style)) return "bold";
  if (/medium/.test(style)) return "medium";
  if (/light|thin/.test(style)) return "light";
  return "regular";
}

function textHorizontalEnum(align: TextValue["horizontalAlign"]): string {
  switch (align) {
    case "center":
      return "Enum.TextXAlignment.Center";
    case "right":
      return "Enum.TextXAlignment.Right";
    default:
      return "Enum.TextXAlignment.Left";
  }
}

function textVerticalEnum(align: TextValue["verticalAlign"]): string {
  switch (align) {
    case "center":
      return "Enum.TextYAlignment.Center";
    case "bottom":
      return "Enum.TextYAlignment.Bottom";
    default:
      return "Enum.TextYAlignment.Top";
  }
}

function childKey(node: UiNode): string {
  const base = sanitizeIdentifier(node.name || node.kind || "Node");
  return `${base}_${node.zIndex}`;
}

function udim2Offset(x: number, y: number): string {
  return `UDim2.fromOffset(${round(x)}, ${round(y)})`;
}

function udim2Scale(x: number, y: number): string {
  return `UDim2.fromScale(${round(x, 5)}, ${round(y, 5)})`;
}

function color3(color: Rgba): string {
  return `Color3.fromRGB(${toByte(color.r)}, ${toByte(color.g)}, ${toByte(color.b)})`;
}

function renderTransparency(baseTransparency: number, animationPlan: AnimationPlan | undefined): string {
  if (animationPlan?.fadeBindingName) {
    return `${animationPlan.fadeBindingName}:map(function(progress) return fadeTransparency(${round(baseTransparency, 3)}, progress) end)`;
  }

  // Smooth press host: fade the base out as the variant fades in (mirror).
  if (animationPlan?.pressHideFadeBinding) {
    return `${animationPlan.pressHideFadeBinding}:map(function(progress) return fadeTransparency(${round(baseTransparency, 3)}, 1 - progress) end)`;
  }

  // Instant press host: snap the base's visual to fully transparent while held.
  if (animationPlan?.pressHideVariable) {
    return `${animationPlan.pressHideVariable} and 1 or ${round(baseTransparency, 3)}`;
  }

  return String(round(baseTransparency, 3));
}

function renderBackgroundColor(color: Rgba, animationPlan: AnimationPlan | undefined): string {
  if (animationPlan?.tintBindingName) {
    return `${animationPlan.tintBindingName}:map(function(t) return tintColor(${color3(color)}, t) end)`;
  }
  return color3(color);
}

function safeRatio(value: number, total: number): number {
  if (!Number.isFinite(total) || total === 0) {
    return 0;
  }

  return value / total;
}

function transparency(alpha: number): number {
  return round(1 - Math.min(1, Math.max(0, alpha)), 3);
}

function toByte(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 255);
}

function luaString(value: string): string {
  return JSON.stringify(value);
}

function sanitizeIdentifier(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^([0-9])/, "_$1");
  return cleaned || "App";
}

function lowerFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function indent(level: number, value: string): string {
  return `${"    ".repeat(level)}${value}`;
}

function round(value: number, precision = 2): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, value));
}
