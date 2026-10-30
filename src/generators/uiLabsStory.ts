import type { ExportSettings, UiDocument } from "../types";

type StoryResult = {
  code: string;
  fileName: string;
};

const DEFAULT_ROOT_NAME = "App";

// Generates a self-contained Flipbook / Storyteller / Hoarcekat-style story
// file. `mainCode` is a Frame-rooted copy of the UI (the caller generates it
// with `includeScreenGui = false`, so it returns a plain Frame the storybook
// can parent into its preview pane). We strip that module's trailing `return`
// and append a `return function(target)` wrapper that mounts the in-scope
// component. Self-contained — no `require` of the App module, and the main
// module needs no `props.storyMode` branch.
//
//   Vide:
//     return function(target: Instance)
//         -- Mount App and return cleanup for its scope and static root.
//     end
//
//   React:
//     return function(target: Instance)
//         local root = ReactRoblox.createRoot(target)
//         root:render(React.createElement(App))
//         return function() root:unmount() end
//     end
export function generateUiLabsStory(document: UiDocument, settings: ExportSettings, mainCode: string): StoryResult {
  // Use the component name the generator actually emitted (extracted from the
  // module's return) so the wrapper always references the right local, even if
  // settings.rootName and the generator's effective name ever diverge.
  const rootName = extractComponentName(mainCode, settings.target) || sanitizeIdentifier(settings.rootName || document.name || DEFAULT_ROOT_NAME);
  const fileName = `${rootName}.story.luau`;
  const body = stripFinalModuleReturn(mainCode);
  const wrapper = settings.target === "react-roblox" ? renderReactWrapper(rootName) : renderVideWrapper(rootName);

  return { fileName, code: `${body}\n${wrapper.join("\n")}\n` };
}

// The story base is generated with mobileOnly off, so Vide ends with
// `return <Component>` and React with a `{ Component = <Component>, … }` table.
function extractComponentName(mainCode: string, target: ExportSettings["target"]): string | undefined {
  if (target === "react-roblox") {
    return mainCode.match(/Component = (\w+),/)?.[1];
  }
  return mainCode.match(/^return (\w+)\s*$/m)?.[1];
}

// Cuts the module's trailing `return …` — the bare component for Vide, or the
// `{ Component, mount }` table for React — so the wrapper can mount the
// in-scope component directly. The story base is generated with `mobileOnly`
// off, so the Vide return is always a single `return <Component>` line.
function stripFinalModuleReturn(code: string): string {
  const lines = code.split("\n");
  let cut = lines.length;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^return\b/.test(lines[i])) {
      cut = i;
      break;
    }
  }
  return lines.slice(0, cut).join("\n").replace(/\s+$/, "");
}

function renderVideWrapper(rootName: string): string[] {
  return [
    "",
    "return function(target: Instance)",
    "    local mounted: Instance? = nil",
    "    local unmount = vide.mount(function()",
    `        mounted = ${rootName}()`,
    "        return mounted",
    "    end, target)",
    "    local closed = false",
    "    return function()",
    "        if closed then return end",
    "        closed = true",
    "        unmount()",
    "        if mounted then mounted:Destroy(); mounted = nil end",
    "    end",
    "end",
  ];
}

function renderReactWrapper(rootName: string): string[] {
  return [
    "",
    "return function(target: Instance)",
    "    local root = ReactRoblox.createRoot(target)",
    `    root:render(React.createElement(${rootName}))`,
    "    return function()",
    "        root:unmount()",
    "    end",
    "end",
  ];
}

function sanitizeIdentifier(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^([0-9])/, "_$1");
  return cleaned || DEFAULT_ROOT_NAME;
}
