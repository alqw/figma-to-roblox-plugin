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
  getterName: string;
  springName: string;
  fadeGetterName?: string;
  fadeSpringName?: string;
  // Tint spring drives a signed value in [-1, 1] applied via tintColor:
  // positive = lighten toward white, negative = darken toward black.
  tintGetterName?: string;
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
  // we only drive its transparency. instant → step via the boolean source;
  // smooth → fade out via `1 - spring`.
  pressHideSource?: string;
  pressHideFadeGetter?: string;
  // Reveal/leave transition: this node's Visible is driven by a presence spring
  // (`> 0` while it animates in/out) instead of a plain boolean, so an exit
  // animation can finish before the node is actually hidden.
  revealVisibleGetter?: string;
};

type TabGroupPlan = {
  group: string;
  variableName: string;
  defaultValue: string;
  firstButton?: string;
  firstPanel?: string;
};

type VisibilityPlan = {
  target: string;
  variableName: string;
  defaultVisible: boolean;
};

type InteractionPlans = {
  tabs: Map<string, TabGroupPlan>;
  visibility: Map<string, VisibilityPlan>;
};

// A `@pressed` variant swap. The host button drives state via its GuiState;
// the variant layer(s) bind their visibility (instant) or transparency (smooth)
// to it. `instant` → `sourceName` is a `source(false)`. `smooth` → `getterName`
// + `springName` are a `useSpring(0)`.
type PressStatePlan = {
  hostNodeId: string;
  transition: "smooth" | "instant";
  sourceName?: string;
  getterName?: string;
  springName?: string;
  variantNodeIds: string[];
};

type PressPlans = {
  hosts: Map<string, PressStatePlan>;
  variants: Map<string, PressStatePlan>;
};

// An animated show/hide for a node that a tab/visibility interaction would
// otherwise toggle instantly. A presence spring (0 hidden … 1 shown) drives the
// fade + `Visible`; an optional scale spring drives a pop. An `effect` follows
// the node's visibility condition and retargets both springs.
type TransitionPlan = {
  nodeId: string;
  presenceGetter: string;
  presenceSpring: string;
  scaleGetter: string;
  scaleSpring: string;
  hasScale: boolean;
  presenceInit: number;
  scaleInit: number;
  leaveEndScale: number;
  shownExpr: string;
};

type CustomScrollbarTrack = {
  axis: "x" | "y";
  track: UiNode;
  thumb: UiNode | undefined;
};

// Stand-in fill for gradient-only nodes — passed through renderBackgroundColor
// so tint animations get a chance to wrap it in their reactive map.
const WHITE_COLOR: Rgba = { r: 1, g: 1, b: 1, a: 1 };

const DEFAULT_SETTINGS: NormalizedSettings = {
  target: "vide",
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

export function generateVide(document: UiDocument, rawSettings: ExportSettings): ExportResult {
  const settings = normalizeSettings(rawSettings);
  const interactionPlans = collectInteractionPlans(document.nodes);
  const transition = collectTransitionPlans(document.nodes, settings, interactionPlans, document.warnings);
  const animationPlans = collectAnimationPlans(document.nodes, settings, new Set(transition.animationPlans.keys()));
  transition.animationPlans.forEach((plan, id) => animationPlans.set(id, plan));
  const pressPlans = collectPressStatePlans(document.nodes, settings, document.warnings);
  const hasInteractions = hasInteractionPlans(interactionPlans);
  const hasCustomScrollbars = hasCustomScrollbarNodes(document.nodes);
  const usesAutoScale = settings.autoScaleToDesign && document.width > 0 && document.height > 0;
  const hasPressStates = pressPlans.hosts.size > 0;
  const hasTransitions = transition.plans.length > 0;
  const usesRipple = animationPlans.size > 0 || hasSmoothPress(pressPlans);
  const needsActions = hasInteractions || hasCustomScrollbars || usesAutoScale;
  const needsChanged = animationPlans.size > 0 || hasPressStates;
  const needsSource = hasInteractions || usesAutoScale || hasInstantPress(pressPlans);
  const rootFunctionName = sanitizeIdentifier(settings.rootName || document.name || "App");
  const lines: string[] = [];

  lines.push("--[[");
  lines.push("    by miscliq");
  lines.push("    Generated by Figma to Roblox (Vide target)");
  lines.push(
    settings.assetProvider === "asphalt"
      ? "    Assets: save exported PNGs, keep asphalt.toml at the project root, then run `asphalt sync`."
      : "    Replace ASSETS values with uploaded Roblox asset ids before using ImageLabels.",
  );
  lines.push(`    Sizing mode: ${settings.sizingMode === "scale" ? "responsive scale" : "pixel offsets"}`);
  lines.push("]]");
  lines.push("");
  lines.push(`local vide = ${requireExpression(settings.videRequirePath)}`);
  lines.push("local create = vide.create");
  if (needsActions) {
    lines.push("local action = vide.action");
    lines.push("local cleanup = vide.cleanup");
  }
  if (needsSource) {
    lines.push("local source = vide.source");
  }
  if (needsChanged) {
    lines.push("local changed = vide.changed");
  }
  if (hasTransitions) {
    lines.push("local effect = vide.effect");
  }
  if (usesRipple) {
    lines.push(`local ripple = ${requireExpression(settings.rippleRequirePath)}`);
    lines.push(`local videRipple = ${requireExpression(settings.videRippleRequirePath)}`);
    lines.push("local useSpring = videRipple.useSpring");
    lines.push("local springConfig = ripple.config.stiff");
  }
  lines.push("");
  lines.push(...renderAssets(document.assets, settings));
  lines.push("");
  if (hasInteractions) {
    lines.push(...renderInteractionHelpers());
    lines.push("");
  }
  if (hasCustomScrollbars) {
    lines.push(...renderCustomScrollbarHelpers());
    lines.push("");
  }
  if (usesRipple) {
    lines.push(...renderAnimationHelpers());
    lines.push("");
  }
  if (usesAutoScale) {
    lines.push(...renderAutoScaleHelpers());
    lines.push("");
  }
  lines.push(`local function ${rootFunctionName}(props)`);
  lines.push(indent(1, "props = props or {}"));
  if (usesAutoScale) {
    lines.push(indent(1, "local screenScale = source(1)"));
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
    lines.push(...renderStoryRoot(document, settings, animationPlans, interactionPlans, pressPlans, 2));
    lines.push(indent(1, "end"));
    lines.push("");
    lines.push(indent(1, `return create "ScreenGui" {`));
    lines.push(indent(2, `Name = ${luaString(document.name)},`));
    lines.push(indent(2, "ResetOnSpawn = false,"));
    lines.push(indent(2, "IgnoreGuiInset = true,"));
    lines.push("");
    document.nodes.forEach((node, index) => {
      lines.push(
        ...renderNode(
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
          pressPlans,
        ),
      );
      if (index !== document.nodes.length - 1) {
        lines.push("");
      }
    });
    lines.push(indent(1, "}"));
  } else if (document.nodes.length === 1) {
    lines.push(...renderReturnNode(document.nodes[0], 1, settings, document, animationPlans, interactionPlans, pressPlans));
  } else {
    lines.push(indent(1, `return create "Frame" {`));
    lines.push(indent(2, `Name = ${luaString(document.name)},`));
    lines.push(indent(2, "BackgroundTransparency = 1,"));
    lines.push(indent(2, settings.sizingMode === "scale" ? "Size = UDim2.fromScale(1, 1)," : `Size = ${udim2Offset(document.width, document.height)},`));
    lines.push("");
    document.nodes.forEach((node, index) => {
      lines.push(
        ...renderNode(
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
          pressPlans,
        ),
      );
      if (index !== document.nodes.length - 1) {
        lines.push("");
      }
    });
    lines.push(indent(1, "}"));
  }

  lines.push("end");
  lines.push("");
  lines.push(`return ${rootFunctionName}`);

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
  level: number,
): string[] {
  const lines: string[] = [];

  lines.push(indent(level, `return create "Frame" {`));
  lines.push(indent(level + 1, `Name = ${luaString(`${document.name} StoryRoot`)},`));
  lines.push(indent(level + 1, "BackgroundTransparency = 1,"));
  lines.push(indent(level + 1, "Size = UDim2.fromScale(1, 1),"));
  lines.push(indent(level + 1, "ClipsDescendants = true,"));
  lines.push("");

  document.nodes.forEach((node, index) => {
    lines.push(
      ...renderNode(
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
        pressPlans,
      ),
    );
    if (index !== document.nodes.length - 1) {
      lines.push("");
    }
  });

  lines.push(indent(level, "}"));
  return lines;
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

      // Scale values: user tag wins; automatic uses the default settings
      // (settings.hoverScale/pressScale); otherwise stays at 1 (no animation).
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
        getterName: hasScale ? `${variableBase}Scale` : "",
        springName: hasScale ? `${variableBase}ScaleSpring` : "",
        fadeGetterName: hasScale && enterEffect === "fade" ? `${variableBase}Fade` : undefined,
        fadeSpringName: hasScale && enterEffect === "fade" ? `${variableBase}FadeSpring` : undefined,
        tintGetterName: hasTint ? `${variableBase}Tint` : undefined,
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
          plan = {
            group: interaction.group,
            variableName: `${lowerFirst(sanitizeIdentifier(interaction.group))}Tab`,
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
        plans.visibility.set(interaction.target, {
          target: interaction.target,
          variableName: `${lowerFirst(sanitizeIdentifier(interaction.target))}Visible`,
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
      const base = `${lowerFirst(sanitizeIdentifier(host.name || "button"))}Pressed${index}`;
      index += 1;
      plan = {
        hostNodeId: host.id,
        transition,
        sourceName: transition === "instant" ? base : undefined,
        getterName: transition === "smooth" ? `${base}Fade` : undefined,
        springName: transition === "smooth" ? `${base}FadeSpring` : undefined,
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

function hasInstantPress(plans: PressPlans): boolean {
  for (const plan of plans.hosts.values()) {
    if (plan.transition === "instant") {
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
    getterName: "",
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
// renderers a plan carrying the press spring's getter as `fadeGetterName`.
function withPressFade(plan: AnimationPlan | undefined, variant: PressStatePlan | undefined): AnimationPlan | undefined {
  if (!variant || variant.transition !== "smooth" || !variant.getterName) {
    return plan;
  }
  return { ...(plan ?? emptyPressPlan(variant.hostNodeId)), fadeGetterName: variant.getterName };
}

// The host hides its own visual while held (transparency, not Visible — so it
// keeps the press). instant → step off the boolean source; smooth → fade out
// against `1 - spring`, the mirror of the variant's fade-in.
function withPressHide(plan: AnimationPlan | undefined, host: PressStatePlan | undefined): AnimationPlan | undefined {
  if (!host) {
    return plan;
  }
  const base = plan ?? emptyPressPlan(host.hostNodeId);
  if (host.transition === "smooth" && host.getterName) {
    return { ...base, pressHideFadeGetter: host.getterName };
  }
  if (host.sourceName) {
    return { ...base, pressHideSource: host.sourceName };
  }
  return base;
}

function pressSetLines(plan: PressStatePlan, level: number, pressed: boolean): string[] {
  if (plan.transition === "smooth" && plan.springName) {
    return [indent(level, `${plan.springName}:setGoal(${pressed ? "1" : "0"})`)];
  }

  if (plan.sourceName) {
    return [indent(level, `${plan.sourceName}(${pressed ? "true" : "false"})`)];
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
    if (pressHostPlan.transition === "smooth" && pressHostPlan.getterName) {
      return [indent(level, `GroupTransparency = function() return ${pressHostPlan.getterName}() end,`)];
    }
    if (pressHostPlan.sourceName) {
      return [indent(level, `GroupTransparency = function() return ${pressHostPlan.sourceName}() and 1 or 0 end,`)];
    }
  }
  if (isGroupVariant && pressVariantPlan && pressVariantPlan.getterName) {
    return [indent(level, `GroupTransparency = function() return 1 - ${pressVariantPlan.getterName}() end,`)];
  }
  return [];
}

function renderPressStateLocals(hosts: Map<string, PressStatePlan>, level: number): string[] {
  const lines: string[] = [];

  hosts.forEach((plan) => {
    if (plan.transition === "smooth" && plan.getterName && plan.springName) {
      lines.push(indent(level, `local ${plan.getterName}, ${plan.springName} = useSpring(0, springConfig)`));
    } else if (plan.sourceName) {
      lines.push(indent(level, `local ${plan.sourceName} = source(false)`));
    }
  });

  return lines;
}

function hasCustomScrollbarNodes(nodes: UiNode[]): boolean {
  return nodes.some((node) => {
    if (node.kind === "scrolling-frame" && getCustomScrollbarTracks(node).length > 0) {
      return true;
    }

    return hasCustomScrollbarNodes(node.children);
  });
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

// Tint goal returned as a signed value in [-1, 1] used by tintColor().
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

// Pixel values shrink on smaller viewports via the `screenScale` source set
// up by attachAutoScale. The Vide reactive form is `function() return … end`.
// Used for plain numbers (UIStroke.Thickness, UITextSizeConstraint min/max)
// which have no UDim Scale option.
function pixelNumber(value: number, scaled: boolean): string {
  if (!scaled) return String(round(value));
  return `function() return ${round(value)} * screenScale() end`;
}

// For UDim properties (UIListLayout.Padding, UIPadding.Padding*) use the UDim's
// Scale component — Roblox evaluates Scale × parent.AbsoluteSize.<axis> at
// runtime, so the pixel value automatically tracks the parent's actual size.
// No Vide reactivity, no screenScale subscription — pure Roblox.
function axisScaleUDim(value: number, axisSize: number, scaled: boolean): string {
  if (value === 0) return "UDim.new(0, 0)";
  if (!scaled || axisSize <= 0) return `UDim.new(0, ${round(value)})`;
  return `UDim.new(${round(value / axisSize, 5)}, 0)`;
}

// UICorner.CornerRadius is emitted as a plain design-pixel UDim
// (`UDim.new(0, 20)`). The runtime `attachPixelAutoScale` walker on the root
// rescales every UICorner descendant by `target.AbsoluteSize.X / designWidth`,
// so corners stay proportional across all viewports without per-element Scale
// math (which depends on the GuiObject's own smaller axis and gave visually
// inconsistent results).
function cornerScaleUDim(value: number): string {
  if (value === 0) return "UDim.new(0, 0)";
  return `UDim.new(0, ${round(value)})`;
}

function autoScaleEnabledFor(context: RenderContext, settings: NormalizedSettings): boolean {
  // Story mode used to be excluded because of an earlier UIScale-wrapper
  // approach that double-scaled with `UDim2.fromScale`. That wrapper is gone;
  // the current Scale-UDim / stroke-walker / screenScale-source mechanisms all
  // key off the root's own AbsoluteSize, so storybook previews stay accurate.
  void context;
  return Boolean(settings.autoScaleToDesign);
}

function renderAutoScaleHelpers(): string[] {
  return [
    "-- Subscribes to a GuiObject's AbsoluteSize and emits the uniform scale needed",
    "-- to fit the design (width × height) into it.",
    "local function attachAutoScale(designWidth, designHeight, scale)",
    "    return action(function(instance)",
    "        if not instance:IsA(\"GuiObject\") then return end",
    "        local function update()",
    "            local size = instance.AbsoluteSize",
    "            if size.X <= 0 or size.Y <= 0 then return end",
    "            scale(math.min(size.X / designWidth, size.Y / designHeight))",
    "        end",
    "        update()",
    "        local conn = instance:GetPropertyChangedSignal(\"AbsoluteSize\"):Connect(update)",
    "        cleanup(function() conn:Disconnect() end)",
    "    end)",
    "end",
    "",
    "-- Walks the root's descendants on mount, remembers each UIStroke and",
    "-- UICorner's design pixel value, and rescales them whenever the root's",
    "-- AbsoluteSize changes. Children added later via DescendantAdded are",
    "-- picked up automatically. Uses target.AbsoluteSize so it works both",
    "-- under a ScreenGui (size ≈ viewport) and inside a storybook preview",
    "-- pane (size = preview frame).",
    "local function attachPixelAutoScale(designWidth)",
    "    return action(function(target)",
    "        if not target:IsA(\"GuiObject\") then return end",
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
    "                    -- Preserve any Scale component, scale the Offset.",
    "                    corner.CornerRadius = UDim.new(original.Scale, original.Offset * factor)",
    "                else",
    "                    corners[corner] = nil",
    "                end",
    "            end",
    "        end",
    "",
    "        for _, descendant in pairs(target:GetDescendants()) do",
    "            register(descendant)",
    "        end",
    "        local addedConn = target.DescendantAdded:Connect(function(d)",
    "            register(d)",
    "            applyScale()",
    "        end)",
    "        local sizeConn = target:GetPropertyChangedSignal(\"AbsoluteSize\"):Connect(applyScale)",
    "        applyScale()",
    "",
    "        cleanup(function()",
    "            addedConn:Disconnect()",
    "            sizeConn:Disconnect()",
    "        end)",
    "    end)",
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
    "local function startAnimation(goal)",
    "    return function(spring)",
    "        task.defer(function()",
    "            spring:setGoal(goal)",
    "        end)",
    "    end",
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
      lines.push(indent(level, `local ${plan.getterName}, ${plan.springName} = useSpring(${round(plan.initialScale, 3)}, springConfig)`));
      if (plan.initialScale !== plan.restScale) {
        lines.push(indent(level, `startAnimation(${round(plan.restScale, 3)})(${plan.springName})`));
      }
      if (plan.fadeGetterName && plan.fadeSpringName) {
        lines.push(indent(level, `local ${plan.fadeGetterName}, ${plan.fadeSpringName} = useSpring(0, springConfig)`));
        lines.push(indent(level, `startAnimation(1)(${plan.fadeSpringName})`));
      }
    }
    if (plan.hasTint && plan.tintGetterName && plan.tintSpringName) {
      lines.push(indent(level, `local ${plan.tintGetterName}, ${plan.tintSpringName} = useSpring(0, springConfig)`));
    }
  });

  return lines;
}

// Builds an animated show/hide for every `@leave` node that an interaction
// actually toggles. Returns both the transition plans (for emitting the spring
// locals + driving effect) and the synthesized AnimationPlans that re-use the
// existing fade/UIScale rendering. Nodes here are excluded from
// `collectAnimationPlans` so they don't also get a mount-only enter.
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

        const presenceGetter = `${base}Presence`;
        const presenceSpring = `${base}PresenceSpring`;
        const scaleGetter = `${base}Scale`;
        const scaleSpring = `${base}ScaleSpring`;

        plans.push({
          nodeId: node.id,
          presenceGetter,
          presenceSpring,
          scaleGetter,
          scaleSpring,
          hasScale,
          presenceInit: visibility.startsShown && !hasEnter ? 1 : 0,
          scaleInit: hasEnter ? enterStartScale : 1,
          leaveEndScale,
          shownExpr: visibility.shownExpr,
        });

        animationPlans.set(node.id, {
          nodeId: node.id,
          getterName: hasScale ? scaleGetter : "",
          springName: hasScale ? scaleSpring : "",
          fadeGetterName: presenceGetter,
          revealVisibleGetter: presenceGetter,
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

// The Lua condition (Vide source form) that's true while the node should show,
// plus whether it starts shown — mirrors renderVisibilityExpression's pairing.
function resolveVisibilityCondition(node: UiNode, plans: InteractionPlans): { shownExpr: string; startsShown: boolean } | undefined {
  for (const interaction of node.interactions) {
    if (interaction.type === "tab" && interaction.role === "panel") {
      const plan = plans.tabs.get(interaction.group);
      if (plan) {
        return { shownExpr: `${plan.variableName}() == ${luaString(interaction.value)}`, startsShown: plan.defaultValue === interaction.value };
      }
    }
    if (interaction.type === "visibility" && interaction.role === "target") {
      const plan = plans.visibility.get(interaction.target);
      if (plan) {
        return { shownExpr: `${plan.variableName}()`, startsShown: plan.defaultVisible };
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
    lines.push(indent(level, `local ${plan.presenceGetter}, ${plan.presenceSpring} = useSpring(${round(plan.presenceInit, 3)}, springConfig)`));
    if (plan.hasScale) {
      lines.push(indent(level, `local ${plan.scaleGetter}, ${plan.scaleSpring} = useSpring(${round(plan.scaleInit, 3)}, springConfig)`));
    }
    lines.push(indent(level, "effect(function()"));
    lines.push(indent(level + 1, `local shown = ${plan.shownExpr}`));
    lines.push(indent(level + 1, `${plan.presenceSpring}:setGoal(shown and 1 or 0)`));
    if (plan.hasScale) {
      lines.push(indent(level + 1, `${plan.scaleSpring}:setGoal(shown and 1 or ${round(plan.leaveEndScale, 3)})`));
    }
    lines.push(indent(level, "end)"));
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

function renderInteractionHelpers(): string[] {
  return [
    "local function onActivated(callback)",
    "    return action(function(instance)",
    "        if not instance:IsA(\"GuiButton\") then",
    "            return",
    "        end",
    "",
    "        local connection = instance.Activated:Connect(callback)",
    "        cleanup(function()",
    "            connection:Disconnect()",
    "        end)",
    "    end)",
    "end",
  ];
}

function renderInteractionLocals(plans: InteractionPlans, level: number): string[] {
  const lines: string[] = [];

  plans.tabs.forEach((plan) => {
    lines.push(indent(level, `local ${plan.variableName} = source(${luaString(plan.defaultValue)})`));
  });

  plans.visibility.forEach((plan) => {
    lines.push(indent(level, `local ${plan.variableName} = source(${plan.defaultVisible ? "true" : "false"})`));
  });

  return lines;
}

function renderCustomScrollbarHelpers(): string[] {
  return [
    "local function customScrollbar(scrollerName, trackName, thumbName, axis)",
    "    return action(function(wrapper)",
    "        local connections = {}",
    "",
    "        cleanup(function()",
    "            for _, connection in ipairs(connections) do",
    "                connection:Disconnect()",
    "            end",
    "        end)",
    "",
    "        task.defer(function()",
    "            local scroller = wrapper:FindFirstChild(scrollerName, true)",
    "            local track = wrapper:FindFirstChild(trackName, true)",
    "            if not scroller or not track or not scroller:IsA(\"ScrollingFrame\") or not track:IsA(\"GuiObject\") then",
    "                return",
    "            end",
    "",
    "            local thumb = track",
    "            if thumbName ~= \"\" then",
    "                local foundThumb = track:FindFirstChild(thumbName, true)",
    "                if foundThumb and foundThumb:IsA(\"GuiObject\") then",
    "                    thumb = foundThumb",
    "                end",
    "            end",
    "",
    "            local function update()",
    "                local window = scroller.AbsoluteWindowSize",
    "                local canvas = scroller.AbsoluteCanvasSize",
    "                local position = scroller.CanvasPosition",
    "",
    "                if axis == \"x\" then",
    "                    local viewport = math.max(window.X, 1)",
    "                    local total = math.max(canvas.X, viewport)",
    "                    local trackLength = math.max(track.AbsoluteSize.X, 1)",
    "                    local ratio = math.clamp(viewport / total, 0, 1)",
    "                    local thumbLength = math.max(8, trackLength * ratio)",
    "                    local maxCanvas = math.max(total - viewport, 1)",
    "                    local progress = math.clamp(position.X / maxCanvas, 0, 1)",
    "                    local maxTravel = math.max(trackLength - thumbLength, 0)",
    "                    thumb.Size = UDim2.new(0, thumbLength, thumb.Size.Y.Scale, thumb.Size.Y.Offset)",
    "                    thumb.Position = UDim2.new(0, maxTravel * progress, thumb.Position.Y.Scale, thumb.Position.Y.Offset)",
    "                    track.Visible = total > viewport + 1",
    "                else",
    "                    local viewport = math.max(window.Y, 1)",
    "                    local total = math.max(canvas.Y, viewport)",
    "                    local trackLength = math.max(track.AbsoluteSize.Y, 1)",
    "                    local ratio = math.clamp(viewport / total, 0, 1)",
    "                    local thumbLength = math.max(8, trackLength * ratio)",
    "                    local maxCanvas = math.max(total - viewport, 1)",
    "                    local progress = math.clamp(position.Y / maxCanvas, 0, 1)",
    "                    local maxTravel = math.max(trackLength - thumbLength, 0)",
    "                    thumb.Size = UDim2.new(thumb.Size.X.Scale, thumb.Size.X.Offset, 0, thumbLength)",
    "                    thumb.Position = UDim2.new(thumb.Position.X.Scale, thumb.Position.X.Offset, 0, maxTravel * progress)",
    "                    track.Visible = total > viewport + 1",
    "                end",
    "            end",
    "",
    "            table.insert(connections, scroller:GetPropertyChangedSignal(\"CanvasPosition\"):Connect(update))",
    "            table.insert(connections, scroller:GetPropertyChangedSignal(\"AbsoluteCanvasSize\"):Connect(update))",
    "            table.insert(connections, scroller:GetPropertyChangedSignal(\"AbsoluteWindowSize\"):Connect(update))",
    "            table.insert(connections, track:GetPropertyChangedSignal(\"AbsoluteSize\"):Connect(update))",
    "            update()",
    "        end)",
    "    end)",
    "end",
  ];
}

function renderReturnNode(
  node: UiNode,
  level: number,
  settings: NormalizedSettings,
  document: UiDocument,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  pressPlans: PressPlans,
): string[] {
  const lines = [indent(level, "return ")];
  const rendered = renderNode(
    node,
    level,
    {
      parentHasLayout: false,
      parentWidth: document.width,
      parentHeight: document.height,
      isRoot: settings.rootSizing === "fill",
    },
    settings,
    animationPlans,
    interactionPlans,
    pressPlans,
  );
  rendered[0] = rendered[0].trimStart();
  rendered[rendered.length - 1] = rendered[rendered.length - 1].replace(/,$/, "");
  lines[0] += rendered[0];
  lines.push(...rendered.slice(1));
  return lines;
}

function renderNode(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  pressPlans: PressPlans,
): string[] {
  const customScrollbars = getCustomScrollbarTracks(node);
  if (node.kind === "scrolling-frame" && customScrollbars.length > 0) {
    return renderCustomScrollingFrame(node, customScrollbars, level, context, settings, animationPlans, interactionPlans, pressPlans);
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

  lines.push(indent(level, `create "${className}" {`));
  lines.push(indent(level + 1, `Name = ${luaString(node.name)},`));
  lines.push(...renderGeometry(node, level + 1, context, settings, interactionPlans, pressVariantPlan, animationPlan?.revealVisibleGetter));
  lines.push(...renderCommonVisuals(node, level + 1, settings, animationPlan));
  lines.push(...renderPressGroupTransparency(level + 1, pressHostPlan, pressVariantPlan, isGroupHost, isGroupVariant));
  lines.push(...renderClassProperties(node, level + 1, settings, animationPlan));
  lines.push(...renderAnimationEvents(node, level + 1, animationPlan, pressHostPlan));
  lines.push(...renderInteractionEvents(node, level + 1, interactionPlans));
  lines.push(...renderModifiers(node, level + 1, context, settings, animationPlan));

  node.children.forEach((child) => {
    lines.push("");
    lines.push(
      ...renderNode(
        child,
        level + 1,
        {
          parentHasLayout: Boolean(node.layout && settings.includeLayout),
          parentWidth: Math.max(1, node.width),
          parentHeight: Math.max(1, node.height),
          isRoot: false,
        },
        settings,
        animationPlans,
        interactionPlans,
        pressPlans,
      ),
    );
  });

  lines.push(indent(level, "},"));
  return lines;
}

function renderCustomScrollingFrame(
  node: UiNode,
  scrollbars: CustomScrollbarTrack[],
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlans: Map<string, AnimationPlan>,
  interactionPlans: InteractionPlans,
  pressPlans: PressPlans,
): string[] {
  const lines: string[] = [];
  const scrollerName = generatedScrollerName(node);
  const contentChildren = node.children.filter((child) => !isCustomScrollbarTrack(child));

  lines.push(indent(level, `create "Frame" {`));
  lines.push(indent(level + 1, `Name = ${luaString(node.name)},`));
  lines.push(...renderGeometry(node, level + 1, context, settings, interactionPlans, pressPlans.variants.get(node.id), animationPlans.get(node.id)?.revealVisibleGetter));
  lines.push(indent(level + 1, "BackgroundTransparency = 1,"));
  scrollbars.forEach((scrollbar) => {
    lines.push(indent(level + 1, `customScrollbar(${luaString(scrollerName)}, ${luaString(scrollbar.track.name)}, ${luaString(scrollbar.thumb?.name || "")}, ${luaString(scrollbar.axis)}),`));
  });
  lines.push("");
  lines.push(indent(level + 1, `create "ScrollingFrame" {`));
  lines.push(indent(level + 2, `Name = ${luaString(scrollerName)},`));
  lines.push(indent(level + 2, "Size = UDim2.fromScale(1, 1),"));
  lines.push(indent(level + 2, "Position = UDim2.fromScale(0, 0),"));
  lines.push(indent(level + 2, "LayoutOrder = 1,"));
  lines.push(indent(level + 2, `ZIndex = ${Math.max(1, node.zIndex)},`));
  lines.push(indent(level + 2, "ClipsDescendants = true,"));
  lines.push(...renderCommonVisuals(node, level + 2, settings, animationPlans.get(node.id)));
  lines.push(...renderScrollingFrameProperties(node, level + 2, true));
  lines.push(...renderAnimationEvents(node, level + 2, animationPlans.get(node.id), pressPlans.hosts.get(node.id)));
  lines.push(...renderInteractionEvents(node, level + 2, interactionPlans));
  lines.push(...renderModifiers(node, level + 2, context, settings, animationPlans.get(node.id)));

  contentChildren.forEach((child) => {
    lines.push("");
    lines.push(
      ...renderNode(
        child,
        level + 2,
        {
          parentHasLayout: Boolean(node.layout && settings.includeLayout),
          parentWidth: Math.max(1, node.width),
          parentHeight: Math.max(1, node.height),
          isRoot: false,
        },
        settings,
        animationPlans,
        interactionPlans,
        pressPlans,
      ),
    );
  });

  lines.push(indent(level + 1, "},"));

  scrollbars.forEach((scrollbar) => {
    lines.push("");
    lines.push(
      ...renderNode(
        scrollbar.track,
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
        pressPlans,
      ),
    );
  });

  lines.push(indent(level, "},"));
  return lines;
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

function renderGeometry(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  interactionPlans: InteractionPlans,
  pressVariantPlan: PressStatePlan | undefined,
  revealVisibleGetter: string | undefined,
): string[] {
  const lines: string[] = [];
  const anchor = getAnchor(node, settings, context);
  const visibilityExpression = renderVisibilityExpression(node, interactionPlans);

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

  // A `@leave` node drives Visible off its presence spring so the exit
  // animation can finish before it disappears (and it auto-shows when the
  // spring rises again). Highest priority — it replaces the raw tab/show-hide
  // binding, which instead feeds the spring goal via an effect.
  if (revealVisibleGetter) {
    lines.push(indent(level, `Visible = function() return ${revealVisibleGetter}() > 0.001 end,`));
  } else if (pressVariantPlan && pressVariantPlan.transition === "instant" && pressVariantPlan.sourceName) {
    lines.push(indent(level, `Visible = function() return ${pressVariantPlan.sourceName}() end,`));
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

  return lines;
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
    // Center the root frame so any UIAspectRatioConstraint letterboxing is
    // symmetric. Anchor is forced to (0.5, 0.5) in getAnchor for the same root,
    // so the frame still covers the same area as anchor=(0,0)+pos=(0,0).
    if (settings.rootSizing === "fill") {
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

function renderCommonVisuals(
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

function renderClassProperties(
  node: UiNode,
  level: number,
  settings: NormalizedSettings,
  animationPlan: AnimationPlan | undefined,
): string[] {
  if (node.kind === "text") {
    const hasGradient = settings.includeGradients && node.gradients.length > 0;
    return renderTextProperties(node.text, level, settings, animationPlan, hasGradient);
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
    return renderScrollingFrameProperties(node, level, false);
  }

  return [];
}

function renderScrollingFrameProperties(node: UiNode, level: number, hideScrollbar: boolean): string[] {
  const axis = getScrollAxis(node);
  const thickness = hideScrollbar || node.scroll?.scrollbar === "hidden" || node.scroll?.scrollbar === "custom" ? 0 : node.scroll?.thickness ?? (node.scroll?.scrollbar === "thin" ? 4 : 6);

  return [
    indent(level, `ScrollBarThickness = ${thickness},`),
    indent(level, "CanvasSize = UDim2.fromScale(0, 0),"),
    indent(level, `ScrollingDirection = ${scrollingDirectionEnum(axis)},`),
    indent(level, `AutomaticCanvasSize = ${automaticSizeEnum(axis)},`),
  ];
}

// One GuiState listener drives both the node's own hover/press animation and,
// when this node is a `@pressed` host, the variant swap — React can only carry
// a single GuiState handler, so Vide mirrors that shape for parity.
function renderAnimationEvents(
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

  lines.push(indent(level, `changed("GuiState", function(state)`));
  lines.push(indent(level + 1, `if state == Enum.GuiState.Press then`));
  if (scaleSpring) {
    lines.push(indent(level + 2, `${scaleSpring}:setGoal(${round(animationPlan!.pressScale, 3)})`));
  }
  if (tintSpring) {
    lines.push(indent(level + 2, `${tintSpring}:setGoal(${round(animationPlan!.pressTintGoal, 3)})`));
  }
  if (pressHostPlan) {
    lines.push(...pressSetLines(pressHostPlan, level + 2, true));
  }
  lines.push(indent(level + 1, `elseif state == Enum.GuiState.Hover then`));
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
  lines.push(indent(level, "end),"));

  return lines;
}

function renderInteractionEvents(node: UiNode, level: number, plans: InteractionPlans): string[] {
  const actions = renderInteractionActions(node, plans);
  if (actions.length === 0) {
    return [];
  }

  const lines: string[] = [];

  actions.forEach((actionLine) => {
    lines.push(indent(level, "onActivated(function()"));
    lines.push(indent(level + 1, actionLine));
    lines.push(indent(level, "end),"));
  });

  return lines;
}

function renderInteractionActions(node: UiNode, plans: InteractionPlans): string[] {
  const lines: string[] = [];

  node.interactions.forEach((interaction) => {
    if (interaction.type === "tab" && interaction.role === "button") {
      const plan = plans.tabs.get(interaction.group);
      if (plan) {
        lines.push(`${plan.variableName}(${luaString(interaction.value)})`);
      }
    }

    if (interaction.type === "visibility" && interaction.role === "trigger") {
      const plan = plans.visibility.get(interaction.target);
      if (!plan) {
        return;
      }

      if (interaction.action === "show") {
        lines.push(`${plan.variableName}(true)`);
      } else if (interaction.action === "hide") {
        lines.push(`${plan.variableName}(false)`);
      } else {
        lines.push(`${plan.variableName}(not ${plan.variableName}())`);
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
        return `function() return ${plan.variableName}() == ${luaString(interaction.value)} end`;
      }
    }

    if (interaction.type === "visibility" && interaction.role === "target") {
      const plan = plans.visibility.get(interaction.target);
      if (plan) {
        return `function() return ${plan.variableName}() end`;
      }
    }
  }

  return undefined;
}

function renderTextProperties(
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

function renderModifiers(
  node: UiNode,
  level: number,
  context: RenderContext,
  settings: NormalizedSettings,
  animationPlan: AnimationPlan | undefined,
): string[] {
  const lines: string[] = [];

  if (context.isRoot && settings.autoScaleToDesign && context.parentWidth > 0 && context.parentHeight > 0) {
    // Both actions key off the root's own AbsoluteSize, so they work
    // identically under a ScreenGui (root.AbsSize ≈ viewport) and inside a
    // storybook preview pane (root.AbsSize = target frame size). No `isStoryMode`
    // gate needed — the storybook plugin updates AbsoluteSize when its preview
    // resizes, and the scalers re-fire.
    lines.push("");
    lines.push(indent(level, `attachAutoScale(${round(context.parentWidth)}, ${round(context.parentHeight)}, screenScale),`));
    lines.push(indent(level, `attachPixelAutoScale(${round(context.parentWidth)}),`));
  }

  if (animationPlan?.hasScale) {
    lines.push("");
    lines.push(indent(level, `create "UIScale" {`));
    lines.push(indent(level + 1, `Scale = function()`));
    lines.push(indent(level + 2, `return ${animationPlan.getterName}()`));
    lines.push(indent(level + 1, "end,"));
    lines.push(indent(level, "},"));
  }

  const scaled = autoScaleEnabledFor(context, settings);

  if (node.cornerRadius && node.cornerRadius > 0) {
    lines.push("");
    lines.push(indent(level, `create "UICorner" {`));
    lines.push(indent(level + 1, `CornerRadius = ${cornerScaleUDim(node.cornerRadius)},`));
    lines.push(indent(level, "},"));
  }

  const stroke = node.strokes[0];
  if (stroke && node.strokeWeight && node.strokeWeight > 0) {
    // Plain design pixels — attachStrokeAutoScale rescales every UIStroke
    // descendant of the root on mount and on viewport changes.
    lines.push("");
    lines.push(indent(level, `create "UIStroke" {`));
    lines.push(indent(level + 1, `Color = ${color3(stroke.color)},`));
    lines.push(indent(level + 1, `Transparency = ${transparency(stroke.color.a)},`));
    lines.push(indent(level + 1, `Thickness = ${round(node.strokeWeight)},`));
    lines.push(indent(level, "},"));
  }

  if (settings.includeGradients && node.gradients.length > 0) {
    lines.push("");
    lines.push(...renderGradient(node.gradients[0], level));
  }

  if (shouldRenderAspectRatio(node, settings)) {
    lines.push("");
    lines.push(indent(level, `create "UIAspectRatioConstraint" {`));
    lines.push(indent(level + 1, `AspectRatio = ${round(node.width / Math.max(node.height, 1), 4)},`));
    // FitWithinMaxSize keeps the frame inside the parent on aspects that
    // differ from the design (ultrawide, iPhone landscape, mobile portrait) —
    // ScaleWithParentSize + DominantAxis.Width would force width-fill and let
    // height overflow the viewport.
    lines.push(indent(level + 1, "AspectType = Enum.AspectType.FitWithinMaxSize,"));
    lines.push(indent(level + 1, "DominantAxis = Enum.DominantAxis.Width,"));
    lines.push(indent(level, "},"));
  }

  if (settings.includeSizeConstraints && !context.isRoot && node.width > 0 && node.height > 0) {
    lines.push("");
    lines.push(indent(level, `create "UISizeConstraint" {`));
    lines.push(indent(level + 1, `MinSize = Vector2.new(${round(node.width * settings.minSizeScale)}, ${round(node.height * settings.minSizeScale)}),`));
    lines.push(indent(level + 1, `MaxSize = Vector2.new(${round(node.width * settings.maxSizeScale)}, ${round(node.height * settings.maxSizeScale)}),`));
    lines.push(indent(level, "},"));
  }

  if (settings.textScaling && node.kind === "text" && node.text) {
    const minTextSize = Math.max(1, settings.minTextSize);
    const maxTextSize = Math.max(settings.minTextSize, round(node.text.fontSize * settings.maxTextScale));
    lines.push("");
    lines.push(indent(level, `create "UITextSizeConstraint" {`));
    lines.push(indent(level + 1, `MinTextSize = ${pixelNumber(minTextSize, scaled)},`));
    lines.push(indent(level + 1, `MaxTextSize = ${pixelNumber(maxTextSize, scaled)},`));
    lines.push(indent(level, "},"));
  }

  if (node.layout && settings.includeLayout) {
    lines.push("");
    lines.push(...renderLayout(node.layout, level, scaled, node.width, node.height));
  }

  if (node.layout && settings.includePadding) {
    lines.push("");
    lines.push(...renderPadding(node.layout, level, scaled, node.width, node.height));
  }

  return lines;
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

function renderGradient(gradient: GradientPaintValue, level: number): string[] {
  const lines = [
    indent(level, `create "UIGradient" {`),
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

  lines.push(indent(level, "},"));
  return lines;
}

function renderLayout(layout: LayoutValue, level: number, scaled: boolean, parentWidth: number, parentHeight: number): string[] {
  // UIListLayout.Padding Scale is multiplied by parent.AbsoluteSize on the
  // FillDirection axis — so Padding tracks the container's actual size.
  const fillAxis = layout.direction === "horizontal" ? parentWidth : parentHeight;
  const lines = [
    indent(level, `create "UIListLayout" {`),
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

  lines.push(indent(level, "},"));
  return lines;
}

function renderPadding(layout: LayoutValue, level: number, scaled: boolean, parentWidth: number, parentHeight: number): string[] {
  // UIPadding.Padding* Scale is multiplied by parent.AbsoluteSize on the
  // matching axis (Top/Bottom → Y, Left/Right → X).
  return [
    indent(level, `create "UIPadding" {`),
    indent(level + 1, `PaddingTop = ${axisScaleUDim(layout.paddingTop, parentHeight, scaled)},`),
    indent(level + 1, `PaddingRight = ${axisScaleUDim(layout.paddingRight, parentWidth, scaled)},`),
    indent(level + 1, `PaddingBottom = ${axisScaleUDim(layout.paddingBottom, parentHeight, scaled)},`),
    indent(level + 1, `PaddingLeft = ${axisScaleUDim(layout.paddingLeft, parentWidth, scaled)},`),
    indent(level, "},"),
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
  if (animationPlan?.fadeGetterName) {
    return `function() return fadeTransparency(${round(baseTransparency, 3)}, ${animationPlan.fadeGetterName}()) end`;
  }

  // Smooth press host: fade the base out as the variant fades in (mirror).
  if (animationPlan?.pressHideFadeGetter) {
    return `function() return fadeTransparency(${round(baseTransparency, 3)}, 1 - ${animationPlan.pressHideFadeGetter}()) end`;
  }

  // Instant press host: snap the base's visual to fully transparent while held.
  if (animationPlan?.pressHideSource) {
    return `function() return ${animationPlan.pressHideSource}() and 1 or ${round(baseTransparency, 3)} end`;
  }

  return String(round(baseTransparency, 3));
}

function renderBackgroundColor(color: Rgba, animationPlan: AnimationPlan | undefined): string {
  if (animationPlan?.tintGetterName) {
    return `function() return tintColor(${color3(color)}, ${animationPlan.tintGetterName}()) end`;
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
