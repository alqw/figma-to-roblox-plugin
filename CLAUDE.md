# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

A Figma plugin that converts selected Figma UI into pure Roblox **Luau** code, targeting either [Vide](https://centau.github.io/vide/) or React Luau. The TypeScript in this repo is **only for the Figma plugin itself** — the generated Roblox-side code is plain `.luau` with no roblox-ts, intended for Rojo + Wally + Luau projects.

## Commands

```bash
npm install
npm run build       # production bundle to dist/main.js + copy dist/ui.html
npm run watch       # esbuild --watch for plugin development
npm run typecheck   # tsc --noEmit
```

There are no tests in this repo.

To install the plugin in Figma: `Plugins -> Development -> Import plugin from manifest...` and pick `manifest.json` after running `npm run build` (Figma loads `dist/main.js` and `dist/ui.html` per `manifest.json`).

## Wally packages this targets

The generated Luau uses `.luaurc` import aliases by default — assumes `pkg = Packages` and `shared = src/shared`. The actual installed versions live in `wally.toml` and are checked into `Packages/` for reference — **read these when in doubt about an API**:

| Wally alias    | Package                  | Used by the generator for                                |
| -------------- | ------------------------ | -------------------------------------------------------- |
| `Vide`         | `centau/vide@0.4.0`      | `create`, `source`, `action`, `cleanup`, `changed`       |
| `React`        | (jsdotlua/react)         | `createElement`, `useState`, `useRef`, `useBinding`      |
| `ReactRoblox`  | (jsdotlua/react-roblox)  | `createRoot`, `:render`                                  |
| `Ripple`       | `littensy/ripple@0.10.2` | `createSpring`, `config.stiff` etc.                      |
| `VideRipple`   | `littensy/vide-ripple@0.10.2` | `useSpring` hook for Vide                           |
| `Charm`        | `littensy/charm@0.10.0`  | not currently emitted; available if you add atom support |
| `VideCharm`    | `littensy/vide-charm@0.3.0`   | not currently emitted; `useAtom` Vide↔Charm bridge  |

Important: `React` / `ReactRoblox` are **not in this repo's `wally.toml`**. End users who pick the React target must add `jsdotlua/react` + `jsdotlua/react-roblox` themselves. The Vide path is the fully supported one.

## Architecture

The plugin is a 3-stage pipeline. Understanding the boundaries between stages is the key to making changes safely.

```
Figma SceneNode tree  ──▶  UiDocument (IR)  ──▶  Luau code + side files
        (extract.ts)         (types.ts)            (generators/*.ts)
```

### Stage 1 — extract (`src/extract.ts`)

Walks Figma's SceneNode tree and produces a `UiDocument`. This is the only file that touches the Figma plugin API (`figma.*`, `SceneNode`, paints, layout mode, etc.). All Figma-side quirks (mixed values, `figma.mixed`, paint type detection, gradient transforms) live here.

Key responsibilities:
- Maps Figma types to a small `UiNodeKind` enum: `frame | text | image | button | image-button | scrolling-frame`. The `inferKind` function decides this from node type, fills, name patterns (`button`, `btn`, `cta`, …), and interaction tags.
- **Tag parsing**: layer names can include `@tag:value` markers (`@hover:grow`, `@enter:fade`, `@leave:pop`, `@tab:weapons`, `@scroll:y`, `@pressed:smooth`, etc.). Parsed by `readInteractions`, `readAnimationSpec`, `readPressedState`, `readScrollValue`, `readScrollbarValue`. The Help tab in `ui.html` is the user-facing reference and should be kept in sync.
- Registers image-fill nodes and vector nodes as `AssetRef`s so generators can emit `ImageLabel`/`ImageButton` references. Actual PNG export happens later in `main.ts` via `node.exportAsync`.

### Stage 2 — types (`src/types.ts`)

Defines the IR contract between extract and the generators. **Both generators must handle every field defined here.** When adding a new feature, the order is usually: (1) add a field to `UiNode`/`UiDocument`/`ExportSettings`, (2) populate it in extract, (3) consume it in both `vide.ts` and `reactRoblox.ts`.

### Stage 3 — generators (`src/generators/`)

- `vide.ts` — emits Vide Luau. Key pattern: `create "Frame" { Name = ..., Size = ..., <child via create "X" {...}>, action(...) }`. Reactive props are emitted as `function() return ... end`. State uses `vide.source` (sources are call-as-function getters and setters).
- `reactRoblox.ts` — emits React Luau. Format `e("Frame", { props }, { Child_1 = e(...) })`. State uses `React.useState`; refs use `React.useRef`; springs go through a generated `useRippleSpring` helper backed by `React.useBinding` + `Ripple.createSpring`.
- `uiLabsStory.ts` — takes the **already-generated** main module code, strips its trailing top-level `return App` (Vide) / `return { Component, mount }` (React), and appends a `return function(target) ... end` wrapper. The shape matches the Roblox storybook convention used by Flipbook / Storyteller / Hoarcekat (function-based, not UI Labs's table). For Vide it wraps `vide.mount(component, target)`; for React it uses `ReactRoblox.createRoot(target):render(React.createElement(App))`. The story file is therefore self-contained — embeds the full UI inline, never does `require(script.Parent.App)`, can live anywhere in the Rojo tree. `main.ts` passes `result.code` into `generateUiLabsStory(document, settings, mainCode)`. If you change the trailing return shape in the main generators, update `stripFinalModuleReturn`'s expectations.
- `asphalt.ts` — emits `asphalt.toml` + a README for the Asphalt asset pipeline.

**The two main generators are intentionally parallel.** They share the same `DEFAULT_SETTINGS` shape, the same plan-collection passes (`collectAnimationPlans`, `collectInteractionPlans`, `collectPressStatePlans`, custom scrollbar detection), and the same indentation helpers. When changing behavior of generated UI, expect to make the analogous change in both files.

### Plugin shell

- `src/main.ts` — Figma plugin entry. Receives `export-selection` messages from the UI, runs extract → generator(s), exports PNG bytes for Asphalt assets via `node.exportAsync`, posts results back to the iframe.
- `src/ui.html` — the entire plugin iframe (HTML + CSS + inline JS). Sections use `data-show-when="key=value"` (or `key=true|false`) to hide irrelevant fields based on the current settings; `applyConditionalVisibility()` re-evaluates on every form change. New settings that only apply in some modes should use this pattern instead of always-visible inputs. The Help tab is the canonical place to document `@tag` vocabulary for end users.
- `scripts/build.mjs` — esbuild bundler (IIFE, ES2017, browser target). Bundles `src/main.ts` to `dist/main.js` and copies `src/ui.html` to `dist/ui.html`.

## Conventions and gotchas

- **Generated Luau is Luau, not TypeScript.** Do not introduce roblox-ts patterns into generator output. Indentation is 4 spaces (see `indent()` helpers).
- **Vide gotcha: children must be positional in the props table** — `create "Frame" { create "TextLabel" {...} }`, not `{ Foo = create "TextLabel" {...} }`. Vide's `apply` treats string keys as instance property assignments, so a named child becomes a runtime error (`Foo is not a valid member of Frame`). React Luau is the opposite — string keys in the children table become the child's `Name` property. The story generator already had this bug in the Vide path; if you touch it, keep children positional for Vide and named for React.
- **Reactive Vide props are functions, not values.** `Visible = expr` sets the property once at construction. For something that should update, emit `Visible = function() return expr end`. The same is not needed in React — re-renders handle it.
- **Vide actions**: `vide.action(callback)`, `vide.changed(prop, callback)`, and the `customScrollbar(...)` helper return action tables. Emit them positionally in the props table; `apply.luau` detects them via `is_action`.
- **Require paths are user-configurable.** Every package require in generated code (`Vide`, `React`, `ReactRoblox`, `Ripple`, `VideRipple`, `Assets`) reads from `ExportSettings.*RequirePath`. Defaults are the `.luaurc`-alias form (`@pkg/Vide`, `@shared/assets`) — assumes the user has the standard aliases (`pkg = Packages`, `shared = src/shared`). Don't hardcode paths in new generator code; add a setting field and thread it through. Wally generates PascalCase aliases (`VideRipple`, not `vide-ripple`) — match that in defaults. When changing a default, also extend `migrateRequirePaths` in `ui.html` so users with the previous default in localStorage are auto-migrated.
- **Ripple config**: presets live at `ripple.config.<name>` (`stiff`, `gentle`, `wobbly`, `figmaGentle`, …). There is no `ripple.config.spring.*` — that was an earlier dead fallback.
- **Default sizing is `UDim2.fromScale`**, not `UDim2.fromOffset`. The `sizingMode` setting switches between responsive scale and pixel offsets — both code paths must work.
- **Unsupported Figma features become warnings, not errors.** Effects, masks, mixed corner radii, rotation, angular/diamond gradients all push a `ConversionWarning` and the export continues. Follow this pattern for new edge cases rather than throwing.
- **Asset keys**: image fills and vector nodes are registered via `registerAsset` in extract; the key is `assetKeyFromName(cleanNodeName(node.name))` — it **preserves the layer's case** (`SprintIconPressed`, not `sprinticonpressed`) and only collapses key/filename-unsafe runs to `_`, so the emitted `ASSETS["SprintIconPressed"]`, the exported `SprintIconPressed.png`, and Asphalt's filename-derived codegen key all line up. Same name → same key (dedup, no `_2` suffix). Generators reference assets through the `ASSETS` table, whose require path is configurable.
- **Stroke alignment** (`strokeAlign` → `UiNode.strokeAlign`): Roblox `UIStroke` always draws **outward**, so a Figma `inside`/`center` stroke would render `thickness` (or half) larger than the design and overflow its parent. `strokeInsetPx` + `effectiveBox` (both generators) inset the element's box by that amount in `renderSize`/`renderPosition`, so the rendered outer edge (frame + outward stroke) matches Figma. **Leaf-only** — insetting a container would shift its children (which are positioned against the un-inset parent size); `outside` strokes are emitted unchanged. The `UIStroke.Thickness` itself is untouched (still design px, still rescaled by the auto-scale walker).
- **`@tag` parsing is regex-based** and tags are stripped from rendered node names by `cleanNodeName`. When adding a new tag, update both the parser and `cleanNodeName`'s strip pattern.
- **AnchorPoint priority** (in `getAnchor`, both generators): explicit `@anchor:<pos>` tag → centered root frame when `rootSizing === "fill"` (for symmetric letterbox under `UIAspectRatioConstraint`) → auto-center for animated nodes (when `autoCenterAnchorForAnimated` is on) → Figma constraints (when `useFigmaConstraints` is on) → default `(0, 0)`. Keep the priority order consistent between vide.ts and reactRoblox.ts.
- **Auto-scale to design resolution** (`autoScaleToDesign`) splits pixel handling across three different mechanisms — pick the right one for each property:
  - **`UIListLayout.Padding`, `UIPadding.Padding*`** → `UDim` Scale component (`axisScaleUDim`). Roblox evaluates `Scale × parent.AbsoluteSize.<axis>` natively; no reactivity needed. The axis is the FillDirection axis (UIListLayout) or the matching X/Y axis (UIPadding).
  - **`UIStroke.Thickness` and `UICorner.CornerRadius`** → plain pixel value emitted as-is (`Thickness = 20`, `CornerRadius = UDim.new(0, 20)`). Then `attachPixelAutoScale(designWidth)` on the root walks descendants on mount and rescales both `Thickness` and `CornerRadius.Offset` by `target.AbsoluteSize.X / designWidth` on every `target.AbsoluteSize` change. Listens to `target:GetPropertyChangedSignal("AbsoluteSize")` and `target.DescendantAdded`. Keyed on the root's own AbsoluteSize (not `Camera.ViewportSize`) so it works both under a ScreenGui (size ≈ viewport, respects `UIAspectRatioConstraint`) and inside a storybook preview pane (size = the preview frame).
  - **`UITextSizeConstraint.MinTextSize/MaxTextSize`** → reactive function form against `screenScale` source (`function() return X * screenScale() end` for Vide, `screenScale:map(...)` for React). `screenScale` itself is fed by `attachAutoScale(designWidth, designHeight, screenScale)` on the root.
  - We do **not** wrap the tree in a `UIScale` — that would double-scale together with `UDim2.fromScale` sizes.
  - Auto-scale now runs in story mode too. Every scaler (Scale UDim, `screenScale` source, stroke walker) keys off the root frame's own `AbsoluteSize`, which is the storybook preview pane in story mode and the viewport (mod aspect ratio) under a ScreenGui. `RenderContext.isStoryMode` is still passed through but only used by `uiLabsStory.ts` for marking the story-branch context.
- **Animation channels are independent**: scale-spring (`UIScale.Scale`) and tint-spring (signed `[-1, 1]` driving `tintColor(base, t)` for `BackgroundColor3`) live on separate plans. One node can have any combination of `@hover:grow`, `@hover:lighten`, `@press:shrink`, `@press:darken`, `@enter:pop`, `@enter:fade`. Color tint goal is signed: positive = lighten toward white, negative = darken toward black. Tint strength is settable via `hoverTintAmount` / `pressTintAmount` (default 0.15 / 0.2).
- **Exit transitions** (`@leave` → `AnimationSpec.leave`, planned by `collectTransitionPlans`): `@enter` is mount-only; `@leave` is the exit. A node gets a transition **only** when it has `@leave` AND a visibility binding (tab `@panel` or `@show`/`@hide`/`@toggle` target) — otherwise `collectTransitionPlans` warns and ignores it. The transition replaces the instant `Visible` toggle with a **presence spring** (0 hidden … 1 shown): `Visible = presence() > 0.001` (reactive, so the node stays mounted through the exit and auto-hides when it settles), and the fade reuses `fadeGetterName`/`fadeBindingName`. An optional **scale spring** (initial = enter's start-scale, hide-goal = leave's end-scale via `leaveScaleFor`, show-goal = 1) feeds the existing `UIScale` path — so enter and leave can differ. Instead of a GuiState handler, a `vide.effect` (Vide) / `React.useEffect(..., { stateVar })` (React) follows the visibility condition and retargets both springs. Mechanics: `collectTransitionPlans` runs **before** `collectAnimationPlans` (which takes a `skip` set so transition nodes don't also get a mount-only enter), and its **synthesized AnimationPlans are merged into `animationPlans`** so the node reuses fade/UIScale rendering — keyed by `revealVisibleGetter` (the presence getter), which `renderAnimationLocals` skips (springs come from `renderTransitionLocals`) and `renderGeometry`/`renderProps` use for the `Visible` override. Caveat: `fade` only touches the node's own transparency (children don't fade), while `pop`/`shrink`/`grow` scale the whole subtree via `UIScale` — prefer a scale effect for content panels. Adds the `effect` import (Vide) and is gated into `hasTransitions`/`usesRipple`.
- **Pressed-state swaps** (`@pressed` tag → `UiNode.pressedState`, planned by `collectPressStatePlans`): an overlay layer that shows while a paired button is held. Unlike animation/interaction plans (keyed by tag value), host pairing needs **tree context**, so resolution lives in the generator pass (like custom scrollbars): `resolvePressHost` walks parent → sibling-by-base-name (`pressBaseName` strips a trailing `pressed|down|held|active|selected|press`) → nearest sibling button. One `PressStatePlan` per host; `{ hosts, variants }` maps let `renderNode`/`renderElement` look up both ends. The host's GuiState drives it — and because React allows only one `[React.Change.GuiState]`, the press logic is **merged into the same handler** as the node's animation in `renderAnimationEvents` / `renderAnimationEventProps` (both generators, for parity). It's a **true swap**: the variant shows AND the host hides its own visual, so it's correct for transparent/semi-transparent buttons (no double-draw). The host is **not** hidden via `Visible` (that would drop the press and oscillate) — it stays `Visible`+`Active` and only its *transparency* is driven (`withPressHide` injects `pressHideSource`/`pressHideFadeGetter` — React `pressHideVariable`/`pressHideFadeBinding` — consumed in `renderTransparency`, which now hides the host's own `BackgroundTransparency`/`ImageTransparency`/`TextTransparency`). `instant` (default): variant `Visible` ← `source`/`useState(false)`, host transparency steps to 1 while held. `smooth`: cross-fade — variant fades in via `withPressFade` (`fadeGetterName`/`fadeBindingName`) while the host fades out via `1 - getter` (mirror). **Container hosts/variants** (a `frame` with children, e.g. a button wrapping an icon + a stroked ring) can't hide via own-transparency (children stay) or `Visible` (host drops the press). `renderNode`/`renderElement` detect this (`isGroupHost` / `isGroupVariant`, gated on `node.kind === "frame"` since a CanvasGroup isn't a GuiButton/ImageLabel) and **render the node as a `CanvasGroup`**, driving `GroupTransparency` (via `renderPressGroupTransparency`) instead of own-transparency — that hides the *whole subtree* (including strokes/gradients) at once while the group stays `Active` and keeps the press. Grouped nodes therefore skip `withPressHide`/`withPressFade` (no own-transparency drive). Instant variants stay plain frames (a `Visible` toggle already cascades to children); only the **host** (instant or smooth) and the **smooth variant** become CanvasGroups. Leaf hosts/variants keep the own-transparency path. Smooth needs Ripple, so it degrades to `instant` when `animationProvider === "none"`; an unpaired `@pressed` pushes a `ConversionWarning`. Import gating widened accordingly: `needsChanged`/`needsSource`/`usesRipple` (Vide), `usesRipple` (React).
- **Hug / Fill from Figma Auto Layout** (`layoutSizingHorizontal`, `layoutSizingVertical`) maps to `Enum.AutomaticSize.X / Y / XY` when an axis is `Hug`. This lets Auto Layout containers in Roblox match Figma sizing semantics — `Hug Y` makes height = sum of children + paddings + spacing without overflow. Stored on `UiNode.sizingHorizontal / sizingVertical`; emitted alongside `Size` in `renderGeometry` (Vide) and `renderProps` / `renderWrapperFrameProps` (React).
