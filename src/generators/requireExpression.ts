// Renders the right-hand side of a Luau `local X = require(...)` line based on
// the user-configured path.
//
// `.luaurc` import aliases (`@pkg/Vide`) and relative-path forms (`./foo`,
// `../bar`) must be passed to `require` as a string literal — `require(@pkg/Vide)`
// is a syntax error.
//
// Conventional Roblox instance paths (`game.ReplicatedStorage.Packages.Vide`,
// `script.Parent.App`, `workspace.X.Y`) are Luau expressions and stay unquoted.
//
// Heuristic: anything starting with `@`, `./`, or `../` is treated as a string;
// everything else (paths that start with a Lua identifier character) is treated
// as an expression and pasted verbatim.
export function requireExpression(path: string): string {
  const trimmed = (path || "").trim();
  if (!trimmed) {
    return "require(nil --[[ missing require path ]])";
  }

  const needsQuotes = trimmed.startsWith("@") || trimmed.startsWith("./") || trimmed.startsWith("../");
  if (needsQuotes) {
    return `require(${JSON.stringify(trimmed)})`;
  }

  return `require(${trimmed})`;
}
