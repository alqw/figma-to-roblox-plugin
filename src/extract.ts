import type {
  AssetRef,
  AnimationEffect,
  AnimationParam,
  AnimationParams,
  AnimationSpec,
  Measure,
  ConversionWarning,
  ConstraintValue,
  CornerRadiiValue,
  IdleEffect,
  ShadowValue,
  FigmaConstraintValue,
  GradientPaintValue,
  LayoutAlign,
  LayoutValue,
  PressedStateValue,
  Rgba,
  ScrollAxis,
  SolidPaintValue,
  ScrollbarAxis,
  ScrollbarValue,
  ScrollValue,
  TextValue,
  UiDocument,
  UiInteraction,
  UiNode,
  UiNodeKind,
} from "./types";
import { FALLBACK_FONT_FAMILY, robloxFontFamily, robloxLineRatio } from "./fonts";

type ExtractContext = {
  assets: AssetRef[];
  warnings: ConversionWarning[];
};

type PaintNode = SceneNode & {
  fills?: readonly Paint[] | typeof figma.mixed;
  strokes?: readonly Paint[] | typeof figma.mixed;
};

const VECTOR_TYPES = new Set<string>([
  "BOOLEAN_OPERATION",
  "ELLIPSE",
  "LINE",
  "POLYGON",
  "STAR",
  "VECTOR",
]);

export async function extractSelection(selection: readonly SceneNode[]): Promise<UiDocument> {
  const context: ExtractContext = {
    assets: [],
    warnings: [],
  };

  const nodes = selection.map((node, index) => extractNode(node, context, index + 1));

  if (nodes.length === 1) {
    nodes[0].x = 0;
    nodes[0].y = 0;
  } else if (nodes.length > 1) {
    normalizeSelectionPositions(nodes);
  }

  const width = nodes.length === 1 ? nodes[0].width : getSelectionWidth(nodes);
  const height = nodes.length === 1 ? nodes[0].height : getSelectionHeight(nodes);

  return {
    name: nodes.length === 1 ? nodes[0].name : "FigmaSelection",
    width,
    height,
    nodes,
    assets: context.assets,
    warnings: context.warnings,
  };
}

function extractNode(node: SceneNode, context: ExtractContext, zIndex: number): UiNode {
  const bounds = readBounds(node);
  const fills = readSolidPaints(node, "fills", context);
  const gradients = readGradients(node, context);
  const strokes = readSolidPaints(node, "strokes", context);
  const children = "children" in node ? node.children.map((child, index) => extractNode(child, context, index + 1)) : [];
  const interactions = readInteractions(node.name);
  const scroll = readScrollValue(node.name);
  const scrollbar = readScrollbarValue(node.name);
  const kind = inferKind(node, fills, interactions, scroll, scrollbar);
  const assetKey = shouldRasterize(node, kind) ? registerAsset(node, context, inferAssetReason(node, kind)) : undefined;

  const uiNode: UiNode = {
    id: node.id,
    name: cleanNodeName(node.name),
    rawName: node.name,
    figmaType: node.type,
    kind,
    x: round(bounds.x),
    y: round(bounds.y),
    width: Math.max(0, round(bounds.width)),
    height: Math.max(0, round(bounds.height)),
    zIndex,
    visible: "visible" in node ? node.visible : true,
    opacity: "opacity" in node ? round(node.opacity, 3) : 1,
    rotation: "rotation" in node ? round(node.rotation, 3) : 0,
    fills,
    gradients,
    strokes,
    strokeWeight: readStrokeWeight(node),
    strokeAlign: readStrokeAlign(node),
    cornerRadius: readCornerRadius(node),
    cornerRadii: readCornerRadii(node),
    shadows: readShadows(node, kind, fills.length > 0 || gradients.length > 0 || strokes.length > 0, context),
    clipsContent: "clipsContent" in node ? node.clipsContent : undefined,
    constraints: readConstraints(node),
    anchorOverride: readAnchorOverride(node.name),
    sizingHorizontal: readLayoutSizing(node, "layoutSizingHorizontal"),
    sizingVertical: readLayoutSizing(node, "layoutSizingVertical"),
    animation: readAnimationSpec(node.name),
    animationStatic: /@(?:static|noanim|no-anim)\b/i.test(node.name) || undefined,
    stagger: readStagger(node.name),
    pressedState: readPressedState(node.name),
    interactions,
    scroll,
    scrollbar,
    layout: readLayout(node),
    text: node.type === "TEXT" ? readText(node, fills, context) : undefined,
    assetKey,
    children,
  };

  warnUnsupportedVisuals(node, uiNode, context);
  applyStagger(uiNode);
  return uiNode;
}

function readBounds(node: SceneNode): { x: number; y: number; width: number; height: number } {
  return {
    x: "x" in node ? node.x : 0,
    y: "y" in node ? node.y : 0,
    width: "width" in node ? node.width : 0,
    height: "height" in node ? node.height : 0,
  };
}

function readSolidPaints(node: SceneNode, key: "fills" | "strokes", context: ExtractContext): SolidPaintValue[] {
  if (!(key in node)) {
    return [];
  }

  const paintNode = node as PaintNode;
  const paints = key === "fills" ? paintNode.fills : paintNode.strokes;
  if (paints === figma.mixed || !Array.isArray(paints)) {
    context.warnings.push(warn(node, `Mixed ${key} are not converted.`));
    return [];
  }

  const solidPaints: SolidPaintValue[] = [];

  for (const paint of paints) {
    if (paint.visible === false) {
      continue;
    }

    if (paint.type === "SOLID") {
      solidPaints.push({
        color: readColor(paint.color, paint.opacity ?? 1),
        opacity: paint.opacity ?? 1,
      });
      continue;
    }

    if (paint.type === "IMAGE" || paint.type.startsWith("GRADIENT")) {
      continue;
    }

    context.warnings.push(warn(node, `${paint.type.toLowerCase()} ${key} should be rasterized or recreated manually.`));
  }

  return solidPaints;
}

function readGradients(node: SceneNode, context: ExtractContext): GradientPaintValue[] {
  if (!("fills" in node)) {
    return [];
  }

  const paints = (node as PaintNode).fills;
  if (paints === figma.mixed || !Array.isArray(paints)) {
    return [];
  }

  const gradients: GradientPaintValue[] = [];

  for (const paint of paints) {
    if (paint.visible === false || !isGradientPaint(paint)) {
      continue;
    }

    const stops = paint.gradientStops.map((stop) => ({
      position: round(stop.position, 3),
      color: readColor(stop.color, stop.color.a),
    }));

    if (paint.type === "GRADIENT_LINEAR") {
      gradients.push({ type: "linear", stops, rotation: readGradientRotation(paint) });
      continue;
    }

    const geometry = readGradientGeometry(paint, "width" in node ? node.width : 1, "height" in node ? node.height : 1);
    if (paint.type === "GRADIENT_ANGULAR") {
      context.warnings.push(warn(node, "Angular gradient exported as a Roblox Conical UIGradient; check the start angle in Studio."));
      gradients.push({ type: "angular", stops, rotation: geometry.rotation, center: geometry.center });
      continue;
    }

    if (paint.type === "GRADIENT_DIAMOND") {
      context.warnings.push(warn(node, "Diamond gradient has no Roblox equivalent; approximated as an Elliptical UIGradient."));
    }
    gradients.push({
      type: paint.type === "GRADIENT_DIAMOND" ? "diamond" : "radial",
      stops,
      rotation: geometry.rotation,
      center: geometry.center,
      scale: geometry.scale,
    });
  }

  return gradients;
}

// Figma's gradientTransform maps layer-normalized space → gradient space, where
// radial/angular/diamond gradients are centred at (0.5, 0.5) with radius 0.5
// along each axis. Invert it to get the centre and the two radius handles back
// in layer space, then express them the way UIGradient wants: centre (for
// Offset), rotation of the first handle, and a Scale relative to the
// box-fitting ellipse Roblox uses at Scale = 1 (radii = half width / height).
function readGradientGeometry(paint: GradientPaint, width: number, height: number): { center: { x: number; y: number }; rotation: number; scale: number } {
  const t = paint.gradientTransform;
  const [a, b, c] = t[0];
  const [d, e, f] = t[1];
  const det = a * e - b * d;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) {
    return { center: { x: 0.5, y: 0.5 }, rotation: 0, scale: 1 };
  }
  const toLayer = (gx: number, gy: number) => ({
    x: (e * (gx - c) - b * (gy - f)) / det,
    y: (-d * (gx - c) + a * (gy - f)) / det,
  });
  const center = toLayer(0.5, 0.5);
  const h1 = toLayer(1, 0.5);
  const h2 = toLayer(0.5, 1);
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const r1x = (h1.x - center.x) * w;
  const r1y = (h1.y - center.y) * h;
  const r2x = (h2.x - center.x) * w;
  const r2y = (h2.y - center.y) * h;
  const r1 = Math.hypot(r1x, r1y);
  const r2 = Math.hypot(r2x, r2y);
  return {
    center: { x: round(center.x, 4), y: round(center.y, 4) },
    rotation: round((Math.atan2(r1y, r1x) * 180) / Math.PI),
    scale: round((r1 + r2) / ((w + h) / 2), 4),
  };
}

// Figma DROP_SHADOW / INNER_SHADOW → UIShadow. Blur effects have no Roblox UI
// equivalent yet (warned in warnUnsupportedVisuals). Skipped with a reason:
//   - image/vector nodes: Figma's PNG export already bakes the shadow in;
//   - text inner shadows: UIShadow's Text mode ignores Inset;
//   - shapes with nothing to cast it (no fill/stroke): Figma shadows the
//     children there, but UIShadow's Shape mode would shadow the empty box.
function readShadows(node: SceneNode, kind: UiNodeKind, hasPaint: boolean, context: ExtractContext): ShadowValue[] | undefined {
  if (!("effects" in node) || !Array.isArray(node.effects)) {
    return undefined;
  }

  const shadows: ShadowValue[] = [];
  for (const effect of node.effects) {
    if (effect.visible === false || (effect.type !== "DROP_SHADOW" && effect.type !== "INNER_SHADOW")) {
      continue;
    }
    if (kind === "image" || kind === "image-button") {
      continue;
    }
    const inset = effect.type === "INNER_SHADOW";
    if (node.type === "TEXT" && inset) {
      context.warnings.push(warn(node, "Inner shadows on text have no Roblox equivalent (UIShadow Text mode can't be inset); skipped."));
      continue;
    }
    if (node.type !== "TEXT" && !hasPaint) {
      context.warnings.push(warn(node, "Shadow on a layer without fill/stroke: Figma shadows its children, Roblox UIShadow would shadow the empty box; skipped. Put the shadow on a filled layer."));
      continue;
    }
    shadows.push({
      inset,
      color: readColor(effect.color, effect.color.a),
      offsetX: round(effect.offset.x),
      offsetY: round(effect.offset.y),
      blur: round(effect.radius),
      spread: round(effect.spread ?? 0),
      showBehind: effect.type === "DROP_SHADOW" ? effect.showShadowBehindNode === true : false,
    });
  }

  return shadows.length > 0 ? shadows : undefined;
}

function readColor(color: RGB, alpha: number): Rgba {
  return {
    r: clamp01(color.r),
    g: clamp01(color.g),
    b: clamp01(color.b),
    a: clamp01(alpha),
  };
}

function isGradientPaint(paint: Paint): paint is GradientPaint {
  return (
    paint.type === "GRADIENT_LINEAR" ||
    paint.type === "GRADIENT_RADIAL" ||
    paint.type === "GRADIENT_ANGULAR" ||
    paint.type === "GRADIENT_DIAMOND"
  );
}

function inferKind(
  node: SceneNode,
  fills: SolidPaintValue[],
  interactions: UiInteraction[],
  scroll: ScrollValue | undefined,
  scrollbar: ScrollbarValue | undefined,
): UiNodeKind {
  if (!scrollbar && "children" in node && (isScrollingName(node.name) || scroll)) {
    return "scrolling-frame";
  }

  if (isImageButtonName(node.name) || (isInteractiveTrigger(interactions) && (hasImageFill(node) || VECTOR_TYPES.has(node.type)))) {
    return "image-button";
  }

  if (isButtonName(node.name) || isInteractiveTrigger(interactions)) {
    return "button";
  }

  if (node.type === "TEXT") {
    return "text";
  }

  if (hasImageFill(node) || VECTOR_TYPES.has(node.type)) {
    return "image";
  }

  if (fills.length === 0 && node.type === "RECTANGLE" && hasImageFill(node)) {
    return "image";
  }

  return "frame";
}

// Kind detection from layer names. `@tags` are dropped, then the name is cut
// into chunks on `/ _ - space`, and each chunk into camelCase / PascalCase
// words (`UIButton` → ui, button). A keyword matches when:
//   - a whole chunk is the keyword (`Leave Button`, `leave_btn`, `Button/Primary`), or
//   - it is the LAST camelCase word of a chunk (`LeaveButton`, `PlayBtn`,
//     `ShopImageButton`, `ItemsScrollFrame`).
// Only the last word counts inside camelCase, so `ButtonLabel`, `ButtonIcon`,
// `ButtonContainer` (parts *of* a button) don't become buttons themselves.
// Keywords are compared with the chunk's trailing camel words joined, so
// two-word keywords (`imagebutton`, `scrollframe`) work in every style.
function nameChunks(name: string): string[][] {
  return name
    .replace(/@[\w-]+(?:[:=][^\s@]*)?/g, " ")
    .split(/[/_\-\s]+/)
    .map((chunk) =>
      chunk
        .replace(/([a-z\d])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .toLowerCase()
        .split(/[^a-z\d]+/)
        .filter((word) => word.length > 0),
    )
    .filter((words) => words.length > 0);
}

function nameHasKeyword(name: string, keywords: string[]): boolean {
  const chunks = nameChunks(name);
  for (let c = 0; c < chunks.length; c++) {
    const words = chunks[c];
    // Whole chunk (`Button`, `imagebutton`, `ImageButton` as its own chunk).
    if (keywords.includes(words.join(""))) return true;
    // Trailing one or two camel words (`Leave|Button`, `Shop|Image|Button`).
    const last = words[words.length - 1];
    if (keywords.includes(last)) return true;
    if (words.length >= 2 && keywords.includes(words[words.length - 2] + last)) return true;
    // Two separated chunks forming a two-word keyword (`Image Button`, `scroll-frame`).
    if (c + 1 < chunks.length && keywords.includes(words.join("") + chunks[c + 1].join(""))) return true;
  }
  return false;
}

function isButtonName(name: string): boolean {
  // `@pressed` overlays (e.g. `LeaveButtonPressed @pressed`) must stay plain
  // frames/images: as a GuiButton the overlay would steal the press from its host.
  if (readPressedState(name)) return false;
  return nameHasKeyword(name, ["button", "btn", "cta", "click", "press"]);
}

function isImageButtonName(name: string): boolean {
  if (readPressedState(name)) return false;
  return nameHasKeyword(name, ["imagebutton", "iconbutton", "imagebtn", "iconbtn"]);
}

function isScrollingName(name: string): boolean {
  return nameHasKeyword(name, ["scroll", "scrolling", "scrollframe", "scrollingframe"]);
}

// Maps `@anchor:<value>` tag in a Figma layer name to an AnchorPoint Vector2.
// Accepts `center | c`, `tl`, `tc | t`, `tr`, `cl | l`, `cr | r`, `bl`,
// `bc | b`, `br`. Returns undefined when the tag is absent or unknown.
function readAnchorOverride(name: string): { x: number; y: number } | undefined {
  const value = readTags(name, "anchor")[0];
  if (!value) {
    return undefined;
  }
  const normalized = normalizeTagPart(value);

  switch (normalized) {
    case "center":
    case "c":
    case "middle":
    case "m":
      return { x: 0.5, y: 0.5 };
    case "tl":
    case "topleft":
    case "lt":
      return { x: 0, y: 0 };
    case "t":
    case "tc":
    case "top":
    case "topcenter":
      return { x: 0.5, y: 0 };
    case "tr":
    case "topright":
    case "rt":
      return { x: 1, y: 0 };
    case "l":
    case "cl":
    case "left":
    case "centerleft":
      return { x: 0, y: 0.5 };
    case "r":
    case "cr":
    case "right":
    case "centerright":
      return { x: 1, y: 0.5 };
    case "bl":
    case "bottomleft":
    case "lb":
      return { x: 0, y: 1 };
    case "b":
    case "bc":
    case "bottom":
    case "bottomcenter":
      return { x: 0.5, y: 1 };
    case "br":
    case "bottomright":
    case "rb":
      return { x: 1, y: 1 };
    default:
      return undefined;
  }
}

function readAnimationSpec(name: string): AnimationSpec | undefined {
  const spec: AnimationSpec = {};
  const params: AnimationParams = {};
  const pattern = new RegExp(`@(?:animate:)?(hover|press|enter|leave|idle):([a-z0-9-]+)${PARAM_PATTERN}`, "gi");
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(name)) !== null) {
    const trigger = match[1].toLowerCase() as "hover" | "press" | "enter" | "leave" | "idle";
    const value = match[2].toLowerCase();
    const param = parseAnimationParam(match[3]);
    const setParam = (key: string) => {
      if (param) params[key] = param;
    };

    if (trigger === "idle") {
      const idle = normalizeIdleEffect(value);
      if (idle) {
        spec.idle = [...(spec.idle ?? []).filter((existing) => existing !== idle), idle];
        setParam(`idle:${idle}`);
      }
      continue;
    }

    // Tilt is its own channel on hover/press so it combines with scale + tint.
    if ((trigger === "hover" || trigger === "press") && /^(tilt|rotate|turn)$/.test(value)) {
      const key = trigger === "hover" ? "hoverTilt" : "pressTilt";
      spec[key] = true;
      setParam(key);
      continue;
    }

    // `leave` is the exit animation — scale/fade/movement only, no tint channel.
    if (trigger !== "leave") {
      const tintEffect = normalizeTintEffect(value);
      if (tintEffect) {
        const tintKey = `${trigger}Tint` as "hoverTint" | "pressTint" | "enterTint";
        spec[tintKey] = tintEffect;
        setParam(tintKey);
        continue;
      }
    }
    const effect = normalizeAnimationEffect(value);
    // Movement effects (slide-*, spin) only exist for enter/leave.
    if (effect && (trigger === "enter" || trigger === "leave" || !isMovementEffect(effect))) {
      spec[trigger] = effect;
      setParam(trigger);
    }
  }

  if (Object.keys(params).length > 0) {
    spec.params = params;
  }

  if (/@animate\b/i.test(name) && !hasAnimationSpec(spec)) {
    spec.hover = "grow";
    spec.press = "shrink";
  }

  return hasAnimationSpec(spec) ? spec : undefined;
}

// Optional bracket params right after an effect: `tilt[-50]`, `grow(110%)`,
// `float[12px,3s]`. Captured as group 3 of the animation-tag regex.
const PARAM_PATTERN = String.raw`(?:[\[(]([^\])@]*)[\])])?`;

// Parses the bracket contents into an amount (number + unit) and an optional
// period in seconds. Unknown tokens are ignored.
function parseAnimationParam(raw: string | undefined): AnimationParam | undefined {
  if (!raw) return undefined;
  const param: AnimationParam = {};
  for (const token of raw.split(/[,;\s]+/)) {
    const match = /^([+-]?\d*\.?\d+)\s*(px|%|deg|°|x|s|ms)?$/i.exec(token.trim());
    if (!match) continue;
    const value = Number(match[1]);
    const unit = (match[2] || "").toLowerCase();
    if (!Number.isFinite(value)) continue;
    if (unit === "s" || unit === "ms") {
      const seconds = unit === "ms" ? value / 1000 : value;
      if (seconds > 0) param.period = seconds;
      continue;
    }
    param.amount = { value, unit: unit === "°" ? "deg" : (unit as Measure["unit"]) };
  }
  return param.amount || param.period ? param : undefined;
}

function hasAnimationSpec(spec: AnimationSpec): boolean {
  return Boolean(
    spec.hover ||
      spec.press ||
      spec.enter ||
      spec.leave ||
      spec.hoverTint ||
      spec.pressTint ||
      spec.enterTint ||
      spec.hoverTilt ||
      spec.pressTilt ||
      (spec.idle && spec.idle.length > 0),
  );
}

export function isMovementEffect(effect: AnimationEffect): boolean {
  return effect === "spin" || effect.startsWith("slide-");
}

function normalizeIdleEffect(value: string): IdleEffect | undefined {
  switch (value) {
    case "pulse":
    case "breathe":
    case "heartbeat":
      return "pulse";
    case "float":
    case "bob":
    case "hover":
      return "float";
    case "spin":
    case "rotate":
      return "spin";
    case "shake":
      return "shake";
    case "wiggle":
    case "wobble":
    case "jiggle":
      return "wiggle";
    default:
      return undefined;
  }
}

// `@stagger` / `@stagger:0.1` / `@stagger:pop` (combinable: `@stagger:pop @stagger:0.1`).
function readStagger(name: string): UiNode["stagger"] {
  const values = readTags(name, "stagger");
  if (values.length === 0) {
    return undefined;
  }
  let delay = 0.06;
  let effect: AnimationEffect | undefined;
  let param: AnimationParam | undefined;
  for (const raw of values) {
    const value = raw.replace(/s$/i, "");
    const parsed = Number(value);
    if (value !== "" && Number.isFinite(parsed)) {
      delay = Math.max(0, Math.min(2, parsed));
      continue;
    }
    // `pop[80%]` — the effect children get, with its own param.
    const match = /^([a-z0-9-]+)(?:[[(]([^\])]*)[\])])?$/i.exec(raw);
    const normalized = match ? normalizeAnimationEffect(match[1]) : undefined;
    if (normalized && normalized !== "none") {
      effect = normalized;
      param = parseAnimationParam(match?.[2]);
    }
  }
  return { delay, effect, param };
}

// Resolves a `@stagger` container into per-child delays. Children without their
// own `@enter` get the stagger's effect (default `fade`), so `List @stagger` is
// enough to reveal the items one by one. `@static` children are skipped.
// Order: an Auto Layout container goes in layout order (first item on screen
// first); a free-layout one goes top-down as the layers panel lists it, which
// is the reverse of Figma's `children` (bottom layer first).
export function applyStagger(node: UiNode): void {
  if (!node.stagger) {
    return;
  }
  const ordered = node.layout ? node.children : [...node.children].reverse();
  let order = 0;
  for (const child of ordered) {
    if (child.animationStatic || !child.visible) {
      continue;
    }
    if (!child.animation?.enter) {
      const params = node.stagger.param ? { ...(child.animation?.params ?? {}), enter: node.stagger.param } : child.animation?.params;
      child.animation = { ...(child.animation ?? {}), enter: node.stagger.effect ?? "fade", params };
    }
    child.enterDelay = Math.round(order * node.stagger.delay * 1000) / 1000;
    order += 1;
  }
}

function normalizeTintEffect(value: string): "lighten" | "darken" | undefined {
  switch (value.toLowerCase()) {
    case "lighten":
    case "lighter":
    case "brighten":
      return "lighten";
    case "darken":
    case "darker":
    case "dim":
      return "darken";
    default:
      return undefined;
  }
}

// Reads the `@pressed` tag. The optional value selects the transition:
// `@pressed:smooth` (or `fade` / `crossfade`) cross-fades; anything else
// (`@pressed`, `@pressed:instant`, `@pressed:hard`) swaps instantly via
// `Visible`. Pairing with the driving button happens in the generators.
function readPressedState(name: string): PressedStateValue | undefined {
  const values = readTags(name, "pressed");
  if (values.length === 0) {
    return undefined;
  }

  const modifier = normalizeTagPart(values[0]);
  const smooth = modifier === "smooth" || modifier === "fade" || modifier === "crossfade" || modifier === "ease";
  return { transition: smooth ? "smooth" : "instant" };
}

function readInteractions(name: string): UiInteraction[] {
  const interactions: UiInteraction[] = [];
  const isDefault = /@(?:tab-)?default\b/i.test(name);

  readTags(name, "tab").forEach((value) => {
    const parts = splitTagValue(value);
    interactions.push({
      type: "tab",
      role: "button",
      group: parts.group,
      value: parts.value,
      default: isDefault,
    });
  });

  readTags(name, "tab-panel").concat(readTags(name, "panel")).forEach((value) => {
    const parts = splitTagValue(value);
    interactions.push({
      type: "tab",
      role: "panel",
      group: parts.group,
      value: parts.value,
      default: isDefault,
    });
  });

  readTags(name, "show").forEach((value) => {
    interactions.push({
      type: "visibility",
      role: "trigger",
      action: "show",
      target: normalizeTagPart(value) || "target",
    });
  });

  readTags(name, "hide").forEach((value) => {
    interactions.push({
      type: "visibility",
      role: "trigger",
      action: "hide",
      target: normalizeTagPart(value) || "target",
    });
  });

  readTags(name, "toggle").forEach((value) => {
    interactions.push({
      type: "visibility",
      role: "trigger",
      action: "toggle",
      target: normalizeTagPart(value) || "target",
    });
  });

  readTags(name, "visible").forEach((value) => {
    const parts = value.split(":").map((part) => part.trim()).filter(Boolean);
    interactions.push({
      type: "visibility",
      role: "target",
      target: normalizeTagPart(parts[0]) || "target",
      defaultVisible: normalizeBoolean(parts[1], true),
    });
  });

  readTags(name, "hidden").forEach((value) => {
    interactions.push({
      type: "visibility",
      role: "target",
      target: normalizeTagPart(value) || "target",
      defaultVisible: false,
    });
  });

  return interactions;
}

function readScrollValue(name: string): ScrollValue | undefined {
  const scrollValues = readTags(name, "scroll");
  const scrollbarValues = readTags(name, "scrollbar");
  const thickness = readNumberTag(name, "scrollthickness");
  const scroll: ScrollValue = {};

  for (const value of scrollValues) {
    const axis = normalizeScrollAxis(value);
    if (axis) {
      scroll.axis = axis;
    }
  }

  for (const value of scrollbarValues) {
    const normalized = normalizeTagPart(value);
    if (normalized === "hidden" || normalized === "none" || normalized === "off") {
      scroll.scrollbar = "hidden";
    } else if (normalized === "custom") {
      scroll.scrollbar = "custom";
    } else if (normalized === "thin") {
      scroll.scrollbar = "thin";
    } else if (normalized === "default" || normalized === "native") {
      scroll.scrollbar = "default";
    }
  }

  if (thickness !== undefined) {
    scroll.thickness = thickness;
  }

  return scroll.axis || scroll.scrollbar || scroll.thickness !== undefined ? scroll : undefined;
}

function readScrollbarValue(name: string): ScrollbarValue | undefined {
  const thumbTagged = readTags(name, "scrollthumb").length > 0 || readTags(name, "scroll-thumb").length > 0 || readTags(name, "thumb").length > 0;
  if (thumbTagged) {
    return {
      role: "thumb",
    };
  }

  for (const value of readTags(name, "scrollbar")) {
    const axis = normalizeScrollbarAxis(value);
    if (axis) {
      return {
        role: "track",
        axis,
      };
    }
  }

  return undefined;
}

function readTags(name: string, tag: string): string[] {
  const pattern = new RegExp(`@${escapeRegExp(tag)}(?=$|\\s|[:=])(?:[:=]([^\\s@]+))?`, "gi");
  const values: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(name)) !== null) {
    values.push(match[1] || "");
  }

  return values;
}

function readNumberTag(name: string, tag: string): number | undefined {
  const value = readTags(name, tag)[0];
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }

  return Math.max(0, Math.round(parsed));
}

function splitTagValue(value: string): { group: string; value: string } {
  const parts = value.split(":").map((part) => normalizeTagPart(part)).filter(Boolean);

  if (parts.length >= 2) {
    return {
      group: parts[0],
      value: parts.slice(1).join("_"),
    };
  }

  return {
    group: "main",
    value: parts[0] || "default",
  };
}

function normalizeScrollAxis(value: string | undefined): ScrollAxis | undefined {
  const normalized = normalizeTagPart(value);
  if (normalized === "x" || normalized === "horizontal" || normalized === "h") {
    return "x";
  }

  if (normalized === "y" || normalized === "vertical" || normalized === "v") {
    return "y";
  }

  if (normalized === "xy" || normalized === "both") {
    return "xy";
  }

  return undefined;
}

function normalizeScrollbarAxis(value: string | undefined): ScrollbarAxis | undefined {
  const normalized = normalizeTagPart(value);
  if (normalized === "x" || normalized === "horizontal" || normalized === "h") {
    return "x";
  }

  if (normalized === "y" || normalized === "vertical" || normalized === "v") {
    return "y";
  }

  return undefined;
}

function normalizeTagPart(value: string | undefined): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeBoolean(value: string | undefined, fallback: boolean): boolean {
  if (!value) {
    return fallback;
  }

  switch (value.toLowerCase()) {
    case "false":
    case "0":
    case "off":
    case "no":
    case "hidden":
      return false;
    case "true":
    case "1":
    case "on":
    case "yes":
    case "visible":
      return true;
    default:
      return fallback;
  }
}

function isInteractiveTrigger(interactions: UiInteraction[]): boolean {
  return interactions.some(
    (interaction) =>
      (interaction.type === "tab" && interaction.role === "button") ||
      (interaction.type === "visibility" && interaction.role === "trigger"),
  );
}

function normalizeAnimationEffect(value: string): AnimationEffect | undefined {
  switch (value.toLowerCase()) {
    case "grow":
    case "scale":
    case "scale-up":
      return "grow";
    case "shrink":
    case "scale-down":
    case "press":
      return "shrink";
    case "pop":
    case "bounce":
      return "pop";
    case "fade":
    case "fade-in":
      return "fade";
    case "slide-up":
    case "slideup":
    case "rise":
      return "slide-up";
    case "slide-down":
    case "slidedown":
    case "drop":
      return "slide-down";
    case "slide-left":
    case "slideleft":
      return "slide-left";
    case "slide-right":
    case "slideright":
      return "slide-right";
    case "spin":
    case "spin-in":
    case "rotate-in":
      return "spin";
    case "none":
    case "off":
      return "none";
    default:
      return undefined;
  }
}

function hasImageFill(node: SceneNode): boolean {
  if (!("fills" in node)) {
    return false;
  }

  const fills = node.fills;
  return Array.isArray(fills) && fills.some((paint) => paint.visible !== false && paint.type === "IMAGE");
}

function shouldRasterize(node: SceneNode, kind: UiNodeKind): boolean {
  return kind === "image" || hasImageFill(node) || VECTOR_TYPES.has(node.type);
}

function inferAssetReason(node: SceneNode, kind: UiNodeKind): AssetRef["reason"] {
  if (hasImageFill(node)) {
    return "image-fill";
  }

  if (kind === "image" || VECTOR_TYPES.has(node.type)) {
    return "vector";
  }

  return "unsupported-visual";
}

function registerAsset(node: SceneNode, context: ExtractContext, reason: AssetRef["reason"]): string {
  // Keep the Figma layer's case so the generated `ASSETS["SprintIconPressed"]`
  // and the exported `SprintIconPressed.png` match the layer name. Asphalt keys
  // its codegen off the filename verbatim, so the lookup lines up.
  const key = assetKeyFromName(cleanNodeName(node.name)) || "asset";
  // Same name → same asset. Two Figma nodes with identical names (e.g. duplicated
  // check icons named "icon", or two "Rectangle 388") share one AssetRef and one
  // PNG export. Each Roblox-side ImageLabel still references ASSETS[key] — they
  // just point at the same texture instead of getting `_2`, `_3` suffixes.
  if (context.assets.some((asset) => asset.key === key)) {
    return key;
  }
  context.assets.push({
    key,
    nodeId: node.id,
    nodeName: node.name,
    fileName: `${key}.png`,
    asphaltPath: `assets/images/${key}.png`,
    reason,
  });
  context.warnings.push(warn(node, `Image asset "${key}" needs a Roblox asset id after PNG upload.`));
  return key;
}

export function cleanNodeName(name: string): string {
  const cleaned = name
    .replace(/\s*@(?:animate:)?(?:hover|press|enter|leave|idle):[a-z0-9-]+(?:[[(][^\])@]*[\])])?/gi, "")
    .replace(/\s*@animate\b/gi, "")
    .replace(/\s*@(?:static|noanim|no-anim)\b/gi, "")
    .replace(/\s*@stagger(?:[:=][^\s@]+)?/gi, "")
    .replace(/\s*@pressed(?:[:=][^\s@]+)?/gi, "")
    .replace(/\s*@(?:tab-panel|tab|panel|show|hide|toggle|visible|hidden)(?:[:=][^\s@]+)?/gi, "")
    .replace(/\s*@(?:tab-)?default\b/gi, "")
    .replace(/\s*@(?:scrollthickness|scrollthumb|scroll-thumb|scrollbar|scroll|thumb)(?:[:=][^\s@]+)?/gi, "")
    .replace(/\s*@anchor(?:[:=][^\s@]+)?/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || name;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readStrokeWeight(node: SceneNode): number | undefined {
  if (!("strokeWeight" in node)) {
    return undefined;
  }

  if (node.strokeWeight === figma.mixed) {
    return undefined;
  }

  return round(node.strokeWeight);
}

function readStrokeAlign(node: SceneNode): "inside" | "outside" | "center" | undefined {
  if (!("strokeAlign" in node)) {
    return undefined;
  }

  switch ((node as unknown as Record<string, unknown>).strokeAlign) {
    case "INSIDE":
      return "inside";
    case "OUTSIDE":
      return "outside";
    case "CENTER":
      return "center";
    default:
      return undefined;
  }
}

function readCornerRadius(node: SceneNode): number | undefined {
  if (!("cornerRadius" in node)) {
    return undefined;
  }

  const radius = node.cornerRadius;
  if (radius === undefined || radius === figma.mixed) {
    return undefined;
  }

  return round(radius);
}

// Mixed Figma corners → UICorner's per-corner radii (TopLeftRadius, …).
function readCornerRadii(node: SceneNode): CornerRadiiValue | undefined {
  if (!("cornerRadius" in node) || node.cornerRadius !== figma.mixed || !("topLeftRadius" in node)) {
    return undefined;
  }
  const corners = node as unknown as { topLeftRadius: number; topRightRadius: number; bottomRightRadius: number; bottomLeftRadius: number };
  const radii: CornerRadiiValue = {
    topLeft: round(corners.topLeftRadius || 0),
    topRight: round(corners.topRightRadius || 0),
    bottomRight: round(corners.bottomRightRadius || 0),
    bottomLeft: round(corners.bottomLeftRadius || 0),
  };
  return radii.topLeft + radii.topRight + radii.bottomRight + radii.bottomLeft > 0 ? radii : undefined;
}

// Reads `layoutSizingHorizontal` / `layoutSizingVertical` from a Figma node.
// These exist on any node that is a child of an Auto Layout frame OR is itself
// an Auto Layout frame. Maps Figma's `"HUG" | "FILL" | "FIXED"` to our enum.
function readLayoutSizing(node: SceneNode, key: "layoutSizingHorizontal" | "layoutSizingVertical"): "fixed" | "hug" | "fill" | undefined {
  if (!(key in node)) {
    return undefined;
  }
  const value = (node as unknown as Record<string, unknown>)[key];
  if (value === "HUG") return "hug";
  if (value === "FILL") return "fill";
  if (value === "FIXED") return "fixed";
  return undefined;
}

function readLayout(node: SceneNode): LayoutValue | undefined {
  if (!("layoutMode" in node) || node.layoutMode === "NONE") {
    return undefined;
  }

  return {
    direction: node.layoutMode === "HORIZONTAL" ? "horizontal" : "vertical",
    itemSpacing: typeof node.itemSpacing === "number" ? round(node.itemSpacing) : 0,
    wrap: "layoutWrap" in node && node.layoutWrap === "WRAP" ? true : undefined,
    counterSpacing:
      "counterAxisSpacing" in node && typeof node.counterAxisSpacing === "number" ? round(node.counterAxisSpacing) : undefined,
    paddingTop: round(node.paddingTop),
    paddingRight: round(node.paddingRight),
    paddingBottom: round(node.paddingBottom),
    paddingLeft: round(node.paddingLeft),
    primaryAlign: mapFigmaAlign(node.primaryAxisAlignItems),
    counterAlign: mapFigmaAlign(node.counterAxisAlignItems),
  };
}

function readConstraints(node: SceneNode): ConstraintValue | undefined {
  if (!("constraints" in node)) {
    return undefined;
  }

  return {
    horizontal: mapFigmaConstraint(node.constraints.horizontal),
    vertical: mapFigmaConstraint(node.constraints.vertical),
  };
}

function mapFigmaConstraint(value: ConstraintMixin["constraints"]["horizontal"]): FigmaConstraintValue {
  switch (value) {
    case "CENTER":
      return "center";
    case "MAX":
      return "max";
    case "STRETCH":
      return "stretch";
    case "SCALE":
      return "scale";
    default:
      return "min";
  }
}

function mapFigmaAlign(value: "MIN" | "CENTER" | "MAX" | "SPACE_BETWEEN" | "BASELINE"): LayoutAlign {
  switch (value) {
    case "CENTER":
      return "center";
    case "MAX":
      return "max";
    case "SPACE_BETWEEN":
      return "space-between";
    default:
      return "min";
  }
}

function readText(node: TextNode, fills: SolidPaintValue[], context: ExtractContext): TextValue {
  // Mixed fonts can't be represented on a single TextLabel — use the font of
  // the first character (what the label "looks like" at a glance).
  let fontName: FontName | undefined;
  if (node.fontName !== figma.mixed) {
    fontName = node.fontName;
  } else if (node.characters.length > 0) {
    const first = node.getRangeFontName(0, 1);
    if (first !== figma.mixed) fontName = first;
    context.warnings.push(warn(node, `Mixed fonts are not supported; using "${fontName?.family ?? FALLBACK_FONT_FAMILY}" for the whole label.`));
  }

  if (fontName && !robloxFontFamily(fontName.family)) {
    context.warnings.push(warn(node, `Font "${fontName.family}" is not available in Roblox; falling back to Gotham.`));
  }

  const singleLine = isSingleLineText(node);
  return {
    characters: node.characters,
    fontFamily: fontName?.family,
    fontStyle: fontName?.style,
    fontSize: node.fontSize !== figma.mixed ? round(node.fontSize) : 16,
    lineHeight: readLineHeight(node, context, singleLine),
    singleLine,
    color: fills[0]?.color,
    horizontalAlign: mapHorizontalTextAlign(node.textAlignHorizontal),
    verticalAlign: mapVerticalTextAlign(node.textAlignVertical),
    textAutoResize: mapTextAutoResize(node.textAutoResize),
  };
}

function mapTextAutoResize(value: TextNode["textAutoResize"]): TextValue["textAutoResize"] {
  switch (value) {
    case "WIDTH_AND_HEIGHT":
      return "width-and-height";
    case "HEIGHT":
      return "height";
    case "TRUNCATE":
      return "truncate";
    default:
      return "none";
  }
}

// Whether Figma lays this text out as one line, whatever the resize mode
// (Auto width, Auto height or Fixed). No explicit line breaks, and the box is
// no taller than ~1.5 lines — a wrapped second line would make it ~2 lines.
function isSingleLineText(node: TextNode): boolean {
  if (/[\n\r\u2028]/.test(node.characters)) return false;
  if (node.textAutoResize === "WIDTH_AND_HEIGHT") return true;
  if (node.fontSize === figma.mixed || node.lineHeight === figma.mixed) return false;
  let linePx: number;
  if (node.lineHeight.unit === "PIXELS") linePx = node.lineHeight.value;
  else if (node.lineHeight.unit === "PERCENT") linePx = (node.lineHeight.value / 100) * node.fontSize;
  else linePx = node.fontSize * 1.2; // Figma "Auto" ≈ the font's natural line
  return linePx > 0 && node.height < linePx * 1.5;
}

// Line height in px. PERCENT is resolved against the font size; AUTO stays
// undefined (Roblox's default LineHeight = 1). Roblox clamps LineHeight to
// [1, 3], so multi-line text tighter than the natural line can't be reproduced.
function readLineHeight(node: TextNode, context: ExtractContext, singleLine: boolean): number | undefined {
  if (node.lineHeight === figma.mixed || node.fontSize === figma.mixed) {
    return undefined;
  }

  let px: number | undefined;
  if (node.lineHeight.unit === "PIXELS") {
    px = node.lineHeight.value;
  } else if (node.lineHeight.unit === "PERCENT") {
    px = (node.lineHeight.value / 100) * node.fontSize;
  }

  // Single lines are centered in their Figma box, so a tight line height is
  // harmless there. Multi-line text can't get tighter than the font's natural
  // Roblox line (LineHeight is clamped to >= 1), so the paragraph grows.
  const fontName = node.fontName !== figma.mixed ? node.fontName : undefined;
  const naturalLine = node.fontSize * robloxLineRatio(fontName?.family);
  if (px !== undefined && !singleLine && px < naturalLine - 0.5) {
    context.warnings.push(
      warn(node, `Line height ${round(px)}px is tighter than Roblox allows for this font (min ~${round(naturalLine)}px at ${round(node.fontSize)}px); multi-line text will be spaced wider than in Figma.`),
    );
  }

  return px === undefined ? undefined : round(px);
}

function mapHorizontalTextAlign(value: TextNode["textAlignHorizontal"]): TextValue["horizontalAlign"] {
  switch (value) {
    case "CENTER":
      return "center";
    case "RIGHT":
      return "right";
    default:
      return "left";
  }
}

function mapVerticalTextAlign(value: TextNode["textAlignVertical"]): TextValue["verticalAlign"] {
  switch (value) {
    case "CENTER":
      return "center";
    case "BOTTOM":
      return "bottom";
    default:
      return "top";
  }
}

function warnUnsupportedVisuals(node: SceneNode, uiNode: UiNode, context: ExtractContext): void {
  // Drop/inner shadows become UIShadow (readShadows). Blurs have no Roblox UI
  // equivalent yet (UI blur is on Roblox's roadmap).
  if (
    uiNode.kind !== "image" &&
    uiNode.kind !== "image-button" &&
    "effects" in node &&
    Array.isArray(node.effects) &&
    node.effects.some((effect) => effect.visible !== false && (effect.type === "LAYER_BLUR" || effect.type === "BACKGROUND_BLUR"))
  ) {
    context.warnings.push(warn(node, "Layer/background blur has no Roblox UI equivalent yet; recreate manually or rasterize."));
  }

  if (uiNode.layout?.wrap && uiNode.layout.counterSpacing !== undefined && uiNode.layout.counterSpacing !== uiNode.layout.itemSpacing) {
    context.warnings.push(warn(node, "Wrapped Auto Layout: Roblox UIListLayout uses one Padding for items and lines; line spacing will equal item spacing."));
  }

  if ("isMask" in node && node.isMask) {
    context.warnings.push(warn(node, "Masks are not converted directly."));
  }
}

function readGradientRotation(paint: GradientPaint): number {
  const transform = paint.gradientTransform;
  if (!transform) {
    return 0;
  }

  // Figma's `gradientTransform` is the *inverse* of the gradient-to-layer
  // mapping — it converts a point in layer-normalized space to the gradient's
  // local space (where the gradient runs from (0, 0.5) to (1, 0.5)).
  // For a pure rotation by θ, the inverse is rotation by -θ, encoded as:
  //   [[ cos θ   sin θ ],
  //    [-sin θ   cos θ ]]
  // So the layer-space gradient angle reads off the second column:
  // atan2(M[0][1], M[0][0]) = atan2(sin θ, cos θ) = θ.
  // The earlier formula atan2(M[1][0], M[0][0]) returned -θ — vertical
  // top-to-bottom became -90° instead of 90°, flipping every gradient.
  const angle = Math.atan2(transform[0][1], transform[0][0]);
  return round((angle * 180) / Math.PI);
}

function normalizeSelectionPositions(nodes: UiNode[]): void {
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));

  for (const node of nodes) {
    node.x = round(node.x - minX);
    node.y = round(node.y - minY);
  }
}

function getSelectionWidth(nodes: UiNode[]): number {
  if (nodes.length === 0) {
    return 0;
  }

  return round(Math.max(...nodes.map((node) => node.x + node.width)));
}

function getSelectionHeight(nodes: UiNode[]): number {
  if (nodes.length === 0) {
    return 0;
  }

  return round(Math.max(...nodes.map((node) => node.y + node.height)));
}

function warn(node: SceneNode, message: string): ConversionWarning {
  return {
    nodeId: node.id,
    nodeName: node.name,
    message,
  };
}

// Sanitizes a layer name into an asset key / PNG file stem while preserving
// case (so `SprintIconPressed` stays `SprintIconPressed`, not `sprinticonpressed`).
// Only runs of characters unsafe for keys/filenames collapse to `_`.
function assetKeyFromName(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function round(value: number, precision = 2): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}
