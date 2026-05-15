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
2. Go to `Plugins -> Development -> Import plugin from manifest...`.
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
local vide = require(game.ReplicatedStorage.Packages.Vide)
local create = vide.create
```

Choose `React Luau` if your project uses React Luau / ReactRoblox. The plugin will generate:

```luau
local React = require(game.ReplicatedStorage.Packages.React)
local ReactRoblox = require(game.ReplicatedStorage.Packages.ReactRoblox)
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
local React = require(game.ReplicatedStorage.Packages.React)
local GeneratedUi = require(path.to.GeneratedUi)

return React.createElement(GeneratedUi.Component)
```

If your packages are not in `ReplicatedStorage.Packages`, change these fields:

```txt
Vide require path
React Luau require path
ReactRoblox require path
```

## 5. UI Labs Story Preview

In the `Framework` section enable:

```txt
UI Labs story: on
```

After exporting, the plugin creates a second file:

```txt
App.story.luau
```

Place it next to the generated UI module:

```txt
App.luau
App.story.luau
```

By default the story file does:

```luau
local GeneratedUi = require(script.Parent.App)
```

If your folder structure is different, change:

```txt
Story require path
```

Examples:

```txt
script.Parent.MainMenu
script.Parent.Parent.Components.Inventory
game.ReplicatedStorage.UI.Generated.Shop
```

UI Labs searches for ModuleScripts with `.story` in their name. After adding the file to Roblox Studio, open UI Labs, find the story in the explorer, and launch the preview.

The story uses `storyMode = true`, so preview works even when the main generated module includes a `ScreenGui`. Inside UI Labs, the component is wrapped in a `Frame` sized as `UDim2.fromScale(1, 1)`.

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

Normal Frames become `Frame`, Text layers become `TextLabel`, and image/vector layers become `ImageLabel`.

## 7. Sizing

The plugin has a `Sizing` section.

Recommended settings:

```txt
Sizing: Percent scale
Root frame: Fill parent
Use Figma anchors: on
```

Meaning:

- `Percent scale` generates `UDim2.fromScale(...)`.
- `Pixel offset` generates `UDim2.fromOffset(...)`.
- `Fill parent` makes the root frame `UDim2.fromScale(1, 1)`.
- `Use Figma anchors` attempts to preserve Figma constraints as Roblox `AnchorPoint`.

For most game UI, start with `Percent scale`.

## 8. Constraints

The `Constraints & text` section can generate:

- `UIAspectRatioConstraint`
- `UISizeConstraint`
- min/max scale values

Recommended starting point:

```txt
Aspect ratio: Images only
UISizeConstraint: off
```

`Images only` is good for icons, avatars, and item images so they do not stretch. `All nodes` can be useful for cards and square buttons, but it can make layout too rigid.

Enable `UISizeConstraint` if your UI becomes too small or too large on different screens.

## 9. Text

In the same `Constraints & text` section, for text:

```txt
TextScaled: on
Min text: 9
Max scale: 1.15
```

The plugin generates:

```luau
TextScaled = true

create "UITextSizeConstraint" {
    MinTextSize = 9,
    MaxTextSize = ...
}
```

This keeps text readable across screen sizes.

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

## 11. Animations

In the `Animations` section choose:

```txt
Provider: Ripple
Animate buttons: on
Use @hover tags: on
```

Buttons are animated automatically. For manual control, add tags to Figma layer names:

```txt
Button / Play @hover:grow @press:shrink
Panel @enter:pop
Title @enter:fade
Icon / Gem @animate
```

Supported tags:

- `@hover:grow`
- `@hover:shrink`
- `@press:grow`
- `@press:shrink`
- `@enter:pop`
- `@enter:fade`
- `@animate`

`@animate` means default hover grow + press shrink.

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
game.ReplicatedStorage.Packages.Vide
game.ReplicatedStorage.Packages.React
game.ReplicatedStorage.Packages.ReactRoblox
game.ReplicatedStorage.Packages.Ripple
game.ReplicatedStorage.Packages.VideRipple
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

### The Plugin Exports The Wrong Thing

Make sure you selected the root Frame, such as `Screen / MainMenu`, not a single text layer or button.

### A Button Became A Frame

Add `Button`, `Btn`, `CTA`, `Click`, or `Press` to the layer name.

```txt
Button / Play
```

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
game.ReplicatedStorage.Packages.Ripple
game.ReplicatedStorage.Packages.VideRipple
```

If they are stored somewhere else, update the require paths in the plugin.

For React Luau export, check:

```luau
game.ReplicatedStorage.Packages.React
game.ReplicatedStorage.Packages.ReactRoblox
game.ReplicatedStorage.Packages.Ripple
```

### UI Labs Story Does Not Appear

Make sure the ModuleScript has `.story` in its name:

```txt
App.story
```

If you use Rojo or file-based project structure, the file is usually named:

```txt
App.story.luau
```

Also check that `Story require path` points to the generated UI module, not to the story file itself.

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
  Codegen output: src/assets
  Assets require path: game.ReplicatedStorage.Assets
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
local ASSETS = require(game.ReplicatedStorage.Assets)
```

If your Rojo/project structure maps `src/assets` somewhere else, change `Assets require path` before exporting.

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
