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

// Figma gradient → Roblox UIGradient. `linear` → GradientType.Linear,
// `radial` → Elliptical (both fit the box at Scale 1), `angular` → Conical,
// `diamond` → approximated as Elliptical (no Roblox equivalent).
export type GradientPaintValue = {
  type: "linear" | "radial" | "angular" | "diamond";
  stops: GradientStopValue[];
  // Degrees, clockwise. Linear: direction of the gradient line. Radial /
  // angular: orientation of the ellipse / start of the sweep.
  rotation: number;
  // Gradient centre in layer-normalized space (0..1). Radial/angular/diamond only.
  center?: { x: number; y: number };
  // Radial/diamond: UIGradient.Scale (1 = ellipse fitting the box).
  scale?: number;
};

// Figma DROP_SHADOW / INNER_SHADOW → Roblox UIShadow (design px).
export type ShadowValue = {
  inset: boolean;
  color: Rgba;
  offsetX: number;
  offsetY: number;
  blur: number;
  spread: number;
  // Figma `showShadowBehindNode` → UIShadow.ShowBehindParent.
  showBehind: boolean;
};

// Per-corner radii (design px) when Figma corners differ.
export type CornerRadiiValue = {
  topLeft: number;
  topRight: number;
  bottomRight: number;
  bottomLeft: number;
};

export type FigmaConstraintValue = "min" | "center" | "max" | "stretch" | "scale";

export type ConstraintValue = {
  horizontal: FigmaConstraintValue;
  vertical: FigmaConstraintValue;
};

// Scale/fade effects for hover/press, plus movement effects that only make
// sense for enter/leave (`slide-*` = move + fade, `spin` = rotate + fade).
export type AnimationEffect =
  | "grow"
  | "shrink"
  | "pop"
  | "fade"
  | "none"
  | "slide-up"
  | "slide-down"
  | "slide-left"
  | "slide-right"
  | "spin";
export type TintEffect = "lighten" | "darken";
// Continuous loops while mounted (`@idle:*`). Several can be combined.
export type IdleEffect = "pulse" | "float" | "spin" | "shake" | "wiggle";

// A literal value written in a tag's brackets: `tilt[-50]`, `grow[110%]`,
// `slide-up[120px]`, `float[12px,3s]`. `unit` is "" when none was written —
// each effect then picks its natural unit (degrees for tilt, a factor or a
// percent for scale, design px for distances, …). See motion.ts resolvers.
export type Measure = {
  value: number;
  unit: "" | "%" | "px" | "deg" | "x";
};

export type AnimationParam = {
  amount?: Measure;
  // Seconds, from an `s` value (`float[12px,3s]`): loop period for idle effects.
  period?: number;
};

// Param keys: "hover" | "press" | "enter" | "leave" (scale / slide / spin
// amount), "hoverTint" | "pressTint", "hoverTilt" | "pressTilt", and
// "idle:<kind>" for idle loops.
export type AnimationParams = Partial<Record<string, AnimationParam>>;

// Each trigger (hover/press/enter) can independently set a scale effect AND a
// tint effect AND (hover/press) a tilt, so users can combine them
// (e.g. `@hover:grow @hover:lighten @hover:tilt`).
export type AnimationSpec = {
  params?: AnimationParams;
  hover?: AnimationEffect;
  hoverTint?: TintEffect;
  hoverTilt?: boolean;
  press?: AnimationEffect;
  pressTint?: TintEffect;
  pressTilt?: boolean;
  enter?: AnimationEffect;
  enterTint?: TintEffect;
  // Exit animation, played when the node is hidden by an interaction (tab
  // switch, `@hide`/`@toggle`). Only meaningful on hideable nodes; the
  // generators animate it via a presence spring instead of snapping Visible.
  leave?: AnimationEffect;
  idle?: IdleEffect[];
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
  // Figma `layoutWrap: "WRAP"` → UIListLayout.Wraps.
  wrap?: boolean;
  // Spacing between wrapped lines (Figma counterAxisSpacing).
  counterSpacing?: number;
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
  // matching Figma — emitted as UIStroke.BorderStrokePosition (Inner/Center/Outer).
  strokeAlign?: "inside" | "outside" | "center";
  cornerRadius?: number;
  // Set instead of `cornerRadius` when the four Figma corners differ.
  cornerRadii?: CornerRadiiValue;
  shadows?: ShadowValue[];
  clipsContent?: boolean;
  constraints?: ConstraintValue;
  anchorOverride?: { x: number; y: number };
  // Auto-layout sizing modes from Figma. `hug` → wrap content, `fill` → expand
  // to parent slot, `fixed` → use the bound size. Mapped to Roblox
  // `AutomaticSize` in generators.
  sizingHorizontal?: LayoutSizing;
  sizingVertical?: LayoutSizing;
  animation?: AnimationSpec;
  // `@static`: opt this node (and its subtree) out of animations cascading from
  // ancestors — no inherited fade/tint, and a counter-UIScale cancels the
  // ancestors' scale so it keeps its size.
  animationStatic?: boolean;
  // `@stagger` on a container: children's mount (`@enter`) animations start one
  // after another. Extract resolves it into each child's `enterDelay`.
  stagger?: { delay: number; effect?: AnimationEffect; param?: AnimationParam };
  // Seconds to wait before this node's mount (`@enter`) animation starts.
  enterDelay?: number;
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
  // Instance `Name` style. `"pascal"` (default) turns `leave button` into
  // `LeaveButton`; `"original"` keeps the Figma layer name (tags stripped).
  // Applied to the IR in main.ts (`applyInstanceNameStyle`) before generation.
  instanceNameStyle: "pascal" | "original";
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
  // Design px a `slide-*` enter/leave travels.
  slideDistance: number;
  // Degrees for `@hover:tilt` / `@press:tilt`.
  tiltAngle: number;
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
  // Vide target: the shared helper module generated screens require
  // (settings.videUtilRequirePath). Shipped with every export so the helpers
  // always match what the generator emits.
  videUtilCode?: string;
  videUtilFileName?: string;
  ir: UiDocument;
  warnings: ConversionWarning[];
};
