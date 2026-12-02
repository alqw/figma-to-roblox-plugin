# Figma to Roblox Vide: Detailed Tutorial

This plugin converts selected Figma UI into a pure Roblox Luau module for Vide or React Luau. The Roblox game side does not use TypeScript or roblox-ts. It works best when the Figma design is built as Roblox-friendly UI: simple Frames, Text layers, Auto Layout, clear layer names, and only the visual effects that Roblox UI can reasonably reproduce.

## 1. Install The Plugin

Run this in the project folder:

```bash
npm install
npm run build
```

In Figma:

1. Open any Figma file.
2. Go to `Plugins -> Development -> Import plugin from manifest...`. Use the **Plugins** menu, not **Widgets**.
3. Select `manifest.json` from this folder.
4. Run the plugin from `Plugins -> Development -> Figma to Roblox Vide`.

When you change plugin code, rebuild:

```bash
npm run build
```

Then restart the plugin in Figma.

The npm commands are only for building the Figma plugin. Put the generated `.luau` modules into your Rojo + Wally + Luau Roblox project.

## 2. How To Design In Figma

Main rule: build your UI with Frames. Do not use Group as your main container.

Good layer structure:

```txt
Screen / Shop
  Header
    Title
    Button / Close
      Label
  Content
    Scroll / Items
      Card / Sword
        Icon / Sword
        Name
        Price
        Button / Buy
          Label
  Footer
    Button / Back
      Label
```

Use:

- `Frame` for screens, panels, cards, buttons, and containers.
- `Text` for text.
- `Auto Layout` for vertical and horizontal lists.
- `Rectangle` is supported, but Frame is usually better for UI.
- Separate layers for icons and images.

Avoid at first:

- `Group` as a container.
- complex masks;
- blur and shadows when you need exact fidelity;
- complex vector shapes;
- blend modes;
- deeply complex component variants.

## 3. Minimal Test Screen

Create this in Figma:

```txt
Screen / MainMenu
  Panel @enter:pop
    Title @enter:fade
    ButtonList
      Button / Play @hover:grow @press:shrink
        Label
      Button / Shop
        Label
      Button / Settings
        Label
```

Recommended setup:

- `Screen / MainMenu`: Frame, for example `1280 x 720`.
- `Panel`: Frame with fill color and corner radius.
- `ButtonList`: Frame with vertical Auto Layout.
- `Button / Play`: Frame whose name contains `Button`.
- `Label`: Text layer inside the button.

Select `Screen / MainMenu`, run the plugin, and click `Export selected`.

## 4. Choose A Framework: Vide Or React Luau

The `Framework` section has this field:

```txt
Framework: Vide / React Luau
```

Choose `Vide` if your UI project already uses Vide and you want output like:

```luau
local vide = require("@pkg/Vide")
local create = vide.create
```

Choose `React Luau` if your project uses React Luau / ReactRoblox. The plugin will generate:

```luau
local React = require("@pkg/React")
local ReactRoblox = require("@pkg/ReactRoblox")
local e = React.createElement
```

React Luau export returns a table:

```luau
return {
    Component = App,
    mount = mount,
}
```

Mount it directly:

```luau
local GeneratedUi = require(path.to.GeneratedUi)
local root = GeneratedUi.mount(player.PlayerGui)
```

Or compose it inside your own React tree:

```luau
local React = require("@pkg/React")
local GeneratedUi = require(path.to.GeneratedUi)

return React.createElement(GeneratedUi.Component)
```

If your packages are not in `ReplicatedStorage.Packages`, change these fields:

```txt
Vide require path
React Luau require path
ReactRoblox require path
```

### Module return table (mobileOnly / ignoreGuiInset)

By default the Vide module returns the component directly — `return App` (React always returns `return { Component = App, mount = mount }`). Two `Framework`-section options add metadata your game framework reads, switching Vide to a `{ render = App, … }` table:

- **Mobile-only module** (checkbox) → adds `mobileOnly = true`.
- **ignoreGuiInset (return field)** (select: *Don't add* / *false* / *true*) → adds `ignoreGuiInset = false|true`. It's a select, not a checkbox, because the field has three states (omit / explicit `false` / explicit `true`).

```luau
-- Vide, ignoreGuiInset = false
return {
    render = App,
    ignoreGuiInset = false,
}

-- Vide, both
return {
    render = App,
    mobileOnly = true,
    ignoreGuiInset = true,
}

-- React (the { Component, mount } table just gains the fields)
return {
    Component = App,
    mount = mount,
    mobileOnly = true,
    ignoreGuiInset = false,
}
```

## 5. Story preview (Flipbook / Storyteller / Hoarcekat)

In the `Framework` section enable:

```txt
Generate .story.luau (Flipbook): on
```

After exporting, the plugin creates a second file:

```txt
App.story.luau
```

The story file is **self-contained**: it embeds a full copy of the UI generated **without a `ScreenGui`** (as a plain Frame — a storybook preview pane can't host a `ScreenGui`), plus a thin `return function(target) ... end` wrapper. No `require(script.Parent.App)` — drop it anywhere in your Rojo tree. Because of this, the **main module has no `if props.storyMode` branch** — it's generated once and stays clean.

The `function(target) -> cleanup` shape is the common Roblox storybook convention (Flipbook, Storyteller, Hoarcekat). All of those plugins scan ModuleScripts whose name contains `.story`.

For **Vide**:

```luau
return function(target: Instance)
    return vide.mount(function()
        return App()
    end, target)
end
```

`vide.mount` opens a reactive scope, parents the UI to `target`, and returns a destroy function. The storybook calls it on unmount and Vide cleans up all effects / spring subscriptions.

For **React Luau**:

```luau
return function(target: Instance)
    local root = ReactRoblox.createRoot(target)
    root:render(React.createElement(App))
    return function()
        root:unmount()
    end
end
```

The story's UI is generated without a `ScreenGui`, so the storybook renders it directly inside its own preview frame.

## 6. Layer Naming Rules

The plugin infers Roblox classes from Figma layer names.

```txt
Button / Play
Btn / Buy
CTA / Claim
```

Becomes `TextButton`.

```txt
ImageButton / Close
IconButton / Settings
Image-btn / Avatar
Icon-btn / Menu
```

Becomes `ImageButton`.

```txt
Scroll / Items
Scrolling / Inventory
ScrollFrame / Rewards
ScrollingFrame / ShopList
```

Becomes `ScrollingFrame`.

The keyword can be a separate word (`Leave Button`, `leave_btn`, `Button / Play`) **or the last word of a camelCase/PascalCase name**:

```txt
LeaveButton        → TextButton
PlayBtn            → TextButton
ShopImageButton    → ImageButton
ItemsScrollFrame   → ScrollingFrame
```

Inside camelCase only the **last** word counts, so `ButtonLabel`, `ButtonIcon`, `ButtonContainer` (parts of a button) don't become buttons. Layers tagged `@pressed` never become buttons either — they would steal the press from their own button.

Normal Frames become `Frame`, Text layers become `TextLabel`, and image/vector layers become `ImageLabel`.

### Instance names: PascalCase by default

The Roblox `Name` of every instance is converted to **PascalCase** (`Framework -> Instance names`): `leave button` → `LeaveButton`, `Button / Primary` → `ButtonPrimary`, `shop_item-2` → `ShopItem2`, `HUD bar` → `HUDBar`. Tags are stripped first. Pick `Keep Figma layer names` to emit names exactly as in Figma. Image asset keys / PNG file names always keep the original layer name.

## 7. Sizing

The plugin has a `Sizing` section.

Recommended settings:

```txt
Sizing: Percent scale
Root frame: Fill parent
Use Figma anchors: on
Auto-scale to design resolution: on
```

Meaning:

- `Percent scale` generates `UDim2.fromScale(...)`.
- `Pixel offset` generates `UDim2.fromOffset(...)`.
- `Fill parent` makes the root frame `UDim2.fromScale(1, 1)` and centers its `AnchorPoint` at `(0.5, 0.5)` so any `UIAspectRatioConstraint` letterboxing is symmetric.
- `Use Figma anchors` attempts to preserve Figma constraints as Roblox `AnchorPoint`.
- `Auto-scale to design resolution` is the key flag for responsive UI. Two actions are attached to the root frame:
  - `attachAutoScale(designWidth, designHeight, screenScale)` watches `AbsoluteSize` and feeds a `screenScale` source. Used reactively for `UITextSizeConstraint.MinTextSize/MaxTextSize` (`function() return X * screenScale() end` / `screenScale:map(...)`).
  - `attachPixelAutoScale(designWidth)` walks the descendants, remembers each `UIStroke`'s design `Thickness` and each `UICorner`'s design `CornerRadius`, and rescales them as `original × (root.AbsoluteSize.X / designWidth)` whenever the root frame's `AbsoluteSize` changes. Strokes and corners added later (via `DescendantAdded`) are picked up automatically. Works both **under a ScreenGui** (root.AbsSize ≈ viewport with `UIAspectRatioConstraint` letterboxing) and **inside a storybook preview pane** (root.AbsSize = preview frame).
- `UICorner.CornerRadius` and `UIStroke.Thickness` are emitted as **design pixels** (`UDim.new(0, 20)`, `Thickness = 20`); the runtime walker rescales them to the actual container.
- `UIListLayout.Padding`, `UIPadding.Padding*` are emitted as **Scale UDim** (`UDim.new(0.04, 0)` and so on) — Roblox evaluates `Scale × parent.AbsoluteSize.<axis>` natively, no reactivity needed.
- `UICorner.CornerRadius` is **fixed pixels** from the design (`UDim.new(0, 20)`) — exactly as in Figma.
- On the design viewport (e.g. 1920×1080) scale = 1; on 1280×720 scale ≈ 0.667; on 4K scale = 2.0. UI scales proportionally without double-scaling against `UDim2.fromScale`.

For most game UI start with `Percent scale` + `Auto-scale to design resolution`.

### Auto Layout: Hug contents → AutomaticSize

The plugin reads Figma's per-frame **`layoutSizingHorizontal` / `layoutSizingVertical`** properties (`Hug contents`, `Fill container`, `Fixed`). When an axis is `Hug`, the matching `Enum.AutomaticSize` is emitted:

| Figma Resizing | Roblox emit |
| --- | --- |
| W: Hug + H: Hug | `AutomaticSize = Enum.AutomaticSize.XY` |
| H: Hug | `AutomaticSize = Enum.AutomaticSize.Y` |
| W: Hug | `AutomaticSize = Enum.AutomaticSize.X` |
| Fixed / Fill | no `AutomaticSize` |

With `AutomaticSize.Y` the container's height = sum of children + `UIPadding.PaddingTop/Bottom` + `UIListLayout.Padding × (n − 1)`. No overflow and no empty slack — paddings inside Auto Layout are read and reapplied exactly like in Figma.

## 8. Constraints

The `Constraints & text` section can generate:

- `UIAspectRatioConstraint`
- `UISizeConstraint`
- min/max scale values

Recommended starting point:

```txt
Aspect ratio: All nodes
UISizeConstraint: off
```

`All nodes` is the default. On the root frame this preserves the design aspect ratio on any device (ultrawide / mobile letterboxes symmetrically instead of stretching). On children it keeps card/button proportions from the design.

If you have dynamic lists where content changes at runtime, switch to `Images only` — `All nodes` can fight auto-resizing layouts.

Enable `UISizeConstraint` if your UI becomes too small or too large on different screens — it's a pixel floor/ceiling on size.

## 9. Text

### Fonts

The plugin reads the Figma font and sets it via `FontFace` — with weight (Thin…Heavy) and italic:

```luau
FontFace = Font.new("rbxasset://fonts/families/FredokaOne.json", Enum.FontWeight.Regular, Enum.FontStyle.Normal),
```

All built-in Roblox fonts are supported: Montserrat, Roboto, Roboto Condensed/Mono, Nunito, Oswald, Ubuntu, Fredoka One, Luckiest Guy, Bangers, Source Sans Pro, Builder Sans, Arimo, Merriweather, Titillium Web, Josefin Sans, Press Start 2P and more. A font Roblox doesn't ship (e.g. Inter) falls back to **Gotham** with a warning. Mixed-font text uses the font of its first character.

### Text size

Figma's "font size" is the glyph (em) size; Roblox `TextSize` is the **full line height**. So the plugin converts per font: Figma 48px Fredoka One → `TextSize ≈ 58`. With `Auto-scale to design resolution` on (default) the size is exact and scales with the screen:

```luau
TextSize = function() return 58.08 * screenScale() end,
```

`TextScaled + UITextSizeConstraint` are only used with auto-scale off: `TextScaled` fits text to the box height and would make it smaller than in Figma.

### Line height

- **Single-line text** (buttons, scores, titles): use **100%** — the plugin centers the line in its box the way Figma does.
- **Multi-line text**: at least the font's natural line — about 120–125% for most fonts (Fredoka One 121%, Montserrat 122%, Roboto 118%, Nunito 137%, Oswald 149%). Roblox can't pack lines tighter; going lower shows a warning. `Auto` works too.

## 10. Layout section (UIListLayout, UIPadding, UIGradient)

The plugin can generate:

- `UICorner`
- `UIStroke`
- `UIGradient`
- `UIListLayout`
- `UIPadding`
- `UIAspectRatioConstraint`
- `UISizeConstraint`
- `UITextSizeConstraint`
- `UIScale`

Figma Auto Layout maps to Roblox `UIListLayout` and `UIPadding`.

Example:

```txt
ButtonList
  Button / Play
  Button / Shop
  Button / Settings
```

If `ButtonList` uses vertical Auto Layout, Roblox gets a `UIListLayout` with `FillDirection = Vertical`.

### New Roblox UI features (converted automatically)

| In Figma | In Roblox |
| --- | --- |
| Drop shadow / Inner shadow | `UIShadow` (`Offset`, `BlurRadius`, `Spread`, `Inset`); on text — a glyph shadow (`Mode = Text`) |
| Different corner radii | `UICorner` with `TopLeftRadius` / `TopRightRadius` / `BottomRightRadius` / `BottomLeftRadius` |
| Radial gradient | `UIGradient` with `Type = Elliptical` (+ `Offset` and `Scale` from the gradient handles) |
| Angular gradient | `UIGradient` with `Type = Conical` (check the start angle in Studio) |
| Diamond gradient | approximated as `Elliptical` (no exact equivalent) |
| Stroke Inside / Center / Outside | `UIStroke.BorderStrokePosition = Inner / Center / Outer` — the element keeps its size |
| Auto Layout → Wrap | `UIListLayout.Wraps = true` |
| Auto Layout → Space between | `HorizontalFlex` / `VerticalFlex = SpaceBetween` |
| Child with "Fill container" | `UIFlexItem` (`FlexMode = Fill`; cross axis → `ItemLineAlignment = Stretch`) |

Good to know:

- With auto-scale, shadow offset/blur/spread use Scale units, so shadows scale with the element.
- A shadow on a layer **without fill or stroke** isn't converted: Figma shadows its children there, while `UIShadow` would shadow the empty box. Put the shadow on a filled layer. Images/vectors already have the shadow baked into their PNG.
- Layer blur / Background blur don't exist in Roblox UI yet — you'll get a warning.
- Wrapped layouts use one `Padding` for items and lines in Roblox — if Figma's differ, you'll get a warning.
- Buttons get `ApplyStrokeMode = Border` so the stroke follows the frame, not the empty `TextButton` text.

## 11. Animations

In the `Animations` section choose:

```txt
Provider: Ripple
Animate buttons: on
Use @hover tags: on
Center AnchorPoint on animated: on
Hover tint: 0.15
Press tint: 0.2
```

The `Center AnchorPoint on animated` option sets `AnchorPoint = (0.5, 0.5)` on every animated node, so `UIScale` grows from the center instead of from the top-left corner.

`Hover tint` / `Press tint` set the strength of color shifts (0.15 = 15 % toward white/black). Applied to `@hover:lighten/darken` and `@press:lighten/darken`.

Buttons are animated automatically. For manual control, add tags to Figma layer names:

```txt
Button / Play @hover:grow @press:shrink
Button / Shop @animate @press:darken
Button / Settings @hover:grow @hover:lighten @press:shrink @press:darken
Panel @enter:pop
Title @enter:fade
Icon / Gem @animate
```

Effects come in **two independent channels** that can combine on a single node:

**Scale effects (via UIScale):**

| Tag | Effect |
| --- | --- |
| `@hover:grow` | scale up on hover |
| `@hover:shrink` | scale down on hover |
| `@press:grow` | scale up on press |
| `@press:shrink` | scale down on press |
| `@enter:pop` | pop in on mount |
| `@enter:fade` | fade in on mount |
| `@leave:fade` | fade out when hidden |
| `@leave:pop` / `@leave:shrink` / `@leave:grow` | scale out (burst / collapse) when hidden |
| `@animate` | shorthand for `@hover:grow + @press:shrink` |

**Color effects (BackgroundColor3):**

| Tag | Effect |
| --- | --- |
| `@hover:lighten` | brighten on hover (toward white) |
| `@hover:darken` | darken on hover |
| `@press:lighten` | brighten on press |
| `@press:darken` | darken on press |

Aliases: `lighter`, `brighten` = `lighten`; `darker`, `dim` = `darken`.

Combinations run side-by-side on the same frame. For example `Button / Play @hover:grow @hover:lighten @press:shrink @press:darken` spawns four parallel Ripple springs: scale-spring and tint-spring with separate hover/press goals each. For color-only feedback (no scale), use just the tint tags: `Button / Quiet @press:darken`.

Tints recolor not just the background but the text and images inside the button too (see "Parent animations" below).

**Tilt (Rotation):**

| Tag | Effect |
| --- | --- |
| `@hover:tilt` | tilt a few degrees on hover |
| `@press:tilt` | tilt while pressed (the other way) |

The angle is the `Tilt °` setting (default 6). Combines with scale and tint: `PlayButton @hover:grow @hover:tilt`.

**Movement on enter/leave:**

| Tag | Effect |
| --- | --- |
| `@enter:slide-up` | slides up from below + fades in |
| `@enter:slide-down` / `slide-left` / `slide-right` | same from another side |
| `@enter:spin` | spins in + fades in |
| `@leave:slide-up` / `slide-down` / `slide-left` / `slide-right` | slides out that way + fades out |
| `@leave:spin` | spins out + fades out |

Distance is the `Slide px` setting (default 40 design px). Slides move `Position`, so inside Auto Layout (where the layout owns the position) they only fade.

### Exact values: `effect[value]`

Any effect can take a value right in the tag, in square (or round) brackets — it overrides the plugin settings:

```txt
PlayButton @hover:tilt[-50] @press:tilt[15]
Card @hover:grow[110%] @press:shrink[90%] @hover:lighten[30%]
Panel @enter:slide-up[100%] @leave:slide-left[120px]
Coin @idle:pulse[10%,2s] @idle:float[12px,3s]
```

Units: `%`, `px`, `x` (factor), `deg` / `°`, `s` / `ms` (idle period). A bare number uses the effect's natural unit. Add a period after a comma.

| Effect | Value |
| --- | --- |
| `tilt[-50]` | degrees: `+` clockwise, `−` counter-clockwise |
| `grow[110%]`, `shrink[90%]` | scale: `110%`, `1.1`, `1.1x` and `110` all mean the same |
| `@enter:pop[70%]` | the scale it enters from (`@leave:shrink[50%]` — the scale it leaves to) |
| `lighten[30%]`, `darken[0.2]` | tint strength |
| `slide-up[120px]` | distance in px; `[100%]` = its own height (width for left/right) |
| `spin[360]` | how many degrees to spin; negative turns the other way |
| `@idle:pulse[10%,2s]` | amplitude and period |
| `@idle:float[12px,3s]` | px or % of own height, period |
| `@idle:shake[8px]` | px or % of own width |
| `@idle:wiggle[15,1.5s]` | degrees and period |
| `@idle:spin[-45]` | degrees per second (negative = counter-clockwise); `[2s]` = one turn per 2 s |
| `@stagger:pop[80%]` | the children's effect with its value |

### Idle loops (`@idle`)

Run continuously while the element is mounted. Combinable: `Coin @idle:pulse @idle:float`.

| Tag | Effect |
| --- | --- |
| `@idle:pulse` | gently breathes in scale (±5%) |
| `@idle:float` | bobs up and down |
| `@idle:spin` | rotates continuously (one turn per 4 s) |
| `@idle:wiggle` | a short rotation wiggle every 2.4 s — grabs attention |
| `@idle:shake` | a short sideways shake every 2.4 s |

All idle loops on a screen share one clock (`useClock`), so they're cheap.

### Parent animations and `@static`

A parent's animation now applies to its **whole subtree**:

- `@enter:fade` / `@leave:fade` on a panel fades its content too (text, images, strokes, shadows), not just its background;
- `@hover:lighten` / `@press:darken` on a button recolors its label and icon;
- scale effects (`pop`, `grow`, `shrink`) already scale everything inside.

To exclude a child, tag it **`@static`** (or `@noanim`). It and its children keep their opacity and color and keep their size (a counter-`UIScale`) while the parent animates. It still moves with the parent.

```txt
Reward Card @enter:pop @enter:fade
  Title
  Icon
  New Badge @static     ← doesn't fade or pop with the card
```

### Staggered entrance (`@stagger`)

Put `@stagger` on a container and its children enter one after another:

```txt
Items @stagger              ← children without their own @enter get fade, 0.06 s apart
Items @stagger:pop          ← another effect
Items @stagger:0.1          ← another step
Items @stagger:slide-up @stagger:0.1
```

A child's own `@enter` wins; `@stagger` only adds the delay. `@static` children are skipped.

The order: in a free-layout container, **top-down as the layers panel lists it** (the top layer goes first); in an Auto Layout container, layout order (the first item on screen goes first). The delay only applies to the container's **direct children**. On children with `@leave` only the show is delayed (on mount and on every re-show through `visible`); exits all start at once.

> Elements with only `@enter` (no hover/press) no longer get `Active = true` and an empty `GuiState` handler — they don't swallow clicks.

### Exit animations (`@leave`)

`@enter:*` plays once when the element appears. `@leave:*` is its exit counterpart: when an interaction would hide the element (a tab `@panel` switching away, or a `@show`/`@hide`/`@toggle` target) or game code hides the screen through its `visible` prop (see below), the plugin **plays the element out** (fade/pop) and only then hides it, instead of snapping `Visible = false`. A presence spring keeps the node mounted until the exit finishes; re-shows animate too.

```txt
Weapons Panel @panel:weapons @enter:fade @leave:fade
Reward Popup  @hidden:reward @enter:pop  @leave:shrink
```

- Enter and leave are independent — `@enter:pop @leave:fade` is fine.
- `@leave:fade` fades the layer **together with its content** (see "Parent animations and `@static`"); `@leave:pop` / `shrink` / `grow` scale the whole subtree via `UIScale`; `@leave:slide-*` / `spin` move/spin out while fading.
- A `@leave` button keeps its hover/press/tint feedback — the exit only takes over transparency, `Visible` and movement.
- Needs `Animations -> Provider -> Ripple`; with animations off, hiding stays instant.

#### Hiding the whole screen from game code (`visible` prop)

Every `@leave` layer also follows the component's **`visible`** prop, so game code can play all the exits at once (e.g. a HUD that disappears when the player leaves a table). Vide: pass a source (`HudView({ visible = present })`); React: pass a boolean (`visible = false`). It defaults to shown, so existing code keeps working. On a tab/`@show` target both conditions must be true.

To destroy the screen *after* the exit, use Vide's `show`: its component gets a `present` source and may return a destroy delay. `VideUtil.EXIT_DURATION` is how long the exit takes (re-save `VideUtil.luau` after updating the plugin):

```lua
local VideUtil = require("@shared/utils/VideUtil")

local function HudLayer(data: () -> Data, present: () -> boolean)
    local view = HudView({ visible = present })
    -- … bind data onto view …
    return view, VideUtil.EXIT_DURATION
end

vide.show(data, HudLayer)
```

Layers with only `@enter` (no `@leave`) don't animate out — they stay until the screen is destroyed.

### Forcing AnchorPoint

When a layer lives inside **Auto Layout**, Figma hides the Constraints panel, so the plugin cannot read your intended anchor. Use the `@anchor:<position>` tag directly in the layer name:

```txt
Button / Play @hover:grow @press:shrink @anchor:center
Panel @anchor:center
Card @anchor:tl
```

Nine positions are supported:

| Tag | AnchorPoint |
| --- | --- |
| `@anchor:center` / `@anchor:c` | `(0.5, 0.5)` |
| `@anchor:tl` | `(0, 0)` |
| `@anchor:t` / `@anchor:tc` | `(0.5, 0)` |
| `@anchor:tr` | `(1, 0)` |
| `@anchor:l` | `(0, 0.5)` |
| `@anchor:r` | `(1, 0.5)` |
| `@anchor:bl` | `(0, 1)` |
| `@anchor:b` / `@anchor:bc` | `(0.5, 1)` |
| `@anchor:br` | `(1, 1)` |

This tag **overrides** both Figma constraints and the auto-center default for animated nodes. Use it when you need a non-standard anchor (e.g. a panel that opens from a corner).

### Pressed states: a custom look while held

To give a button a separate "held down" look, draw it as a second layer **in the same spot** above the normal one and tag it `@pressed`. While the button is held that layer shows; on release the normal one returns.

```txt
HUD
  SprintButton
  SprintButtonPressed @pressed
```

The driving button is found automatically, in this order:

1. the **parent**, if the `@pressed` layer is nested inside a button;
2. the **sibling with the matching base name** — `SprintButtonPressed` pairs with `SprintButton` (a trailing `Pressed` / `Down` / `Held` / `Active` / `Selected` is stripped to find the base);
3. the **nearest sibling button**.

The transition is set by a modifier:

```txt
SprintButtonPressed @pressed           -- instant swap via Visible (default)
SprintButtonPressed @pressed:instant   -- instant swap (explicit)
SprintButtonPressed @pressed:smooth    -- cross-fade in via a Ripple spring
```

Notes:

- It's a **true swap**: while held, the base fully hides and the overlay shows, so only one is ever visible — including **transparent / semi-transparent buttons**. The base is not hidden via `Visible` (that would drop the press); it stays interactive.
- **Container buttons work**: if the base is a plain `Frame` with children (an icon, a stroked ring, a label…), it is rendered as a `CanvasGroup` and its `GroupTransparency` hides the whole subtree at once while it stays pressable. (A base that is itself a `TextButton`/`ImageButton` with separate visible children can't be grouped — make those single-layer.) Keep the pressed overlay **above** the base in z-order.
- The swap is wired to the button's `GuiState` and **merged into one handler** with its hover/press animation, so it works alongside `@hover` / `@press` and auto-animation.
- The tag is opt-in per layer — nothing else in the design is touched. An unpaired `@pressed` goes to Warnings and stays a normal layer.
- `:smooth` needs Ripple enabled; with `Animations -> Provider -> None` it falls back to instant.

For Vide, the plugin generates `UIScale` and a Ripple spring through Vide bindings:

```luau
local getScale, scaleSpring = useSpring(1, springConfig)

create "UIScale" {
    Scale = function()
        return getScale()
    end,
}
```

Hover and press use Roblox `GuiState`.

For React Luau, the plugin generates `React.useBinding`, `React.useEffect`, `React.Change.GuiState`, and `UIScale`. The animations remain reactive, but in ReactRoblox style.

## 12. Wally Packages For Luau UI

Generated code expects Wally aliases here by default:

```luau
@pkg/Vide
@pkg/React
@pkg/ReactRoblox
@pkg/Ripple
@pkg/VideRipple
```

If your project uses another structure, change these fields in the plugin:

- `Vide require path`
- `React Luau require path`
- `ReactRoblox require path`
- `Ripple require path`
- `Vide Ripple require path`

Example:

```txt
game.ReplicatedStorage.Shared.Packages.Ripple
game.ReplicatedStorage.Shared.Packages.VideRipple
```

For React Luau export, `VideRipple` is not required, but `Ripple` is required when animations are enabled.

## 13. Images And Assets

Image fills, icons, and vector layers become `ImageLabel` or `ImageButton`.

Generated code contains:

```luau
local ASSETS = {
    ["icon_sword"] = "rbxassetid://0",
}
```

What to do:

1. Export the image from Figma as PNG.
2. Upload it to Roblox.
3. Copy the asset id.
4. Replace `rbxassetid://0` with the real id.

Example:

```luau
local ASSETS = {
    ["icon_sword"] = "rbxassetid://1234567890",
}
```

The plugin also has an `Assets` tab and a `Download assets.json` button.

## 14. Full Figma Structure Example

```txt
Screen / Inventory
  Background
  Panel @enter:pop
    Header
      Title @enter:fade
      IconButton / Close @hover:grow @press:shrink
    Tabs
      Button / Weapons
        Label
      Button / Armor
        Label
      Button / Pets
        Label
    Scroll / ItemGrid
      Card / Sword @hover:grow
        Icon / Sword
        Name
        Rarity
        Button / Equip
          Label
      Card / Shield @hover:grow
        Icon / Shield
        Name
        Rarity
        Button / Equip
          Label
```

Recommended plugin settings:

```txt
Sizing:
  Mode: Percent scale
  Root: Fill parent
  Use Figma anchors: on

Constraints & text:
  Aspect ratio: Images only
  UISizeConstraint: off
  TextScaled: on
  Min text: 9
  Max scale: 1.15

Layout:
  UIListLayout: on
  UIPadding: on
  UIGradient: on

Animations:
  Provider: Ripple
  Animate buttons: on
  Use @hover tags: on
```

## 15. Interaction Tags: Tabs, Modals, Toggles

For more complex UI, add interaction tags to Figma layer names. The tags are removed from the final Roblox `Name`, but the generated code uses them to create client-side state.

### Tabs

Use `@tab:<id>` on clickable tab buttons and `@panel:<id>` on the content panels.

```txt
Shop Window
  Tabs
    Button / Weapons @tab:weapons @default
    Button / Armor @tab:armor
    Button / Pets @tab:pets
  Content
    Weapons Panel @panel:weapons
    Armor Panel @panel:armor
    Pets Panel @panel:pets
```

The generated code creates state for the selected tab. Clicking `Button / Armor` makes `Armor Panel` visible and hides the other tab panels.

For multiple independent tab groups, add the group name:

```txt
Button / Daily @tab:shop:daily
Button / Premium @tab:shop:premium
Daily Panel @panel:shop:daily
Premium Panel @panel:shop:premium
```

### Open, Close, Toggle

Use this for modals, dropdowns, sidebars, inventory panels, and settings windows.

```txt
HUD
  Button / Settings @show:settings
  Button / Inventory @toggle:inventory
  Settings Modal @hidden:settings
    Button / Close @hide:settings
  Inventory Panel @visible:inventory:false
```

Tags:

- `@show:name` sets the target visible.
- `@hide:name` sets the target hidden.
- `@toggle:name` switches the target.
- `@hidden:name` marks a target as hidden by default.
- `@visible:name:false` also marks a target as hidden by default.
- `@visible:name:true` marks a target as visible by default.

Any layer with `@tab`, `@show`, `@hide`, or `@toggle` becomes a Roblox button automatically.

## 16. Custom Scrollbar Design

Use `@scroll:x`, `@scroll:y`, or `@scroll:xy` to force a scroll direction.

```txt
Scroll / Items @scroll:y
Scroll / Categories @scroll:x
Scroll / FreePan @scroll:xy
```

For simple native scrollbar settings:

```txt
Scroll / Items @scroll:y @scrollbar:hidden
Scroll / Items @scroll:y @scrollbar:thin
Scroll / Items @scroll:y @scrollthickness:10
```

For a custom visual scrollbar, draw the track and thumb directly in Figma as children of the scroll frame:

```txt
Scroll / Items @scroll:y
  Item List
    Card / Sword
    Card / Shield
  Scrollbar Track @scrollbar:y
    Scrollbar Thumb @scrollthumb
```

Rules:

- `@scrollbar:y` marks a vertical custom scrollbar track.
- `@scrollbar:x` marks a horizontal custom scrollbar track.
- `@scrollthumb` marks the moving thumb.
- If no child has `@scrollthumb`, the first child of the track is used as the thumb.
- The generated code hides the native Roblox scrollbar and syncs your custom thumb with the real `ScrollingFrame`.

For horizontal:

```txt
Scroll / Categories @scroll:x
  Category Buttons
  Scrollbar Track @scrollbar:x
    Scrollbar Thumb @scrollthumb
```

## 17. Troubleshooting

### Manifest Error About `containsWidget`

`Manifest error: Expected "manifest.containsWidget" to have type true but got undefined instead` means the manifest was imported through the **Widgets** menu. `containsWidget` belongs to widget manifests only, and this project is a plugin. Import it through `Plugins -> Development -> Import plugin from manifest...`.

### The Plugin Exports The Wrong Thing

Make sure you selected the root Frame, such as `Screen / MainMenu`, not a single text layer or button.

### A Button Became A Frame

Add `Button`, `Btn`, `CTA`, `Click`, or `Press` to the layer name — as a separate word or the last camelCase word.

```txt
Button / Play
LeaveButton
PlayBtn
```

### `attempt to call a nil value (useClock / idleWave)` or all corners became equal

Update `VideUtil.luau`: after a Vide export it's in the **VideUtil** tab (the `VideUtil.luau` button at the bottom). Save it at your `VideUtil (shared helpers)` path (default `src/shared/utils/VideUtil.luau`). The new file is backward compatible with older screens; it adds `useClock`/`idleWave`, a delay for `startAnimation`, and per-corner radius scaling.

### A List Is Laid Out Incorrectly

Enable Auto Layout on the parent Frame in Figma.

### The Image Is Empty In Roblox

If `Assets -> Provider` is `Manual ids`, replace `rbxassetid://0` with a real Roblox asset id.

If `Assets -> Provider` is `Asphalt`, check that:

- the PNG files are inside the configured `PNG folder`;
- `[creator].id` is set in `asphalt.toml`;
- you ran `asphalt sync --target studio` or `asphalt sync`;
- `Assets require path` points to the generated Asphalt module in Roblox.

### Animations Do Not Work

Check that these packages exist:

```luau
@pkg/Ripple
@pkg/VideRipple
```

If they are stored somewhere else, update the require paths in the plugin.

For React Luau export, check:

```luau
@pkg/React
@pkg/ReactRoblox
@pkg/Ripple
```

### A `@pressed` Layer Does Not Appear Or Pair Up

Check the `Warnings` tab — "no paired button nearby" means the plugin found no button to drive the swap. Fix it by nesting the `@pressed` layer inside the button, naming it after the base button with a trailing `Pressed` (`SprintButton` → `SprintButtonPressed`), or keeping at least one button node next to it. The `@pressed` layer itself should be a `Frame`/`Image`, not its own button.

### Story does not appear in storybook

Make sure the ModuleScript has `.story` in its name:

```txt
App.story
```

If you use Rojo or file-based project structure, the file is usually named:

```txt
App.story.luau
```

The story file is self-contained — it does not require a sibling UI module. If the preview is still empty, make sure `Generate .story.luau (Flipbook)` is on and that the story file landed inside the tree your storybook scans (Flipbook / Storyteller / Hoarcekat).

### UI Stretches Too Much

Try:

- enabling `UISizeConstraint`;
- using `Aspect ratio: Images only`;
- checking Figma constraints;
- using `Root frame: Fill parent`.

## 18. Best Workflow

1. Build a simple screen in Figma.
2. Check the layer structure.
3. Select the root Frame.
4. Export with the plugin.
5. Put the `.luau` file into your Roblox project.
6. Sync assets with Asphalt, or replace asset ids if you use manual assets.
7. Test the UI in Roblox Studio.
8. Add complex effects and animations only after the basic export works.

This keeps the workflow predictable and helps you quickly learn which Figma patterns convert well and which ones are better handled manually in Roblox.

## 19. Asphalt Asset Pipeline

Use Asphalt when you want the plugin to export Figma images/icons and let Roblox asset ids be handled by your project tooling.

In the plugin, use:

```txt
Assets:
  Provider: Asphalt
  Export PNG files: on
  Creator: User or Group
  Creator id: your Roblox user/group id
  PNG folder: assets
  Codegen output: src/shared/assets
  Assets require path: @shared/assets
  Codegen style: Flat
  Strip ext: on
  Content ids: on
  Alpha bleed: on
```

After `Export selected`, download:

```txt
App.luau
App.story.luau
asphalt.toml
PNG files
```

Put the files into a file-based Roblox project like this:

```txt
project-root/
  asphalt.toml
  assets/
    icon_sword.png
    avatar.png
  src/
    assets/
      init.luau        # generated by Asphalt after sync
    ui/
      App.luau
      App.story.luau
```

The generated UI module will use:

```luau
local ASSETS = require("@shared/assets")
```

If your Rojo/project structure maps `src/shared/assets` somewhere else, change `Assets require path` before exporting.

Run:

```bash
asphalt sync --target studio
```

Use this first to test assets locally in Roblox Studio. When everything looks right, run:

```bash
asphalt sync
```

This uploads through Roblox Cloud and updates Asphalt's lockfile. Commit `asphalt.toml`, `asphalt.lock.toml`, the source PNG files, and the generated UI modules.
For cloud upload, set an Asphalt API key with Roblox asset read/write permissions.
