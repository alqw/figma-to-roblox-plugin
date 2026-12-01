export type UiNodeKind = "frame" | "text" | "image" | "button" | "image-button" | "scrolling-frame";

export type LayoutDirection = "horizontal" | "vertical";
export type LayoutAlign = "min" | "center" | "max" | "space-between";

export type Rgba = {
  r: number;
  g: number;
  b: number;
  a: number;
};

export type SolidPaintValue = {
  color: Rgba;
  opacity: number;
};

export type GradientStopValue = {
  position: number;
  color: Rgba;
};

export type GradientPaintValue = {
  type: "linear" | "radial";
  stops: GradientStopValue[];
  rotation: number;
};

export type FigmaConstraintValue = "min" | "center" | "max" | "stretch" | "scale";

export type ConstraintValue = {
  horizontal: FigmaConstraintValue;
  vertical: FigmaConstraintValue;
};

export type AnimationEffect = "grow" | "shrink" | "pop" | "fade" | "none";
export type TintEffect = "lighten" | "darken";

// Each trigger (hover/press/enter) can independently set a scale effect AND a
// tint effect, so users can combine them (e.g. `@hover:grow @hover:lighten`).
export type AnimationSpec = {
  hover?: AnimationEffect;
  hoverTint?: TintEffect;
  press?: AnimationEffect;
  pressTint?: TintEffect;
  enter?: AnimationEffect;
  enterTint?: TintEffect;
  // Exit animation, played when the node is hidden by an interaction (tab
  // switch, `@hide`/`@toggle`). Only meaningful on hideable nodes; the
  // generators animate it via a presence spring instead of snapping Visible.
  leave?: AnimationEffect;
};

// Set when a layer is tagged `@pressed`: it's an alternate "held down" visual
// stacked over a normal button in the same spot. Which button drives it is
// resolved in the generators (parent button → sibling with the matching base
// name → nearest sibling button). `instant` toggles `Visible`; `smooth`
// cross-fades the variant in via a Ripple spring.
export type PressedStateValue = {
  transition: "smooth" | "instant";
};

export type TabInteraction = {
  type: "tab";
  role: "button" | "panel";
  group: string;
  value: string;
  default?: boolean;
};

export type VisibilityInteraction =
  | {
      type: "visibility";
      role: "trigger";
      action: "show" | "hide" | "toggle";
      target: string;
    }
  | {
      type: "visibility";
      role: "target";
      target: string;
      defaultVisible: boolean;
    };

export type UiInteraction = TabInteraction | VisibilityInteraction;

export type TextValue = {
  characters: string;
  fontFamily?: string;
  fontStyle?: string;
  fontSize: number;
  lineHeight?: number;
  // Figma lays the text out as a single line (no breaks, box ≈ one line tall),
  // regardless of textAutoResize. Generators center such labels on Y and skip
  // wrapping / AutomaticSize — see fonts.ts `isSingleLineHug`.
  singleLine?: boolean;
  color?: Rgba;
  horizontalAlign: "left" | "center" | "right";
  verticalAlign: "top" | "center" | "bottom";
  // Figma's TextNode.textAutoResize. Controls which axes hug the rendered
  // text. Used by generators to decide AutomaticSize.Y (paragraphs that
  // wrap) vs fixed dimensions (single-line labels with explicit size).
  textAutoResize?: "none" | "height" | "width-and-height" | "truncate";
};

export type LayoutSizing = "fixed" | "hug" | "fill";

export type LayoutValue = {
  direction: LayoutDirection;
  itemSpacing: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  primaryAlign: LayoutAlign;
  counterAlign: LayoutAlign;
};

export type ScrollAxis = "x" | "y" | "xy";
export type ScrollbarAxis = "x" | "y";

export type ScrollValue = {
  axis?: ScrollAxis;
  scrollbar?: "default" | "hidden" | "custom" | "thin";
  thickness?: number;
};

export type ScrollbarValue = {
  role: "track" | "thumb";
  axis?: ScrollbarAxis;
};

export type AssetRef = {
  key: string;
  nodeId: string;
  nodeName: string;
  fileName: string;
  asphaltPath: string;
  reason: "image-fill" | "vector" | "unsupported-visual";
};

export type ExportedAssetFile = {
  key: string;
  fileName: string;
  path: string;
  bytes: number[];
};

export type ConversionWarning = {
  nodeId?: string;
  nodeName?: string;
  message: string;
};

export type UiNode = {
  id: string;
  name: string;
  rawName: string;
  figmaType: string;
  kind: UiNodeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  visible: boolean;
  opacity: number;
  rotation: number;
  fills: SolidPaintValue[];
  gradients: GradientPaintValue[];
  strokes: SolidPaintValue[];
  strokeWeight?: number;
  // Figma stroke alignment. Roblox UIStroke always draws outward, so generators
  // inset the element for `inside`/`center` strokes to keep the rendered size
  // matching Figma (see strokeInsetPx).
  strokeAlign?: "inside" | "outside" | "center";
  cornerRadius?: number;
  clipsContent?: boolean;
  constraints?: ConstraintValue;
  anchorOverride?: { x: number; y: number };
  // Auto-layout sizing modes from Figma. `hug` → wrap content, `fill` → expand
  // to parent slot, `fixed` → use the bound size. Mapped to Roblox
  // `AutomaticSize` in generators.
  sizingHorizontal?: LayoutSizing;
  sizingVertical?: LayoutSizing;
  animation?: AnimationSpec;
  pressedState?: PressedStateValue;
  interactions: UiInteraction[];
  scroll?: ScrollValue;
  scrollbar?: ScrollbarValue;
  layout?: LayoutValue;
  text?: TextValue;
  assetKey?: string;
  children: UiNode[];
};

export type UiDocument = {
  name: string;
  width: number;
  height: number;
  nodes: UiNode[];
  assets: AssetRef[];
  warnings: ConversionWarning[];
};

export type ExportSettings = {
  target: "vide" | "react-roblox";
  includeScreenGui: boolean;
  includeStory: boolean;
  // When true, the module returns `{ render = <Component>, mobileOnly = true }`
  // instead of the bare component — for game frameworks that gate UI by device.
  mobileOnly: boolean;
  // Adds `ignoreGuiInset = <true|false>` to that return table (frameworks read
  // it to set up the ScreenGui they mount into). `"off"` omits the field. Any
  // non-`"off"` value also switches the return to the `{ render = … }` table.
  ignoreGuiInset: "off" | "true" | "false";
  rootName: string;
  sizingMode: "offset" | "scale";
  rootSizing: "fill" | "design";
  useFigmaConstraints: boolean;
  aspectRatioMode: "none" | "images" | "all";
  includeSizeConstraints: boolean;
  minSizeScale: number;
  maxSizeScale: number;
  textScaling: boolean;
  minTextSize: number;
  maxTextScale: number;
  includeGradients: boolean;
  includeLayout: boolean;
  includePadding: boolean;
  assetProvider: "placeholder" | "asphalt";
  exportAssetFiles: boolean;
  asphaltCreatorType: "user" | "group";
  asphaltCreatorId: number;
  asphaltAssetsPath: string;
  asphaltOutputPath: string;
  asphaltRequirePath: string;
  asphaltCodegenStyle: "flat" | "nested";
  asphaltStripExtensions: boolean;
  asphaltContent: boolean;
  asphaltBleed: boolean;
  animationProvider: "none" | "ripple";
  animateButtons: boolean;
  animateTaggedNodes: boolean;
  autoCenterAnchorForAnimated: boolean;
  autoScaleToDesign: boolean;
  hoverScale: number;
  pressScale: number;
  enterScale: number;
  hoverTintAmount: number;
  pressTintAmount: number;
  videRequirePath: string;
  // Module path to the shared Vide UI helpers (attachAutoScale, onActivated,
  // customScrollbar, animation math, …). Generated screens require this instead
  // of inlining the helpers, so the same functions aren't duplicated everywhere.
  videUtilRequirePath: string;
  reactRequirePath: string;
  reactRobloxRequirePath: string;
  storyRequirePath: string;
  rippleRequirePath: string;
  videRippleRequirePath: string;
};

export type ExportResult = {
  code: string;
  storyCode?: string;
  storyFileName?: string;
  asphaltToml?: string;
  asphaltFileName?: string;
  asphaltReadme?: string;
  assetFiles?: ExportedAssetFile[];
  ir: UiDocument;
  warnings: ConversionWarning[];
};
