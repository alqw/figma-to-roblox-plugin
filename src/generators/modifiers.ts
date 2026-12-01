// Framework-agnostic property lists for Roblox UI modifiers (UICorner,
// UIStroke, UIShadow, UIGradient, UIListLayout flex, UIFlexItem). Each returns
// the lines that go *inside* the instance's props table, unindented (nested
// lines carry their own relative indent). The Vide and React generators wrap
// them in `create "X" { … }` / `e("X", { … })`, so both targets stay in sync.

import type { GradientPaintValue, LayoutValue, Rgba, ShadowValue, UiNode } from "../types";

// UICorner with per-corner radii (design px — the pixel auto-scaler rescales
// all four). Undefined when the node uses a uniform `cornerRadius` instead.
export function perCornerProps(node: UiNode): string[] | undefined {
  const radii = node.cornerRadii;
  if (!radii) return undefined;
  return [
    `TopLeftRadius = UDim.new(0, ${round(radii.topLeft)}),`,
    `TopRightRadius = UDim.new(0, ${round(radii.topRight)}),`,
    `BottomRightRadius = UDim.new(0, ${round(radii.bottomRight)}),`,
    `BottomLeftRadius = UDim.new(0, ${round(radii.bottomLeft)}),`,
  ];
}

// UIStroke. Figma Inside/Center/Outside → BorderStrokePosition so the stroke
// sits where the design puts it without resizing the element. Buttons are
// TextButtons with empty Text — their default (Contextual) stroke would outline
// the empty text, so force Border there. Text nodes keep Contextual (= text
// outline) and BorderStrokePosition doesn't apply to them.
export function strokeProps(node: UiNode, transparencyExpr: string): string[] | undefined {
  const stroke = node.strokes[0];
  if (!stroke || !node.strokeWeight || node.strokeWeight <= 0) return undefined;
  const lines = [
    `Color = ${color3(stroke.color)},`,
    `Transparency = ${transparencyExpr},`,
    `Thickness = ${round(node.strokeWeight)},`,
  ];
  if (node.kind !== "text") {
    if (node.kind === "button") {
      lines.push("ApplyStrokeMode = Enum.ApplyStrokeMode.Border,");
    }
    const position = node.strokeAlign === "inside" ? "Inner" : node.strokeAlign === "center" ? "Center" : "Outer";
    lines.push(`BorderStrokePosition = Enum.BorderStrokePosition.${position},`);
  }
  return lines;
}

export function strokeBaseTransparency(node: UiNode): number {
  return transparency(node.strokes[0]?.color.a ?? 1);
}

// UIShadow for one Figma shadow. With auto-scale, offsets/blur/spread use the
// UDim Scale components (relative to the element's own size / shorter side),
// so shadows track the element on every screen without a runtime walker.
export function shadowProps(
  node: UiNode,
  shadow: ShadowValue,
  index: number,
  scaled: boolean,
  transparencyFor: (base: number) => string,
): string[] {
  const w = Math.max(node.width, 1);
  const h = Math.max(node.height, 1);
  const isText = node.kind === "text";
  const udim2 = (x: number, y: number) =>
    scaled ? `UDim2.fromScale(${round(x / w, 5)}, ${round(y / h, 5)})` : `UDim2.fromOffset(${round(x)}, ${round(y)})`;
  const lines = [
    `Color = ${color3(shadow.color)},`,
    `Transparency = ${transparencyFor(transparency(shadow.color.a))},`,
    `Offset = ${udim2(shadow.offsetX, shadow.offsetY)},`,
    `BlurRadius = ${scaled ? `UDim.new(${round(shadow.blur / Math.min(w, h), 5)}, 0)` : `UDim.new(0, ${round(shadow.blur)})`},`,
  ];
  if (isText) {
    lines.push("Mode = Enum.ApplyShadowMode.Text,");
  } else {
    if (shadow.spread !== 0) lines.push(`Spread = ${udim2(shadow.spread, shadow.spread)},`);
    if (shadow.inset) lines.push("Inset = true,");
    else if (!shadow.showBehind) lines.push("ShowBehindParent = false,");
  }
  lines.push(`ZIndex = ${-(index + 1)},`);
  return lines;
}

// UIGradient. Linear keeps the classic Rotation-only form; radial/diamond →
// Elliptical (box-fitting ellipse at Scale 1, like Figma's default radial),
// angular → Conical. Offset moves the centre (fractions of the element size).
export function gradientProps(gradient: GradientPaintValue): string[] {
  const lines: string[] = [];
  if (gradient.type === "linear") {
    lines.push(`Rotation = ${round(gradient.rotation)},`);
  } else {
    lines.push(`Type = Enum.GradientType.${gradient.type === "angular" ? "Conical" : "Elliptical"},`);
    // Conical's sweep is assumed to start at the top (like CSS conic-gradient);
    // Figma's angular starts at its handle, measured clockwise from the right.
    const rotation = gradient.type === "angular" ? gradient.rotation + 90 : gradient.rotation;
    if (round(rotation) % 360 !== 0) lines.push(`Rotation = ${round(rotation)},`);
    const center = gradient.center ?? { x: 0.5, y: 0.5 };
    const ox = round(center.x - 0.5, 4);
    const oy = round(center.y - 0.5, 4);
    if (ox !== 0 || oy !== 0) lines.push(`Offset = Vector2.new(${ox}, ${oy}),`);
    if (gradient.scale !== undefined && Math.abs(gradient.scale - 1) > 0.005) {
      lines.push(`Scale = ${round(Math.max(0.001, gradient.scale), 4)},`);
    }
  }

  lines.push("Color = ColorSequence.new({");
  gradient.stops.forEach((stop, index) => {
    const suffix = index === gradient.stops.length - 1 ? "" : ",";
    lines.push(`    ColorSequenceKeypoint.new(${round(stop.position, 3)}, ${color3(stop.color)})${suffix}`);
  });
  lines.push("}),");

  if (gradient.stops.some((stop) => stop.color.a < 1)) {
    lines.push("Transparency = NumberSequence.new({");
    gradient.stops.forEach((stop, index) => {
      const suffix = index === gradient.stops.length - 1 ? "" : ",";
      lines.push(`    NumberSequenceKeypoint.new(${round(stop.position, 3)}, ${transparency(stop.color.a)})${suffix}`);
    });
    lines.push("}),");
  }
  return lines;
}

// Extra UIListLayout props from Figma Auto Layout: wrapping and
// space-between distribution (Roblox Flex).
export function layoutFlexProps(layout: LayoutValue): string[] {
  const lines: string[] = [];
  if (layout.wrap) lines.push("Wraps = true,");
  if (layout.primaryAlign === "space-between") {
    lines.push(`${layout.direction === "horizontal" ? "HorizontalFlex" : "VerticalFlex"} = Enum.UIFlexAlignment.SpaceBetween,`);
  }
  return lines;
}

// UIFlexItem for a child of an Auto Layout frame that uses "Fill container":
// main-axis Fill → FlexMode.Fill, cross-axis Fill → ItemLineAlignment.Stretch.
export function flexItemProps(node: UiNode, parentLayout: LayoutValue | undefined): string[] | undefined {
  if (!parentLayout) return undefined;
  const horizontal = parentLayout.direction === "horizontal";
  const mainFill = horizontal ? node.sizingHorizontal === "fill" : node.sizingVertical === "fill";
  const crossFill = horizontal ? node.sizingVertical === "fill" : node.sizingHorizontal === "fill";
  if (!mainFill && !crossFill) return undefined;
  const lines: string[] = [];
  if (mainFill) lines.push("FlexMode = Enum.UIFlexMode.Fill,");
  if (crossFill) lines.push("ItemLineAlignment = Enum.ItemLineAlignment.Stretch,");
  return lines;
}

function color3(color: Rgba): string {
  return `Color3.fromRGB(${toByte(color.r)}, ${toByte(color.g)}, ${toByte(color.b)})`;
}

function toByte(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 255);
}

function transparency(alpha: number): number {
  return round(1 - Math.min(1, Math.max(0, alpha)), 3);
}

function round(value: number, precision = 2): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}
