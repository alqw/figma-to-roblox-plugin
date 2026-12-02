import { cleanNodeName, extractSelection } from "./extract";
import { generateAsphaltFiles, normalizeFolderPath } from "./generators/asphalt";
import { generateReactRoblox } from "./generators/reactRoblox";
import { generateUiLabsStory } from "./generators/uiLabsStory";
import { generateVide } from "./generators/vide";
import { generateVideUtil } from "./generators/videUtil";
import { applyInstanceNameStyle } from "./naming";
import type { ExportedAssetFile, ExportSettings, UiDocument } from "./types";

declare const __html__: string;

type PluginMessage =
  | {
      type: "export-selection";
      settings: ExportSettings;
    }
  | {
      type: "close";
    };

figma.showUI(__html__, {
  width: 900,
  height: 720,
  themeColors: true,
});

postSelectionName();
figma.on("selectionchange", postSelectionName);

function postSelectionName(): void {
  const first = figma.currentPage.selection[0];
  const name = first ? cleanNodeName(first.name) : "";
  figma.ui.postMessage({ type: "selection-name", name });
}

figma.ui.onmessage = async (message: PluginMessage) => {
  if (message.type === "close") {
    figma.closePlugin();
    return;
  }

  if (message.type !== "export-selection") {
    return;
  }

  try {
    const selection = figma.currentPage.selection;

    if (selection.length === 0) {
      figma.notify("Select a frame or component first.");
      figma.ui.postMessage({
        type: "export-error",
        message: "Select a frame, component, or layer in Figma before exporting.",
      });
      return;
    }

    const document = await extractSelection(selection);
    applyInstanceNameStyle(document, message.settings.instanceNameStyle);
    applyAsphaltAssetPaths(document, message.settings);

    const result = message.settings.target === "react-roblox" ? generateReactRoblox(document, message.settings) : generateVide(document, message.settings);

    if (message.settings.includeStory) {
      // The story embeds a Frame-rooted copy (no ScreenGui, no mobileOnly
      // wrapper) so it can mount into the storybook's preview pane. Generate it
      // against a throwaway warnings list so collect passes don't double-report.
      const storySettings: ExportSettings = { ...message.settings, includeScreenGui: false, mobileOnly: false, ignoreGuiInset: "off" };
      const storyDocument: UiDocument = { ...document, warnings: [] };
      const storyBase = storySettings.target === "react-roblox" ? generateReactRoblox(storyDocument, storySettings) : generateVide(storyDocument, storySettings);
      const story = generateUiLabsStory(document, message.settings, storyBase.code);
      result.storyCode = story.code;
      result.storyFileName = story.fileName;
    }

    if (message.settings.target !== "react-roblox") {
      // The shared helper module the Vide screen requires — shipped with every
      // export so it always matches what the generator emits.
      const videUtil = generateVideUtil(message.settings);
      result.videUtilCode = videUtil.code;
      result.videUtilFileName = videUtil.fileName;
    }

    if (message.settings.assetProvider === "asphalt") {
      const asphalt = generateAsphaltFiles(document, message.settings);
      result.asphaltToml = asphalt.asphaltToml;
      result.asphaltFileName = asphalt.asphaltFileName;
      result.asphaltReadme = asphalt.asphaltReadme;

      if (message.settings.exportAssetFiles) {
        result.assetFiles = await exportAssetFiles(document, selection, message.settings);
      }
    }

    figma.ui.postMessage({
      type: "export-result",
      result,
      stats: {
        nodes: countNodes(document.nodes),
        assets: document.assets.length,
        warnings: document.warnings.length,
      },
    });

    figma.notify(message.settings.assetProvider === "asphalt" ? "Roblox UI and Asphalt assets generated." : "Roblox UI code generated.");
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    figma.notify("Could not generate Roblox UI code.");
    figma.ui.postMessage({
      type: "export-error",
      message: messageText,
    });
  }
};

type ExportableSceneNode = SceneNode & {
  exportAsync(settings?: { format: "PNG"; constraint?: { type: "SCALE"; value: number } }): Promise<Uint8Array>;
};

function applyAsphaltAssetPaths(document: UiDocument, settings: ExportSettings): void {
  const assetsPath = normalizeFolderPath(settings.asphaltAssetsPath, "assets/images");

  document.assets.forEach((asset) => {
    asset.asphaltPath = `${assetsPath}/${asset.fileName}`;
  });
}

async function exportAssetFiles(document: UiDocument, selection: readonly SceneNode[], settings: ExportSettings): Promise<ExportedAssetFile[]> {
  const nodeMap = buildNodeMap(selection);
  const files: ExportedAssetFile[] = [];
  const assetsPath = normalizeFolderPath(settings.asphaltAssetsPath, "assets/images");

  for (const asset of document.assets) {
    const node = nodeMap.get(asset.nodeId);

    if (!node || !("exportAsync" in node)) {
      document.warnings.push({
        nodeId: asset.nodeId,
        nodeName: asset.nodeName,
        message: `Could not export PNG asset "${asset.key}" because the source Figma node is unavailable.`,
      });
      continue;
    }

    try {
      const bytes = await (node as ExportableSceneNode).exportAsync({
        format: "PNG",
        constraint: {
          type: "SCALE",
          value: 2,
        },
      });

      files.push({
        key: asset.key,
        fileName: asset.fileName,
        path: asset.asphaltPath || `${assetsPath}/${asset.fileName}`,
        bytes: Array.from(bytes),
      });
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error);
      document.warnings.push({
        nodeId: asset.nodeId,
        nodeName: asset.nodeName,
        message: `Could not export PNG asset "${asset.key}": ${messageText}`,
      });
    }
  }

  return files;
}

function buildNodeMap(nodes: readonly SceneNode[]): Map<string, SceneNode> {
  const map = new Map<string, SceneNode>();

  const visit = (node: SceneNode) => {
    map.set(node.id, node);
    if ("children" in node) {
      node.children.forEach(visit);
    }
  };

  nodes.forEach(visit);
  return map;
}

function countNodes(nodes: readonly { children: readonly unknown[] }[]): number {
  let count = 0;

  for (const node of nodes) {
    count += 1;
    count += countNodes(node.children as readonly { children: readonly unknown[] }[]);
  }

  return count;
}
