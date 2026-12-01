// Maps Figma font families onto Roblox's built-in font families
// (`rbxasset://fonts/families/<Name>.json`). Emitted as
// `FontFace = Font.new(<family>, Enum.FontWeight.X, Enum.FontStyle.Y)` so the
// authored weight and italic survive — unlike the legacy `Enum.Font` which
// only has a handful of fixed weight variants.
//
// Families not available in Roblox fall back to Gotham (GothamSSm).

export const FALLBACK_FONT_FAMILY = "GothamSSm";

// Keys are normalized Figma family names (lowercase, no spaces/_/-).
const ROBLOX_FONT_FAMILIES: Record<string, string> = {
  // Gotham and its common names
  gotham: "GothamSSm",
  gothamssm: "GothamSSm",
  gothamrounded: "GothamSSm",

  // Sans
  sourcesans: "SourceSansPro",
  sourcesanspro: "SourceSansPro",
  sourcesans3: "SourceSansPro",
  arial: "Arial",
  arimo: "Arimo",
  helvetica: "Arimo",
  helveticaneue: "Arimo",
  buildersans: "BuilderSans",
  roboto: "Roboto",
  robotocondensed: "RobotoCondensed",
  montserrat: "Montserrat",
  nunito: "Nunito",
  ubuntu: "Ubuntu",
  oswald: "Oswald",
  titilliumweb: "TitilliumWeb",
  josefinsans: "JosefinSans",
  jura: "Jura",
  michroma: "Michroma",
  sarpanch: "Sarpanch",
  zekton: "Zekton",
  highwaygothic: "HighwayGothic",
  denkone: "DenkOne",

  // Display / handwritten
  fredokaone: "FredokaOne",
  fredoka: "FredokaOne",
  luckiestguy: "LuckiestGuy",
  bangers: "Bangers",
  creepster: "Creepster",
  permanentmarker: "PermanentMarker",
  specialelite: "SpecialElite",
  amaticsc: "AmaticSC",
  indieflower: "IndieFlower",
  patrickhand: "PatrickHand",
  kalam: "Kalam",
  comicneue: "ComicNeueAngular",
  comicneueangular: "ComicNeueAngular",
  pressstart2p: "PressStart2P",
  grenzegotisch: "GrenzeGotisch",

  // Serif
  merriweather: "Merriweather",
  fondamento: "Fondamento",
  balthazar: "Balthazar",
  accanthisadfstd: "AccanthisADFStd",
  guru: "Guru",
  romanantique: "RomanAntique",

  // Mono
  robotomono: "RobotoMono",
  inconsolata: "Inconsolata",
};

// Roblox's `TextSize` is the full line height (hhea ascender − descender +
// lineGap), NOT the em size Figma's "font size" means. So a Figma 48px label
// needs `TextSize = 48 × ratio` in Roblox to get the same glyph size.
// Values are (hhea.ascender − hhea.descender + hhea.lineGap) / unitsPerEm,
// read from the font files Roblox ships (content/fonts) and cross-checked
// against TextService bounds in Studio. GothamSSm / Arial are cloud-only
// fonts (not in content/fonts): Arial uses its standard metrics, Gotham an
// approximation.
const ROBLOX_LINE_RATIO: Record<string, number> = {
  GothamSSm: 1.2,
  Arial: 1.15,
  AccanthisADFStd: 1.193,
  AmaticSC: 1.261,
  Arimo: 1.15,
  Balthazar: 1.018,
  Bangers: 1.064,
  BuilderSans: 1.26,
  ComicNeueAngular: 1.209,
  Creepster: 1.169,
  DenkOne: 1.25,
  Fondamento: 1.384,
  FredokaOne: 1.21,
  GrenzeGotisch: 1.48,
  Guru: 1.2,
  HighwayGothic: 1.107,
  Inconsolata: 1.049,
  IndieFlower: 1.459,
  JosefinSans: 1.0,
  Jura: 1.183,
  Kalam: 1.594,
  LuckiestGuy: 1.0,
  Merriweather: 1.257,
  Michroma: 1.422,
  Montserrat: 1.219,
  Nunito: 1.364,
  Oswald: 1.482,
  PatrickHand: 1.354,
  PermanentMarker: 1.457,
  PressStart2P: 1.024,
  Roboto: 1.172,
  RobotoCondensed: 1.172,
  RobotoMono: 1.319,
  RomanAntique: 1.049,
  Sarpanch: 1.4,
  SourceSansPro: 1.257,
  SpecialElite: 1.0,
  TitilliumWeb: 1.521,
  Ubuntu: 1.149,
  Zekton: 1.2,
};

type TextMetricsInput = {
  fontFamily?: string;
  fontSize: number;
  lineHeight?: number;
  textAutoResize?: "none" | "height" | "width-and-height" | "truncate";
  singleLine?: boolean;
};

/** Roblox line-height-to-em ratio for the family this Figma font resolves to. */
export function robloxLineRatio(fontFamily: string | undefined): number {
  const family = robloxFontFamily(fontFamily) ?? FALLBACK_FONT_FAMILY;
  return ROBLOX_LINE_RATIO[family] ?? 1.2;
}

/** Roblox TextSize that renders glyphs at the same size as Figma's font size. */
export function robloxTextSize(text: TextMetricsInput): number {
  return Math.round(text.fontSize * robloxLineRatio(text.fontFamily) * 100) / 100;
}

/**
 * Roblox `LineHeight` multiplier for a Figma px line height, relative to the
 * Roblox line (TextSize). Roblox clamps it to [1, 3]; Figma lines tighter than
 * the font's natural line (e.g. 100%) become 1 — fine for single lines, which
 * are centered in their box (see `isSingleLineHug`).
 */
export function robloxLineHeight(text: TextMetricsInput): number | undefined {
  if (!text.lineHeight) return undefined;
  const raw = text.lineHeight / Math.max(robloxTextSize(text), 1);
  return Math.round(Math.min(3, Math.max(1, raw)) * 1000) / 1000;
}

/**
 * Single-line Figma text: a box about one line tall with the glyphs centered
 * vertically in it (half-leading). Reproduced in Roblox by keeping the Figma
 * box, centering on Y, and not wrapping. `singleLine` is detected in extract
 * from the real box height, so it covers Auto width, Auto height and Fixed.
 */
export function isSingleLineHug(text: TextMetricsInput): boolean {
  return text.singleLine ?? text.textAutoResize === "width-and-height";
}

function normalizeFamily(family: string): string {
  return family.toLowerCase().replace(/[\s_\-]+/g, "");
}

/** Roblox family name for a Figma family, or undefined if Roblox doesn't ship it. */
export function robloxFontFamily(fontFamily: string | undefined): string | undefined {
  if (!fontFamily) return undefined;
  return ROBLOX_FONT_FAMILIES[normalizeFamily(fontFamily)];
}

// Figma's `fontStyle` is the human-readable style name ("Black", "Bold",
// "Semibold", "Bold Italic", "ExtraLight", …). Order matters: "SemiBold"
// contains "bold", "ExtraLight" contains "light", etc.
function fontWeightEnum(fontStyle: string | undefined): string {
  const style = (fontStyle || "").toLowerCase();
  if (/black|heavy/.test(style)) return "Heavy";
  if (/extra[\s-]?bold|ultra[\s-]?bold/.test(style)) return "ExtraBold";
  if (/semi[\s-]?bold|demi[\s-]?bold/.test(style)) return "SemiBold";
  if (/bold/.test(style)) return "Bold";
  if (/medium/.test(style)) return "Medium";
  if (/thin|hairline/.test(style)) return "Thin";
  if (/extra[\s-]?light|ultra[\s-]?light/.test(style)) return "ExtraLight";
  if (/light/.test(style)) return "Light";
  return "Regular";
}

function fontStyleEnum(fontStyle: string | undefined): string {
  return /italic|oblique/i.test(fontStyle || "") ? "Italic" : "Normal";
}

/** Luau expression for the `FontFace` property. */
export function fontFaceExpression(fontFamily: string | undefined, fontStyle: string | undefined): string {
  const family = robloxFontFamily(fontFamily) ?? FALLBACK_FONT_FAMILY;
  return `Font.new("rbxasset://fonts/families/${family}.json", Enum.FontWeight.${fontWeightEnum(fontStyle)}, Enum.FontStyle.${fontStyleEnum(fontStyle)})`;
}
