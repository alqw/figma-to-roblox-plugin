# Figma to Roblox Vide

MVP Figma plugin that converts selected Figma UI into pure Roblox Luau code for [Vide](https://centau.github.io/vide/) or React Luau. The Roblox game side does not use TypeScript or roblox-ts.

## Setup

```bash
npm install
npm run build
```

In Figma:

1. Open `Plugins -> Development -> Import plugin from manifest...`.
   Use the **Plugins** menu, not **Widgets**: this is a plugin, not a widget.
2. Select `manifest.json` from this folder.
3. Select a frame, component, or layer.
4. Run `Figma to Roblox Vide`.
5. Click `Export selected` and copy or download the generated `.luau`.

The manifest declares `"networkAccess": { "allowedDomains": ["none"] }`: the plugin makes no network requests, and everything it generates stays on your machine.

If Figma shows `Manifest error: Expected "manifest.containsWidget" to have type true but got undefined instead`, the manifest was imported through the **Widgets** menu. `containsWidget` is a widget-only field. Import it again through `Plugins -> Development -> Import plugin from manifest...`.

The npm commands above are only for building the Figma plugin. The generated Roblox modules are plain `.luau` files intended for a Rojo + Wally + Luau project.

Choose `Framework -> Vide` or `Framework -> React Luau` in the plugin before exporting.
The plugin also generates a `.story.luau` preview file (Flipbook / Storyteller / Hoarcekat format) when `Generate .story.luau` is enabled.
After exporting, **UI JSON** downloads the complete `UiDocument` intermediate representation as `<Component>.ui.json`, including nodes, assets and conversion warnings. This preserves the real extracted document for reproducible generation and integration.

The native Roblox fonts Special Elite, Permanent Marker and Amatic SC retain their authored font family in both generators. ScreenGui wrappers use sibling Z ordering to keep nested text above its background. Vide stories clean up both the reactive scope and their static UI root when closed.
For images and vectors, choose `Assets -> Provider -> Asphalt` to export PNG files plus an `asphalt.toml` config.

## Roblox Package Assumptions

By default, the generated Luau expects Wally package aliases under `ReplicatedStorage.Packages`:

```luau
@pkg/Vide
@pkg/React
@pkg/ReactRoblox
@pkg/Ripple
@pkg/VideRipple
```

If your Wally aliases or Rojo mapping are different, edit the require path fields in the plugin before exporting.

## Supported Mapping

- Figma frames/groups/components -> `Frame`
- Text layers -> `TextLabel`
- Layers named `button`, `btn`, `cta`, `click`, or `press` -> `TextButton`
- Layers named `imagebutton`, `iconbutton`, `image-btn`, or `icon-btn` -> `ImageButton`
- Layers named `scroll`, `scrolling`, `scrollframe`, or `scrollingframe` -> `ScrollingFrame`
- Scroll tags -> custom direction, thickness, hidden/default/custom scrollbar behavior
- Image fills and vectors -> `ImageLabel` with Asphalt asset references or manual placeholders
- Solid fills -> `BackgroundColor3` / transparency
- Gradient fills -> `UIGradient` approximation
- Solid strokes -> `UIStroke`
- Corner radius -> `UICorner`
- Auto layout -> `UIListLayout` + `UIPadding`
- Auto layout `Hug contents` / `Fill container` -> `AutomaticSize.X / Y / XY`
- Layer order -> `LayoutOrder` / `ZIndex`
- Responsive scale mode -> `UDim2.fromScale(...)`
- Aspect ratio preservation -> `UIAspectRatioConstraint`
- Auto-scale to design resolution -> reactive `screenScale` source bound to root `AbsoluteSize`, applied to every pixel value
- Optional min/max sizing -> `UISizeConstraint`
- Optional responsive text -> `TextScaled` + `UITextSizeConstraint`
- Optional animations -> `UIScale` (scale) + reactive `BackgroundColor3` (tint) driven by Ripple springs
- Interaction tags -> tab switching and show/hide/toggle UI states
- Pressed-state tag (`@pressed`) -> a held-down overlay layer that swaps in while a button is pressed (instant or spring cross-fade)

## React Luau Export

When `Framework -> React Luau` is selected, the generated module requires React Luau and ReactRoblox:

```luau
local React = require("@pkg/React")
local ReactRoblox = require("@pkg/ReactRoblox")
```

It returns a table:

```luau
return {
    Component = App,
    mount = mount,
}
```

Use it directly:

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

If your packages live somewhere else, edit `React Luau require path` and `ReactRoblox require path` in the plugin.

## Module Return Shape

By default the Vide module returns the component directly — `return App` (React always returns `return { Component = App, mount = mount }`). Two Framework-section options add metadata for game frameworks that read it, switching Vide to a `{ render = App, … }` table:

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

## Story Export

With `Generate .story.luau` enabled, the plugin generates an extra file:

```txt
App.story.luau
```

The story file is **self-contained** — it embeds a full copy of the UI generated **without a `ScreenGui`** (so a storybook preview pane can host it) plus a thin `return function(target) ... end` wrapper, so it works with [Flipbook](https://github.com/flipbook-labs/flipbook), [Storyteller](https://github.com/flipbook-labs/storyteller), or [Hoarcekat](https://github.com/Kampfkarren/hoarcekat) — the common Roblox storybook convention. Vide uses `vide.mount(component, target)` and returns its destroy function; React uses `ReactRoblox.createRoot(target):render(...)` and returns `root:unmount`. Because the story embeds its own Frame-rooted UI, the **main module has no `props.storyMode` branch** — it stays clean. No `require(script.Parent.App)` dependency — drop the file anywhere in the Rojo tree.

## Asphalt Asset Export

Set `Assets -> Provider -> Asphalt` before exporting. The plugin generates:

- exported PNG files for image fills and vector/icon layers;
- `asphalt.toml`;
- generated UI code that does `local ASSETS = require("@shared/assets")` by default;
- asset metadata in the `Assets` tab.

Recommended default settings:

```txt
PNG folder: assets
Codegen output: src/shared/assets
Assets require path: @shared/assets (assumes a `shared = src/shared` alias in `.luaurc`)
Codegen style: Flat
Strip ext: on
Content ids: on
Alpha bleed: on
```

Put the downloaded PNG files into the configured PNG folder, save `asphalt.toml` at the project root, set `[creator].id` to your Roblox user or group id, then run:

```bash
asphalt sync --target studio
asphalt sync
```

Use `--target studio` for local testing and `asphalt sync` for upload. Asphalt's current config format uses `[creator]`, `[codegen]`, and `[inputs.*]`; this plugin follows that schema.
For cloud uploads, Asphalt requires a Roblox Open Cloud API key with asset read/write permissions.

## Animation Tags

Enable `Animations -> Provider -> Ripple` in the plugin. Buttons are animated by default, and any layer can opt in with tags in its Figma layer name:

```txt
Button / Play @hover:grow @press:shrink @enter:pop
Panel @enter:pop
Icon / Gem @animate
```

Supported tags:

Scale (drives `UIScale`):

- `@hover:grow` / `@hover:shrink`
- `@press:grow` / `@press:shrink`
- `@enter:pop` / `@enter:fade` — entrance, plays when the layer appears
- `@leave:fade` / `@leave:pop` / `@leave:shrink` / `@leave:grow` — exit, plays when an interaction or the game (`visible` prop) hides the layer
- `@animate` — shorthand for `@hover:grow + @press:shrink`

Color (drives `BackgroundColor3`):

- `@hover:lighten` / `@hover:darken`
- `@press:lighten` / `@press:darken`

Aliases: `lighter`/`brighten` = `lighten`, `darker`/`dim` = `darken`. Strength is set by `Hover tint` / `Press tint` in the Animations panel (default 0.15 / 0.2 → 15 % / 20 % toward white or black).

Scale and color effects combine on a single node — `Button / Play @hover:grow @hover:lighten @press:shrink @press:darken` spawns four independent Ripple springs that run simultaneously.

### Exit animations (`@leave`)

`@enter:*` plays once when the UI appears. `@leave:*` is its exit counterpart: when an interaction would hide the layer — a tab `@panel` switching away, or a `@show`/`@hide`/`@toggle` target — or game code hides the screen through its `visible` prop (see below), the plugin animates the layer out (fade/pop) and only then hides it, instead of snapping `Visible = false`. A presence spring keeps the node mounted until the exit finishes, and re-shows animate too.

```txt
Weapons Panel @panel:weapons @enter:fade @leave:fade
Reward Popup  @hidden:reward @enter:pop  @leave:shrink
```

- Enter and leave are independent — `@enter:pop @leave:fade` is fine.
- `@leave:fade` fades the layer's **own** fill; `@leave:pop` / `shrink` / `grow` use `UIScale`, which scales the **whole subtree** — so for a panel with content, prefer a scale effect (or combine enter/leave so the children move).
- A `@leave` button keeps its hover/press/tint feedback — the exit only takes over fade, `Visible` and movement.

#### Hiding the whole screen from game code (`visible` prop)

Every `@leave` layer also follows the component's **`visible`** prop, so game code can play all the exits at once — e.g. a HUD that disappears when the player leaves a table. Vide: pass a source (`HudView({ visible = present })`); React: pass a boolean (`visible = false`). It defaults to shown, so existing code keeps working. On a tab/`@show` target both must be true.

To unmount the screen *after* the exit, use Vide's `show`: its component gets a `present` source and may return a destroy delay. `VideUtil.EXIT_DURATION` (re-save `VideUtil.luau` after updating the plugin) is how long the exit takes:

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
- Needs `Animations -> Provider -> Ripple`; with animations off, hiding stays instant.

`AnchorPoint` for the animated node defaults to `(0.5, 0.5)` so the scale grows from the center (toggle `Center AnchorPoint on animated` in the plugin to opt out). For non-default anchors, force one with `@anchor:center`, `@anchor:tl`, `@anchor:tr`, `@anchor:bl`, `@anchor:br`, `@anchor:t`, `@anchor:b`, `@anchor:l`, `@anchor:r` — this wins over both auto-center and Figma constraints, useful when the layer is inside Auto Layout (where Figma hides the Constraints panel).

The generated code expects Ripple and the Vide Ripple adapter modules by default:

```luau
@pkg/Ripple
@pkg/VideRipple
```

Change those require paths in the plugin if your Roblox project stores packages somewhere else.

## Pressed-State Swaps

Design a second "held down" look for a button and stack it over the normal one in the same spot, then tag the overlay `@pressed`. It shows while the button is held and hides on release:

```txt
HUD
  SprintButton
  SprintButtonPressed @pressed
```

The driving button is found automatically, in this order:

1. the **parent**, if the overlay is nested inside a button;
2. the **sibling with the matching base name** — `SprintButtonPressed` pairs with `SprintButton` (a trailing `Pressed` / `Down` / `Held` / `Active` / `Selected` is stripped to find the base);
3. the **nearest sibling button**.

Transition modifiers:

```txt
SprintButtonPressed @pressed           -- instant swap via Visible (default)
SprintButtonPressed @pressed:instant   -- instant swap (explicit)
SprintButtonPressed @pressed:smooth    -- cross-fade in via a Ripple spring
```

Notes:

- It's a **true swap**: while held, the base fully hides and the overlay shows, so only one is ever visible — including **transparent / semi-transparent buttons** (no double-draw). The base is not hidden via `Visible` (that would drop the press); it stays interactive.
- **Container buttons work**: if the base is a plain `Frame` with children (an icon, a stroked ring, a label…), it's rendered as a `CanvasGroup` and its `GroupTransparency` hides the whole subtree at once while it stays pressable. (A base that is itself a `TextButton`/`ImageButton` with separate visible children can't be grouped — make those single-layer.) Keep the pressed overlay **above** the base in z-order.
- The swap is driven by the button's `GuiState`, merged into the same handler as that button's hover/press animation, so it composes with `@hover` / `@press` and auto-animation.
- `@pressed` is opt-in per layer — nothing else in the design is touched. An unpaired `@pressed` becomes a warning and is left as a normal layer.
- `:smooth` needs Ripple animations enabled; with `Animations -> Provider -> None` it falls back to instant.

## Interaction Tags

Add tags to Figma layer names to generate basic client-side state.

Tabs:

```txt
Tabs
  Button / Weapons @tab:weapons @default
  Button / Armor @tab:armor
  Weapons Panel @panel:weapons
  Armor Panel @panel:armor
```

Multiple independent tab groups:

```txt
Button / Daily @tab:shop:daily
Button / Premium @tab:shop:premium
Daily Panel @panel:shop:daily
Premium Panel @panel:shop:premium
```

Show/hide/toggle panels:

```txt
Button / Settings @show:settings
Settings Modal @hidden:settings
Button / Close @hide:settings
Button / Toggle Inventory @toggle:inventory
Inventory Panel @visible:inventory:false
```

`@tab` and `@show/@hide/@toggle` layers become Roblox buttons automatically, even if the Figma layer name does not contain `Button`.

## Custom Scrollbars

Use `@scroll:x`, `@scroll:y`, or `@scroll:xy` on a Figma scroll frame to force the direction. Without the tag, the plugin still infers direction from Auto Layout.

```txt
Scroll / Items @scroll:y
Scroll / Categories @scroll:x
Scroll / FreePan @scroll:xy
```

For simple built-in scrollbar settings:

```txt
Scroll / Items @scroll:y @scrollbar:hidden
Scroll / Items @scroll:y @scrollbar:thin
Scroll / Items @scroll:y @scrollthickness:10
```

For a fully custom visual scrollbar, draw the scrollbar as a child of the scroll frame:

```txt
Scroll / Items @scroll:y
  Item List
    Card / Sword
    Card / Shield
  Scrollbar Track @scrollbar:y
    Scrollbar Thumb @scrollthumb
```

The generated Roblox code hides the native `ScrollingFrame` scrollbar and syncs your custom thumb with `CanvasPosition`, `AbsoluteCanvasSize`, and `AbsoluteWindowSize`.

Horizontal custom scrollbar:

```txt
Scroll / Categories @scroll:x
  Category Buttons
  Scrollbar Track @scrollbar:x
    Scrollbar Thumb @scrollthumb
```

## Notes

The generator defaults to responsive `UDim2.fromScale(...)` output. Switch to pixel offset mode in the plugin when you need strict 1:1 placement. If you use manual assets, replace values in the generated `ASSETS` table after uploading PNGs to Roblox.

Effects, masks, mixed radii, and advanced Figma layout behavior are reported as warnings so they can be handled manually or rasterized later.
