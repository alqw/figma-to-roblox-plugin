import type { ExportSettings, UiDocument, UiNode } from "./types";

export type InstanceNameStyle = ExportSettings["instanceNameStyle"];

// Converts a (tag-stripped) Figma layer name to PascalCase for the Roblox
// instance `Name`: `leave button` → `LeaveButton`, `Button/Primary` →
// `ButtonPrimary`, `shop_item-2` → `ShopItem2`, `leaveButton` → `LeaveButton`.
// Only the first letter of each word is uppercased; the rest is kept, so
// acronyms survive (`HUD bar` → `HUDBar`). Any character that isn't a letter or
// digit (in any script) separates words. Falls back to the input when nothing
// is left.
export function toPascalCase(name: string): string {
  const words: string[] = [];
  let current = "";

  for (const ch of name) {
    if (isWordChar(ch)) {
      current += ch;
    } else if (current) {
      words.push(current);
      current = "";
    }
  }
  if (current) {
    words.push(current);
  }

  const result = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  return result || name;
}

function isWordChar(ch: string): boolean {
  return (ch >= "0" && ch <= "9") || ch.toLowerCase() !== ch.toUpperCase();
}

export function styleInstanceName(name: string, style: InstanceNameStyle | undefined): string {
  return style === "original" ? name : toPascalCase(name);
}

// Rewrites every node name (and the document / ScreenGui name) in place.
// Runs after extract and before the generators, so everything that compares
// names (press-host pairing, custom scrollbar lookup) sees the same names the
// generated code emits. Tags are parsed from `rawName`, and asset keys are
// already fixed by extract, so neither is affected.
export function applyInstanceNameStyle(document: UiDocument, style: InstanceNameStyle | undefined): void {
  if (style === "original") {
    return;
  }

  const visit = (node: UiNode): void => {
    node.name = styleInstanceName(node.name, style);
    node.children.forEach(visit);
  };

  document.nodes.forEach(visit);
  document.name = styleInstanceName(document.name, style);
}
