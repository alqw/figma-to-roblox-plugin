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
