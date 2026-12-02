import type {
  AnimationEffect,
  AssetRef,
  ConversionWarning,
  ExportResult,
  ExportSettings,
  FigmaConstraintValue,
  LayoutAlign,
  LayoutValue,
  Rgba,
  ScrollAxis,
  TextValue,
  UiDocument,
  UiNode,
} from "../types";
import { requireExpression } from "./requireExpression";
import { fontFaceExpression, isSingleLineHug, robloxLineHeight, robloxTextSize } from "../fonts";
import { figmaRotationToRoblox, rotatedTopLeftOffset } from "./rotation";
import {
  childInherited,
  constTerm,
  effectFades,
  effectiveInherited,
  effectScaleParam,
  paramDegrees,
  paramFraction,
  paramScale,
  slideDistanceFor,
  EMPTY_INHERITED,
  fadeExpression,
  IDLE_WAVE_LUAU,
  idleOffsetTerms,
  idleRotationTerms,
  idleScaleTerms,
  type Inherited,
  mapTerm,
  offsetExpression,
  rotationExpression,
  scaleExpression,
  signalTerm,
  slideVector,
  spinAngle,
  type Term,
  tintExpression,
  udim2OffsetExpr,
  usesIdle,
} from "./motion";
import { flexItemProps, gradientProps, layoutFlexProps, perCornerProps, shadowProps, strokeBaseTransparency, strokeProps } from "./modifiers";

type NormalizedSettings = ExportSettings;

type RenderContext = {
  parentHasLayout: boolean;
  parentWidth: number;
  parentHeight: number;
  isRoot: boolean;
  isStoryMode?: boolean;
  // Animations cascading from ancestors (see motion.ts).
  inherited?: Inherited;
  // The parent's Auto Layout, for UIFlexItem on "Fill container" children.
  parentLayout?: LayoutValue;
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
  // Reveal/leave transition scale binding — an extra UIScale factor, separate
  // from the hover/press scale spring so a `@leave` button keeps its feedback.
  revealScaleBinding?: string;
  // Hover/press tilt: a rotation spring (degrees added to the base Rotation).
  tiltBindingName?: string;
  tiltSpringName?: string;
  hoverTilt?: number;
  pressTilt?: number;
  // Enter/leave movement driven by `progressBinding` (0 hidden … 1 shown):
  // the enter fade spring for mount animations, the presence spring for
  // transitions. Vectors are design px; spins are degrees.
  progressBinding?: string;
  enterVector?: { x: number; y: number };
  leaveVector?: { x: number; y: number };
  enterSpin?: number;
  leaveSpin?: number;
  // Transitions only: Lua condition (state form) true while shown.
  shownExpr?: string;
  // Seconds before the mount animation starts (`@stagger`).
  enterDelay?: number;
};

// Everything that animates one node's properties (own plan + cascade).
type NodeMotion = {
  fades: Term[];
  tints: Term[];
  hidden?: Term;
  mirror?: Term;
  scaleOwn: Term[];
  scaleCounter: Term[];
  offsets: Term[];
  rotations: Term[];
};

const NO_MOTION: NodeMotion = { fades: [], tints: [], scaleOwn: [], scaleCounter: [], offsets: [], rotations: [] };

// The idle clock binding (`local clock = useClock()`).
const CLOCK = "clock";

// The external presence flag (`local visible = props.visible ~= false`) every
// `@leave` transition follows, so game code can animate the whole screen out.
const EXTERNAL_VISIBLE = "visible";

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
  deps: string[];
  // Seconds the show side waits (`@stagger` children); hides stay immediate.
  enterDelay?: number;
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
  mobileOnly: false,
  ignoreGuiInset: "off",
  rootName: "App",
  instanceNameStyle: "pascal",
  sizingMode: "scale",
  rootSizing: "fill",
  useFigmaConstraints: true,
  aspectRatioMode: "all",
  includeSizeConstraints: false,
  minSizeScale: 0.5,
  maxSizeScale: 1.5,
  textScaling: true,
  minTextSize: 9,
  maxTextScale: 1,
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
  slideDistance: 40,
  tiltAngle: 6,
  videRequirePath: "@pkg/Vide",
  // Unused by the React target (helpers are inlined here), but required by the
  // shared ExportSettings type.
  videUtilRequirePath: "@shared/utils/VideUtil",
  reactRequirePath: "@pkg/React",
  reactRobloxRequirePath: "@pkg/ReactRoblox",
  storyRequirePath: "",
  rippleRequirePath: "@pkg/Ripple",
  videRippleRequirePath: "@pkg/VideRipple",
};

export function generateReactRoblox(document: UiDocument, rawSettings: ExportSettings): ExportResult {
  const settings = normalizeSettings(rawSettings);
  const interactionPlans = collectInteractionPlans(document.nodes);
  const transition = collectTransitionPlans(document.nodes, settings, interactionPlans);
  const animationPlans = collectAnimationPlans(document.nodes, settings, new Set(transition.animationPlans.keys()));
  transition.animationPlans.forEach((reveal, id) => animationPlans.set(id, mergeRevealPlan(animationPlans.get(id), reveal)));
  const pressPlans = collectPressStatePlans(document.nodes, settings, document.warnings);
  const customScrollbarPlans = collectCustomScrollbarPlans(document.nodes);
  const customRefs = collectCustomScrollbarRefs(customScrollbarPlans);
  const hasInteractions = hasInteractionPlans(interactionPlans);
  const hasCustomScrollbars = customScrollbarPlans.length > 0;
  const hasPressStates = pressPlans.hosts.size > 0;
  const hasTransitions = transition.plans.length > 0;
  const hasIdle = usesIdle(document.nodes, settings.animationProvider !== "none" && settings.animateTaggedNodes);
  const usesRipple = hasSprings(animationPlans) || hasSmoothPress(pressPlans);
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

  if (hasIdle) {
    lines.push("");
    lines.push(...renderIdleHelpers());
  }

  if (usesAutoScale) {
    lines.push("");
    lines.push(...renderAutoScaleHelpers());
  }

  lines.push("");
  lines.push(`local function ${componentName}(props)`);
  lines.push(indent(1, "props = props or {}"));
  if (hasTransitions) {
    lines.push(indent(1, "-- Pass `visible = false` to play the @leave exits; shown by default."));
    lines.push(indent(1, `local ${EXTERNAL_VISIBLE} = props.visible ~= false`));
    lines.push("");
  }
  if (usesAutoScale) {
    lines.push(indent(1, `local screenScale, screenScaleRef = useAutoScale(${round(document.width)}, ${round(document.height)})`));
    lines.push("");
  }
  if (hasIdle) {
    lines.push(indent(1, `local ${CLOCK} = useClock() -- drives @idle loops`));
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
    lines.push(indent(1, "return e(\"ScreenGui\", {"));
    lines.push(indent(2, `Name = ${luaString(document.name)},`));
    lines.push(indent(2, "ResetOnSpawn = false,"));
    lines.push(indent(2, "ZIndexBehavior = Enum.ZIndexBehavior.Sibling,"));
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
  if (settings.mobileOnly) {
    lines.push(indent(1, "mobileOnly = true,"));
  }
  if (settings.ignoreGuiInset === "true" || settings.ignoreGuiInset === "false") {
    lines.push(indent(1, `ignoreGuiInset = ${settings.ignoreGuiInset},`));
  }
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
    mobileOnly: settings.mobileOnly === true,
    ignoreGuiInset: settings.ignoreGuiInset === "true" ? "true" : settings.ignoreGuiInset === "false" ? "false" : "off",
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
    slideDistance: clampNumber(settings.slideDistance, 0, 2000, DEFAULT_SETTINGS.slideDistance),
    tiltAngle: clampNumber(settings.tiltAngle, -90, 90, DEFAULT_SETTINGS.tiltAngle),
    videRequirePath: settings.videRequirePath || DEFAULT_SETTINGS.videRequirePath,
    reactRequirePath: settings.reactRequirePath || DEFAULT_SETTINGS.reactRequirePath,
    reactRobloxRequirePath: settings.reactRobloxRequirePath || DEFAULT_SETTINGS.reactRobloxRequirePath,
    storyRequirePath: settings.storyRequirePath || DEFAULT_SETTINGS.storyRequirePath,
    rippleRequirePath: settings.rippleRequirePath || DEFAULT_SETTINGS.rippleRequirePath,
    videRippleRequirePath: settings.videRippleRequirePath || DEFAULT_SETTINGS.videRippleRequirePath,
  };
}

// Builds an animated show/hide for every `@leave` node. Each one follows the
// component's external presence (`props.visible`) and, when the design toggles
// it, its tab/show-hide interaction too. Returns the transition plans (for the
// spring locals + the driving effect) and the synthesized AnimationPlans that
// re-use the existing fade/UIScale rendering. Nodes here are excluded from
// collectAnimationPlans so they don't also get a mount-only enter.
function collectTransitionPlans(
  nodes: UiNode[],
  settings: NormalizedSettings,
  interactionPlans: InteractionPlans,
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
      const enter = node.animation?.enter;
      const hasEnter = Boolean(enter);
      const params = node.animation?.params;
      const enterStartScale = enter ? effectScaleParam(enter, params?.enter, getEnterInitialScale(enter, settings)) : 1;
      const leaveEndScale = effectScaleParam(leave, params?.leave, leaveScaleFor(leave, settings));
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
        deps: visibility.deps,
        enterDelay: node.enterDelay && node.enterDelay > 0 ? node.enterDelay : undefined,
      });

      animationPlans.set(node.id, {
        nodeId: node.id,
        bindingName: "",
        springName: "",
        fadeBindingName: presenceBinding,
        revealVisibleGetter: presenceBinding,
        revealScaleBinding: hasScale ? scaleBinding : undefined,
        hoverTintGoal: 0,
        pressTintGoal: 0,
        hasScale: false,
        hasTint: false,
        initialScale: 1,
        restScale: 1,
        hoverScale: 1,
        pressScale: 1,
        hasInteraction: false,
        // Slides/spins ride the presence spring; the direction depends on
        // whether the node is currently entering or leaving.
        progressBinding: presenceBinding,
        enterVector: slideVector(enter, "enter", slideDistanceFor(enter, params?.enter, settings.slideDistance, node)),
        leaveVector: slideVector(leave, "leave", slideDistanceFor(leave, params?.leave, settings.slideDistance, node)),
        enterSpin: spinAngle(enter, "enter", params?.enter) || undefined,
        leaveSpin: spinAngle(leave, "leave", params?.leave) || undefined,
        shownExpr: visibility.shownExpr,
      });
    }

    node.children.forEach(visit);
  };

  nodes.forEach(visit);
  return { plans, animationPlans };
}

// Lays a node's reveal transition over its own animation plan: the presence
// spring takes over fade, Visible and enter/leave movement, while the node's
// hover/press scale, tint and tilt springs keep working (a `@leave` button still
// grows on hover).
function mergeRevealPlan(own: AnimationPlan | undefined, reveal: AnimationPlan): AnimationPlan {
  if (!own) {
    return reveal;
  }
  return {
    ...own,
    fadeBindingName: reveal.fadeBindingName,
    fadeSpringName: undefined,
    revealVisibleGetter: reveal.revealVisibleGetter,
    revealScaleBinding: reveal.revealScaleBinding,
    progressBinding: reveal.progressBinding,
    enterVector: reveal.enterVector,
    leaveVector: reveal.leaveVector,
    enterSpin: reveal.enterSpin,
    leaveSpin: reveal.leaveSpin,
    shownExpr: reveal.shownExpr,
    enterEffect: undefined,
    enterDelay: undefined,
  };
}

// The Lua condition (React state form) that's true while a `@leave` node should
// show, whether it starts shown, and the values to key the effect on. Always
// gated by the component's external presence (`props.visible`), so game code can
// play every exit by hiding the whole screen; an in-design tab/show-hide
// interaction narrows it further.
function resolveVisibilityCondition(node: UiNode, plans: InteractionPlans): { shownExpr: string; startsShown: boolean; deps: string[] } {
  const internal = resolveInteractionVisibility(node, plans);
  if (!internal) {
    return { shownExpr: EXTERNAL_VISIBLE, startsShown: true, deps: [EXTERNAL_VISIBLE] };
  }
  return {
    shownExpr: `${EXTERNAL_VISIBLE} and ${internal.shownExpr}`,
    startsShown: internal.startsShown,
    deps: [EXTERNAL_VISIBLE, internal.depVar],
  };
}

// The in-design interaction (tab `@panel` or `@show`/`@hide`/`@toggle` target)
// that hides the node, if any, and the state var it reads.
function resolveInteractionVisibility(node: UiNode, plans: InteractionPlans): { shownExpr: string; startsShown: boolean; depVar: string } | undefined {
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
    const goals = (depth: number) => [
      indent(depth, `${plan.presenceSpring}:setGoal(shown and 1 or 0)`),
      ...(plan.hasScale ? [indent(depth, `${plan.scaleSpring}:setGoal(shown and 1 or ${round(plan.leaveEndScale, 3)})`)] : []),
    ];
    lines.push(indent(level, "React.useEffect(function()"));
    lines.push(indent(level + 1, `local shown = ${plan.shownExpr}`));
    if (plan.enterDelay) {
      // `@stagger`: the show waits its turn; the effect cleanup cancels it
      // when the condition flips back before it fires.
      lines.push(indent(level + 1, "if shown then"));
      lines.push(indent(level + 2, `local pending = task.delay(${round(plan.enterDelay, 3)}, function()`));
      lines.push(...goals(level + 3));
      lines.push(indent(level + 2, "end)"));
      lines.push(indent(level + 2, "return function()"));
      lines.push(indent(level + 3, 'if coroutine.status(pending) == "suspended" then'));
      lines.push(indent(level + 4, "task.cancel(pending)"));
      lines.push(indent(level + 3, "end"));
      lines.push(indent(level + 2, "end"));
      lines.push(indent(level + 1, "end"));
    }
    lines.push(...goals(level + 1));
    lines.push(indent(level, `end, { ${plan.deps.join(", ")} })`));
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
    // `@leave` nodes get their enter + exit from the transition system, so they
    // skip the mount-only enter here but keep hover/press/tint/tilt channels.
    const ownsEnter = !skip.has(node.id);

    const spec = settings.animateTaggedNodes ? node.animation : undefined;
    const tagged = Boolean(spec);
    const isButton = node.kind === "button" || node.kind === "image-button";
    // Auto-animate buttons ONLY when the user hasn't written any animation tag.
    // The moment a user adds a tag (scale or tint), they're in control — auto
    // grow/shrink stops being added on top.
    const useAutomatic = !tagged && Boolean(settings.animateButtons && isButton);

    const hoverEffect = tagged ? spec?.hover : undefined;
    const pressEffect = tagged ? spec?.press : undefined;
    const enterEffect = ownsEnter && tagged && spec?.enter !== "none" ? spec?.enter : undefined;
    const hoverTint = tagged ? spec?.hoverTint : undefined;
    const pressTint = tagged ? spec?.pressTint : undefined;
    const idle = tagged ? spec?.idle : undefined;

    // Scale channel: hover/press scale effects (or the automatic button
    // animation) and scale-type enters. Slides/spins move/rotate instead.
    const hasHoverPressScale = Boolean(hoverEffect || pressEffect) || useAutomatic;
    const enterScales = Boolean(enterEffect && !isMovement(enterEffect));
    const hasScale = hasHoverPressScale || enterScales;

    // Literal tag params (`grow[110%]`, `tilt[-50]`, `lighten[30%]`, …) override settings.
    const params = tagged ? spec?.params : undefined;
    const hoverTintGoal = tintGoal(hoverTint, paramFraction(params?.hoverTint, settings.hoverTintAmount));
    const pressTintGoal = tintGoal(pressTint, paramFraction(params?.pressTint, settings.pressTintAmount));
    const hasTint = hoverTintGoal !== 0 || pressTintGoal !== 0;

    const hoverTilt = tagged && spec?.hoverTilt ? paramDegrees(params?.hoverTilt, settings.tiltAngle) : 0;
    const pressTilt = tagged && spec?.pressTilt ? paramDegrees(params?.pressTilt, -settings.tiltAngle) : 0;
    const hasTilt = hoverTilt !== 0 || pressTilt !== 0;

    // Enter progress spring (0 → 1): drives fade and slide/spin movement.
    const hasEnterProgress = effectFades(enterEffect);
    const hasIdle = Boolean(idle && idle.length > 0);

    if (hasScale || hasTint || hasTilt || hasEnterProgress || hasIdle) {
      const baseName = sanitizeIdentifier(node.name || node.kind || "Node");
      const variableBase = `${lowerFirst(baseName)}Motion${index}`;
      index += 1;

      const hoverScale = !hasScale ? 1
        : hoverEffect ? paramScale(params?.hover, scaleForEffect(hoverEffect, "hover", settings))
        : useAutomatic ? settings.hoverScale
        : 1;
      const pressScale = !hasScale ? 1
        : pressEffect ? paramScale(params?.press, scaleForEffect(pressEffect, "press", settings))
        : useAutomatic ? settings.pressScale
        : 1;
      const initialScale = enterScales ? effectScaleParam(enterEffect, params?.enter, getEnterInitialScale(enterEffect, settings)) : 1;
      const fadeBindingName = hasEnterProgress ? `${variableBase}Fade` : undefined;

      plans.set(node.id, {
        nodeId: node.id,
        bindingName: hasScale ? `${variableBase}Scale` : "",
        springName: hasScale ? `${variableBase}ScaleSpring` : "",
        fadeBindingName,
        fadeSpringName: hasEnterProgress ? `${variableBase}FadeSpring` : undefined,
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
        // Only nodes that react to hover/press get Active + a GuiState handler.
        hasInteraction: (hasScale && (hoverScale !== 1 || pressScale !== 1)) || hasTint || hasTilt,
        enterEffect,
        tiltBindingName: hasTilt ? `${variableBase}Tilt` : undefined,
        tiltSpringName: hasTilt ? `${variableBase}TiltSpring` : undefined,
        hoverTilt,
        pressTilt,
        progressBinding: fadeBindingName,
        enterVector: slideVector(enterEffect, "enter", slideDistanceFor(enterEffect, params?.enter, settings.slideDistance, node)),
        enterSpin: spinAngle(enterEffect, "enter", params?.enter) || undefined,
        enterDelay: ownsEnter ? node.enterDelay : undefined,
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
    "        local corners = {}   -- UICorner -> original per-corner radii (UDim)",
    "        local function register(child)",
    "            if child:IsA(\"UIStroke\") and not strokes[child] then",
    "                strokes[child] = child.Thickness",
    "            elseif child:IsA(\"UICorner\") and not corners[child] then",
    "                -- Kept per corner: writing CornerRadius would overwrite all",
    "                -- four with the top-left value.",
    "                corners[child] = {",
    "                    topLeft = child.TopLeftRadius,",
    "                    topRight = child.TopRightRadius,",
    "                    bottomRight = child.BottomRightRadius,",
    "                    bottomLeft = child.BottomLeftRadius,",
    "                }",
    "            end",
    "        end",
    "        local function scaled(original, factor)",
    "            return UDim.new(original.Scale, original.Offset * factor)",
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
    "                    corner.TopLeftRadius = scaled(original.topLeft, factor)",
    "                    corner.TopRightRadius = scaled(original.topRight, factor)",
    "                    corner.BottomRightRadius = scaled(original.bottomRight, factor)",
    "                    corner.BottomLeftRadius = scaled(original.bottomLeft, factor)",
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

  // Mount animation start; `@stagger` children wait `delay` seconds first.
  const startGoal = (spring: string, goal: number, delay: number | undefined) => {
    lines.push(indent(level, "React.useEffect(function()"));
    if (delay && delay > 0) {
      lines.push(indent(level + 1, `local thread = task.delay(${round(delay, 3)}, function()`));
      lines.push(indent(level + 2, `${spring}:setGoal(${round(goal, 3)})`));
      lines.push(indent(level + 1, "end)"));
      lines.push(indent(level + 1, "return function()"));
      lines.push(indent(level + 2, "task.cancel(thread)"));
      lines.push(indent(level + 1, "end"));
    } else {
      lines.push(indent(level + 1, `${spring}:setGoal(${round(goal, 3)})`));
    }
    lines.push(indent(level, "end, {})"));
  };

  plans.forEach((plan) => {
    // Transition nodes declare their presence + reveal-scale springs in
    // renderTransitionLocals; only their own hover/press/tint/tilt springs
    // (no fade spring, no mount enter) are declared here.
    if (plan.hasScale) {
      lines.push(indent(level, `local ${plan.bindingName}, ${plan.springName} = useRippleSpring(${round(plan.initialScale, 3)})`));
      if (plan.initialScale !== plan.restScale) {
        startGoal(plan.springName, plan.restScale, plan.enterDelay);
      }
    }
    if (plan.fadeBindingName && plan.fadeSpringName) {
      lines.push(indent(level, `local ${plan.fadeBindingName}, ${plan.fadeSpringName} = useRippleSpring(0)`));
      startGoal(plan.fadeSpringName, 1, plan.enterDelay);
    }
    if (plan.hasTint && plan.tintBindingName && plan.tintSpringName) {
      lines.push(indent(level, `local ${plan.tintBindingName}, ${plan.tintSpringName} = useRippleSpring(0)`));
    }
    if (plan.tiltBindingName && plan.tiltSpringName) {
      lines.push(indent(level, `local ${plan.tiltBindingName}, ${plan.tiltSpringName} = useRippleSpring(0)`));
    }
  });

  return lines;
}

// Seconds since mount as a binding (drives @idle loops) + the idle waves.
function renderIdleHelpers(): string[] {
  return [
    "local RunService = game:GetService(\"RunService\")",
    "",
    "local function useClock()",
    "    local time, setTime = React.useBinding(0)",
    "    React.useEffect(function()",
    "        local start = os.clock()",
    "        local connection = RunService.Heartbeat:Connect(function()",
    "            setTime(os.clock() - start)",
    "        end)",
    "        return function()",
    "            connection:Disconnect()",
    "        end",
    "    end, {})",
    "    return time",
    "end",
    "",
    ...IDLE_WAVE_LUAU,
  ];
}

function isMovement(effect: AnimationEffect): boolean {
  return effect === "spin" || effect.startsWith("slide-");
}

// Ripple is needed when any plan owns a spring (idle-only plans don't).
function hasSprings(plans: Map<string, AnimationPlan>): boolean {
  for (const plan of plans.values()) {
    if (plan.hasScale || plan.hasTint || plan.tiltSpringName || plan.fadeBindingName || plan.revealVisibleGetter) {
      return true;
    }
  }
  return false;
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
  const resolved = resolveMotion(node, animationPlan, animationPlans.get(node.id), context, settings);

  lines.push(indent(level, `e("${className}", {`));
  lines.push(...renderProps(node, level + 1, context, settings, animationPlan, interactionPlans, customRefs, pressHostPlan, pressVariantPlan, resolved.motion));
  lines.push(...renderPressGroupTransparency(level + 1, pressHostPlan, pressVariantPlan, isGroupHost, isGroupVariant));
  lines.push(indent(level, "}, {"));
  renderReactChildren(node, level + 1, context, settings, animationPlans, interactionPlans, customScrollbarPlans, customRefs, resolved, pressPlans).forEach((line) => lines.push(line));
  lines.push(indent(level, "})"));
  return lines;
}

// Resolves everything that animates this node's properties — its own plan plus
// what animated ancestors cascade onto it — and what its children inherit.
// `plan` is the effective plan (press fade/hide merged in); `rawPlan` is the
// node's own animation only, which is what cascades to children.
function resolveMotion(
  node: UiNode,
  plan: AnimationPlan | undefined,
  rawPlan: AnimationPlan | undefined,
  context: RenderContext,
  settings: NormalizedSettings,
): { motion: NodeMotion; children: Inherited } {
  const inherited = context.inherited ?? EMPTY_INHERITED;
  const mine = effectiveInherited(node, inherited);
  const idle = settings.animationProvider !== "none" && settings.animateTaggedNodes ? node.animation?.idle : undefined;

  const ownFade = plan?.fadeBindingName ? signalTerm(plan.fadeBindingName) : undefined;
  const ownTint = plan?.tintBindingName ? signalTerm(plan.tintBindingName) : undefined;
  const ownScales: Term[] = [
    ...(plan?.hasScale && plan.bindingName ? [signalTerm(plan.bindingName)] : []),
    ...(plan?.revealScaleBinding ? [signalTerm(plan.revealScaleBinding)] : []),
    ...idleScaleTerms(CLOCK, idle, node.animation?.params),
  ];

  // Movement needs Position, which a layout-managed child doesn't emit.
  const canMove = !context.parentHasLayout;
  const offsets: Term[] = [];
  const rotations: Term[] = [];
  const progress = plan?.progressBinding;
  if (progress && plan) {
    const zero = { x: 0, y: 0 };
    const offsetFor = (vector: { x: number; y: number } | undefined, p: string) =>
      udim2OffsetExpr(vector ?? zero, `(1 - ${p})`, context.parentWidth, context.parentHeight, settings.sizingMode);
    if (canMove && (plan.enterVector || plan.leaveVector)) {
      offsets.push(
        plan.shownExpr
          ? mapTerm(progress, (p) => `((${plan.shownExpr}) and ${offsetFor(plan.enterVector, p)} or ${offsetFor(plan.leaveVector, p)})`)
          : mapTerm(progress, (p) => offsetFor(plan.enterVector, p)),
      );
    }
    if (plan.enterSpin || plan.leaveSpin) {
      const enterSpin = plan.enterSpin ?? 0;
      const leaveSpin = plan.leaveSpin ?? 0;
      rotations.push(
        plan.shownExpr
          ? mapTerm(progress, (p) => `((${plan.shownExpr}) and ${enterSpin} or ${leaveSpin}) * (1 - ${p})`)
          : mapTerm(progress, (p) => `${enterSpin} * (1 - ${p})`),
      );
    }
  }
  if (canMove) {
    offsets.push(...idleOffsetTerms(CLOCK, idle, node.animation?.params, node, context.parentWidth, context.parentHeight, settings.sizingMode));
  }
  if (plan?.tiltBindingName) {
    rotations.push(signalTerm(plan.tiltBindingName));
  }
  rotations.push(...idleRotationTerms(CLOCK, idle, node.animation?.params));

  const motion: NodeMotion = {
    fades: ownFade ? [ownFade, ...mine.fades] : mine.fades,
    tints: ownTint ? [ownTint, ...mine.tints] : mine.tints,
    // Instant press host: a React state var (not a binding) — inlined.
    hidden: plan?.pressHideVariable ? constTerm(plan.pressHideVariable) : undefined,
    mirror: plan?.pressHideFadeBinding ? signalTerm(plan.pressHideFadeBinding) : undefined,
    scaleOwn: ownScales,
    scaleCounter: mine.scales,
    offsets,
    rotations,
  };

  const children = childInherited(node, inherited, {
    fade: rawPlan?.fadeBindingName ? signalTerm(rawPlan.fadeBindingName) : undefined,
    tint: rawPlan?.tintBindingName ? signalTerm(rawPlan.tintBindingName) : undefined,
    scales: ownScales,
  });

  return { motion, children };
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
  const resolved = resolveMotion(node, animationPlan, animationPlan, context, settings);

  lines.push(indent(level, "e(\"Frame\", {"));
  lines.push(...renderWrapperFrameProps(node, level + 1, context, settings, interactionPlans, resolved.motion));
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
  lines.push(...renderVisualProps(node, level + 2, settings, resolved.motion));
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
    // The outer wrapper is the layout child, so no UIFlexItem on the scroller.
    { ...context, parentLayout: undefined },
    settings,
    animationPlans,
    interactionPlans,
    customScrollbarPlans,
    customRefs,
    resolved,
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
            inherited: resolved.children,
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
  resolved: { motion: NodeMotion; children: Inherited },
  pressPlans: PressPlans,
): string[] {
  const lines: string[] = [];
  const motion = resolved.motion;
  const instance = (key: string, className: string, props: string[]) => {
    lines.push(indent(level, `${key} = e("${className}", {`));
    props.forEach((prop) => lines.push(indent(level + 1, prop)));
    lines.push(indent(level, "}),"));
  };

  // No UIScale wrapper for auto-scale here — that would double-scale together
  // with UDim2.fromScale sizes. Instead screenScale (set by the useAutoScale
  // hook through the root frame's ref) binds individual pixel-based props.

  // Own scale animation × idle pulse, divided by the ancestors' scale for a
  // `@static` node so it keeps its size while the parent animates.
  const scale = scaleExpression("react", motion.scaleOwn, motion.scaleCounter);
  if (scale) {
    instance("GeneratedScale", "UIScale", [`Scale = ${scale},`]);
  }

  const scaled = autoScaleEnabledFor(context, settings);

  const corners = perCornerProps(node);
  if (corners) {
    instance("GeneratedCorner", "UICorner", corners);
  } else if (node.cornerRadius && node.cornerRadius > 0) {
    instance("GeneratedCorner", "UICorner", [`CornerRadius = ${cornerScaleUDim(node.cornerRadius)},`]);
  }

  // Plain design pixels — useAutoScale's walker rescales every UIStroke
  // descendant of the root on mount and on viewport changes.
  const stroke = strokeProps(node, renderTransparency(strokeBaseTransparency(node), { ...motion, hidden: undefined, mirror: undefined }));
  if (stroke) {
    instance("GeneratedStroke", "UIStroke", stroke);
  }

  (node.shadows ?? []).forEach((shadow, index) => {
    instance(`GeneratedShadow${index + 1}`, "UIShadow", shadowProps(node, shadow, index, scaled, (base) => renderTransparency(base, motion)));
  });

  if (settings.includeGradients && node.gradients.length > 0) {
    instance("GeneratedGradient", "UIGradient", gradientProps(node.gradients[0]));
  }

  // "Fill container" inside Auto Layout → Roblox Flex item.
  const flexItem = flexItemProps(node, context.parentLayout);
  if (flexItem) {
    instance("GeneratedFlexItem", "UIFlexItem", flexItem);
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

  if (settings.textScaling && !scaled && node.kind === "text" && node.text) {
    const minTextSize = Math.max(1, settings.minTextSize);
    const maxTextSize = Math.max(settings.minTextSize, round(robloxTextSize(node.text) * settings.maxTextScale));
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
          inherited: resolved.children,
          parentLayout: node.layout && settings.includeLayout ? node.layout : undefined,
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
  motion: NodeMotion = NO_MOTION,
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

  lines.push(...renderPositionRotation(node, level, context, settings, anchor, motion));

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

  lines.push(...renderVisualProps(node, level, settings, motion));
  lines.push(...renderClassProps(node, level, settings, motion));
  lines.push(...renderAnimationEventProps(node, level, animationPlan, pressHostPlan));
  lines.push(...renderInteractionEventProps(node, level, interactionPlans));
  return lines;
}

// Position (+ slide / idle offsets) and Rotation (+ tilt / spin / idle).
function renderPositionRotation(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  anchor: { x: number; y: number },
  motion: NodeMotion,
): string[] {
  const lines: string[] = [];
  if (!context.parentHasLayout) {
    lines.push(indent(level, `Position = ${offsetExpression("react", renderPosition(node, context, settings, anchor), motion.offsets)},`));
  }
  const rotation = rotationExpression("react", node.rotation !== 0 ? round(figmaRotationToRoblox(node.rotation)) : 0, motion.rotations);
  if (rotation !== undefined) {
    lines.push(indent(level, `Rotation = ${rotation},`));
  }
  return lines;
}

function renderWrapperFrameProps(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  interactionPlans: InteractionPlans,
  motion: NodeMotion = NO_MOTION,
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

  lines.push(...renderPositionRotation(node, level, context, settings, anchor, motion));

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
  motion: NodeMotion,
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
      lines.push(indent(level, `BackgroundColor3 = ${renderBackgroundColor(fill.color, motion)},`));
      lines.push(indent(level, `BackgroundTransparency = ${renderTransparency(backgroundTransparency, motion)},`));
    } else {
      lines.push(indent(level, "BackgroundTransparency = 1,"));
    }
    lines.push(indent(level, `ImageTransparency = ${renderTransparency(transparency(node.opacity), motion)},`));
    // Hover/press tints (own or cascading from a parent button) recolor the image.
    if (motion.tints.length > 0) {
      lines.push(indent(level, `ImageColor3 = ${renderBackgroundColor(WHITE_COLOR, motion)},`));
    }
    lines.push(indent(level, "ScaleType = Enum.ScaleType.Fit,"));
    if (node.assetKey) {
      lines.push(indent(level, `Image = ASSETS[${luaString(assetLookupKey(node.assetKey, settings))}],`));
    }
    return lines;
  }

  if (fill) {
    lines.push(indent(level, `BackgroundColor3 = ${renderBackgroundColor(fill.color, motion)},`));
    lines.push(indent(level, `BackgroundTransparency = ${renderTransparency(backgroundTransparency, motion)},`));
  } else if (hasGradient) {
    // No solid fill, only a UIGradient. The gradient's Color stops are
    // multiplied by BackgroundColor3 at render time, so keeping it white shows
    // the true colors — and a tint spring can darken/lighten the whole
    // gradient by lerping the multiplier away from white. Route the white
    // through renderBackgroundColor so the tint reactivity gets injected.
    lines.push(indent(level, `BackgroundColor3 = ${renderBackgroundColor(WHITE_COLOR, motion)},`));
    lines.push(indent(level, `BackgroundTransparency = ${renderTransparency(0, motion)},`));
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
  motion: NodeMotion,
): string[] {
  if (node.kind === "text") {
    const hasGradient = settings.includeGradients && node.gradients.length > 0;
    return renderTextProps(node.text, level, settings, motion, hasGradient);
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
  motion: NodeMotion,
  hasGradient: boolean,
): string[] {
  if (!text) {
    return [];
  }

  // Roblox TextSize = full line height, Figma font size = em; see fonts.ts.
  const textSize = robloxTextSize(text);
  const singleLine = isSingleLineHug(text);
  const lines = [
    indent(level, `Text = ${luaString(text.characters)},`),
    indent(level, "RichText = false,"),
    indent(level, singleLine ? "TextWrapped = false," : "TextWrapped = true,"),
    indent(level, textSizeProperty(settings, textSize)),
    indent(level, `FontFace = ${fontFaceExpression(text.fontFamily, text.fontStyle)},`),
    indent(level, `TextXAlignment = ${textHorizontalEnum(text.horizontalAlign)},`),
    // A hugged single line: Figma centers the glyphs in a box exactly one
    // (Figma) line tall, so center it in Roblox too.
    indent(level, `TextYAlignment = ${singleLine ? "Enum.TextYAlignment.Center" : textVerticalEnum(text.verticalAlign)},`),
  ];

  if (text.color) {
    // Tints (own or from a parent button) recolor the text itself — a text
    // layer's background is transparent.
    lines.push(indent(level, `TextColor3 = ${renderBackgroundColor(text.color, motion)},`));
    lines.push(indent(level, `TextTransparency = ${renderTransparency(transparency(text.color.a), motion)},`));
  } else if (hasGradient) {
    // Roblox UIGradient on a TextLabel multiplies the gradient stops by
    // TextColor3. Default TextColor3 is black (0,0,0), which would multiply
    // the whole gradient to black. Force white so the gradient renders its
    // true colors. (Figma text with only a gradient fill has no solid color,
    // so text.color is undefined here.)
    lines.push(indent(level, `TextColor3 = ${renderBackgroundColor(WHITE_COLOR, motion)},`));
    lines.push(indent(level, `TextTransparency = ${renderTransparency(0, motion)},`));
  }

  const lineHeight = robloxLineHeight(text);
  if (lineHeight !== undefined) {
    lines.push(indent(level, `LineHeight = ${lineHeight},`));
  }

  return lines;
}

// With auto-scale the exact design TextSize is scaled by screenScale, so text
// matches Figma at any resolution. TextScaled is avoided there: it fits text
// to the Figma box height, which is one Figma (em-based) line and therefore
// smaller than a Roblox line, so it would always shrink the text.
function textSizeProperty(settings: NormalizedSettings, textSize: number): string {
  if (settings.autoScaleToDesign) {
    return `TextSize = screenScale:map(function(s) return ${textSize} * s end),`;
  }
  return settings.textScaling ? "TextScaled = true," : `TextSize = ${round(textSize)},`;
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
  const tiltSpring = animates ? animationPlan!.tiltSpringName : undefined;

  lines.push(indent(level, "[React.Change.GuiState] = function(rbx)"));
  lines.push(indent(level + 1, "if rbx.GuiState == Enum.GuiState.Press then"));
  if (scaleSpring) {
    lines.push(indent(level + 2, `${scaleSpring}:setGoal(${round(animationPlan!.pressScale, 3)})`));
  }
  if (tintSpring) {
    lines.push(indent(level + 2, `${tintSpring}:setGoal(${round(animationPlan!.pressTintGoal, 3)})`));
  }
  if (tiltSpring) {
    lines.push(indent(level + 2, `${tiltSpring}:setGoal(${round(animationPlan!.pressTilt || animationPlan!.hoverTilt || 0, 2)})`));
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
  if (tiltSpring) {
    lines.push(indent(level + 2, `${tiltSpring}:setGoal(${round(animationPlan!.hoverTilt || 0, 2)})`));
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
  if (tiltSpring) {
    lines.push(indent(level + 2, `${tiltSpring}:setGoal(0)`));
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
  // Single-line text keeps its Figma box and centers instead: the Roblox line
  // is taller than a 100% Figma line, and growing the box would push the text
  // off its Figma position.
  if (isSingleLineHug(node.text)) return undefined;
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

// The element's box is exactly the Figma box: stroke alignment is handled by
// UIStroke.BorderStrokePosition (see modifiers.ts strokeProps), so inside /
// center strokes no longer need the element shrunk to compensate.
function effectiveBox(node: UiNode): { x: number; y: number; width: number; height: number } {
  return { x: node.x, y: node.y, width: node.width, height: node.height };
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
  const rotationOffset = rotatedTopLeftOffset(node.rotation, box.width, box.height);
  const x = box.x + rotationOffset.x + box.width * anchor.x;
  const y = box.y + rotationOffset.y + box.height * anchor.y;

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
  // Space only when the node name already has spaces (original naming style).
  return /\s/.test(node.name) ? `${node.name} Scroll` : `${node.name}Scroll`;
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
  layoutFlexProps(layout).forEach((prop) => lines.push(indent(level + 1, prop)));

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

// Fades with the node's own enter/presence/press fade and every animated
// ancestor's fade. Smooth press host: fades out as the variant fades in
// (mirror). Instant press host: snaps fully transparent while held.
function renderTransparency(baseTransparency: number, motion: NodeMotion): string {
  return fadeExpression("react", baseTransparency, motion.fades, { hiddenCondition: motion.hidden, mirror: motion.mirror });
}

// Lerped by the node's own hover/press tint and every ancestor's tint.
function renderBackgroundColor(color: Rgba, motion: NodeMotion): string {
  return tintExpression("react", color3(color), motion.tints);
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
