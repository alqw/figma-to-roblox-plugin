# Figma to Roblox Vide

MVP Figma plugin that converts selected Figma UI into pure Roblox Luau code for [Vide](https://centau.github.io/vide/) or React Luau. The Roblox game side does not use TypeScript or roblox-ts.

## Setup

```bash
npm install
npm run build
```

In Figma:

1. Open `Plugins -> Development -> Import plugin from manifest...`.
2. Select `manifest.json` from this folder.
3. Select a frame, component, or layer.
4. Run `Figma to Roblox Vide`.
5. Click `Export selected` and copy or download the generated `.luau`.

The npm commands above are only for building the Figma plugin. The generated Roblox modules are plain `.luau` files intended for a Rojo + Wally + Luau project.

Choose `Framework -> Vide` or `Framework -> React Luau` in the plugin before exporting.
The plugin also generates a UI Labs `.story.luau` preview file when `UI Labs story` is enabled.
For images and vectors, choose `Assets -> Provider -> Asphalt` to export PNG files plus an `asphalt.toml` config.

## Roblox Package Assumptions

By default, the generated Luau expects Wally package aliases under `ReplicatedStorage.Packages`:

```luau
game.ReplicatedStorage.Packages.Vide
game.ReplicatedStorage.Packages.React
game.ReplicatedStorage.Packages.ReactRoblox
game.ReplicatedStorage.Packages.Ripple
game.ReplicatedStorage.Packages["vide-ripple"]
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
- Layer order -> `LayoutOrder` / `ZIndex`
- Responsive scale mode -> `UDim2.fromScale(...)`
- Aspect ratio preservation -> `UIAspectRatioConstraint`
- Optional min/max sizing -> `UISizeConstraint`
- Optional responsive text -> `TextScaled` + `UITextSizeConstraint`
- Optional animations -> `UIScale` driven by Ripple springs
- Interaction tags -> tab switching and show/hide/toggle UI states

## React Luau Export

When `Framework -> React Luau` is selected, the generated module requires React Luau and ReactRoblox:

```luau
local React = require(game.ReplicatedStorage.Packages.React)
local ReactRoblox = require(game.ReplicatedStorage.Packages.ReactRoblox)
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
local React = require(game.ReplicatedStorage.Packages.React)
local GeneratedUi = require(path.to.GeneratedUi)

return React.createElement(GeneratedUi.Component)
```

If your packages live somewhere else, edit `React Luau require path` and `ReactRoblox require path` in the plugin.

## UI Labs Story Export

With `UI Labs story` enabled, the plugin generates an extra file:

```txt
App.story.luau
```

Place it next to the generated UI module:

```txt
App.luau
App.story.luau
```

The story requires the generated module with:

```luau
require(script.Parent.App)
```

If your files are arranged differently, edit `Story require path` in the plugin before exporting. The story uses `storyMode = true`, so previews render inside UI Labs even when the main UI module includes a `ScreenGui`.

## Asphalt Asset Export

Set `Assets -> Provider -> Asphalt` before exporting. The plugin generates:

- exported PNG files for image fills and vector/icon layers;
- `asphalt.toml`;
- generated UI code that does `local ASSETS = require(game.ReplicatedStorage.Assets)` by default;
- asset metadata in the `Assets` tab.

Recommended default settings:

```txt
PNG folder: assets
Codegen output: src/assets
Assets require path: game.ReplicatedStorage.Assets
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

- `@hover:grow`
- `@hover:shrink`
- `@press:grow`
- `@press:shrink`
- `@enter:pop`
- `@enter:fade`
- `@animate` means default hover grow + press shrink

The generated code expects Ripple and the Vide Ripple adapter modules by default:

```luau
game.ReplicatedStorage.Packages.Ripple
game.ReplicatedStorage.Packages["vide-ripple"]
```

Change those require paths in the plugin if your Roblox project stores packages somewhere else.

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
