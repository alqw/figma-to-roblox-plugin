// Target-agnostic motion helpers shared by the Vide and React generators.
//
// A property that several animations touch at once (a child's transparency
// fading with its own enter AND every animated ancestor, a Position nudged by a
// slide AND an idle float, …) is built from `Term`s: reactive pieces that each
// depend on some signals (Vide source getters / React bindings). `reactive()`
// folds them into one Luau expression in the right shape for the target:
//
//   Vide:  function() return <expr using a(), b()> end
//   React: a:map(function(v) return <expr using v> end)
//          React.joinBindings({ a, b }):map(function(v) return <expr using v[1], v[2]> end)
//
// Non-signal values used inside a term (Vide `tab()` calls, React state vars)
// are inlined by the term's builder; Vide tracks them automatically and React
// re-creates the mapped binding on re-render.

import type { AnimationEffect, AnimationParam, AnimationParams, IdleEffect, UiNode } from "../types";

export type Target = "vide" | "react";

export type Term = {
  signals: string[];
  build: (values: string[]) => string;
};

export function signalTerm(name: string): Term {
  return { signals: [name], build: (values) => values[0] };
}

export function mapTerm(name: string, build: (value: string) => string): Term {
  return { signals: [name], build: (values) => build(values[0]) };
}

export function constTerm(expr: string): Term {
  return { signals: [], build: () => expr };
}

// Folds terms into one expression. `combine` receives each term's built
// expression (in order) and returns the final value expression.
export function reactive(target: Target, terms: Term[], combine: (parts: string[]) => string): string {
  const signals: string[] = [];
  terms.forEach((term) => term.signals.forEach((signal) => {
    if (!signals.includes(signal)) signals.push(signal);
  }));

  if (signals.length === 0) {
    return combine(terms.map((term) => term.build([])));
  }

  let values: string[];
  let wrap: (body: string) => string;
  if (target === "vide") {
    values = signals.map((signal) => `${signal}()`);
    wrap = (body) => `function() return ${body} end`;
  } else if (signals.length === 1) {
    values = ["v"];
    wrap = (body) => `${signals[0]}:map(function(v) return ${body} end)`;
  } else {
    values = signals.map((_, index) => `v[${index + 1}]`);
    wrap = (body) => `React.joinBindings({ ${signals.join(", ")} }):map(function(v) return ${body} end)`;
  }

  const lookup = (signal: string) => values[signals.indexOf(signal)];
  const body = combine(terms.map((term) => term.build(term.signals.map(lookup))));
  // A React binding passed through unchanged needs no :map.
  if (target === "react" && signals.length === 1 && body === "v") {
    return signals[0];
  }
  return wrap(body);
}

// Product of terms (`a * b * c`), or `fallback` when empty.
export function product(parts: string[], fallback = "1"): string {
  if (parts.length === 0) return fallback;
  return parts.length === 1 ? parts[0] : parts.map((part) => `(${part})`).join(" * ");
}

// ── Inheritance (cascade + @static opt-out) ────────────────────────────────

// What animated ancestors push onto a subtree. `fades` multiply into every
// descendant's transparency, `tints` wrap every descendant's colors, `scales`
// are the ancestors' UIScale values — only used to counter-scale a `@static`
// node (UIScale already scales the whole subtree natively).
export type Inherited = {
  fades: Term[];
  tints: Term[];
  scales: Term[];
};

export const EMPTY_INHERITED: Inherited = { fades: [], tints: [], scales: [] };

// The context a node's children inherit: a `@static` node cuts the chain (its
// subtree only follows its own animations, and its counter-UIScale means its
// subtree isn't scaled by the ancestors either).
export function childInherited(node: UiNode, inherited: Inherited, own: { fade?: Term; tint?: Term; scales: Term[] }): Inherited {
  const base = node.animationStatic ? EMPTY_INHERITED : inherited;
  return {
    fades: own.fade ? [...base.fades, own.fade] : base.fades,
    tints: own.tint ? [...base.tints, own.tint] : base.tints,
    scales: [...base.scales, ...own.scales],
  };
}

// The inherited lists that actually apply to the node itself.
export function effectiveInherited(node: UiNode, inherited: Inherited): Inherited {
  return node.animationStatic ? { fades: [], tints: [], scales: inherited.scales } : { ...inherited, scales: [] };
}

// ── Composed property expressions ──────────────────────────────────────────

// Transparency that fades with every progress term (1 = shown). Optional
// `hidden` is a Luau condition that forces fully transparent (instant press
// host); `mirror` terms fade *out* (smooth press host: `1 - spring`).
export function fadeExpression(
  target: Target,
  base: number,
  progress: Term[],
  options: { hiddenCondition?: Term; mirror?: Term } = {},
): string {
  const terms = [...progress];
  if (options.mirror) terms.push({ signals: options.mirror.signals, build: (values) => `1 - ${options.mirror!.build(values)}` });
  const hide = options.hiddenCondition;
  if (terms.length === 0 && !hide) {
    return String(round(base, 3));
  }
  const all = hide ? [...terms, hide] : terms;
  return reactive(target, all, (parts) => {
    const progressParts = hide ? parts.slice(0, -1) : parts;
    const faded = progressParts.length > 0 ? `fadeTransparency(${round(base, 3)}, ${product(progressParts)})` : String(round(base, 3));
    return hide ? `${parts[parts.length - 1]} and 1 or ${faded}` : faded;
  });
}

// A color lerped by every tint term (signed: + lighten, − darken).
export function tintExpression(target: Target, color: string, tints: Term[]): string {
  if (tints.length === 0) return color;
  return reactive(target, tints, (parts) => parts.reduce((acc, part) => `tintColor(${acc}, ${part})`, color));
}

// UIScale.Scale: product of own scale terms, divided by the ancestors' scales
// for a `@static` node. Undefined when there is nothing to animate.
export function scaleExpression(target: Target, own: Term[], counter: Term[]): string | undefined {
  if (own.length === 0 && counter.length === 0) return undefined;
  return reactive(target, [...own, ...counter], (parts) => {
    const mine = product(parts.slice(0, own.length));
    const theirs = parts.slice(own.length);
    return theirs.length === 0 ? mine : `${mine} / math.max(${product(theirs)}, 0.001)`;
  });
}

// `base + offset1 + offset2 …` — each offset term builds a UDim2 expression.
export function offsetExpression(target: Target, base: string, offsets: Term[]): string {
  if (offsets.length === 0) return base;
  return reactive(target, offsets, (parts) => [base, ...parts].join(" + "));
}

// `base + r1 + r2 …` for Rotation (degrees).
export function rotationExpression(target: Target, base: number, adds: Term[]): string | undefined {
  if (adds.length === 0) return base !== 0 ? String(round(base, 2)) : undefined;
  return reactive(target, adds, (parts) => (base !== 0 ? [String(round(base, 2)), ...parts] : parts).join(" + "));
}

// ── Tag params (`tilt[-50]`, `grow[110%]`, `slide-up[50%]`, `float[12px,3s]`) ─

// A scale factor. `110%` → 1.1, `1.1x` / `1.1` → 1.1; a bare number ≥ 5 is
// read as a percent (`grow[110]` = 110 %).
export function paramScale(param: AnimationParam | undefined, fallback: number): number {
  const amount = param?.amount;
  if (!amount) return fallback;
  if (amount.unit === "%") return clampPositive(amount.value / 100);
  if (amount.unit === "" && Math.abs(amount.value) >= 5) return clampPositive(amount.value / 100);
  return clampPositive(amount.value);
}

// A 0..1 strength (tint). `30%` → 0.3, `0.3` → 0.3, bare `30` → 0.3.
export function paramFraction(param: AnimationParam | undefined, fallback: number): number {
  const amount = param?.amount;
  if (!amount) return fallback;
  const value = amount.unit === "%" || (amount.unit === "" && Math.abs(amount.value) > 1) ? amount.value / 100 : amount.value;
  return Math.max(0, Math.min(1, value));
}

// Degrees; the sign is the direction (+ clockwise, − counter-clockwise, like
// Roblox Rotation).
export function paramDegrees(param: AnimationParam | undefined, fallback: number): number {
  const amount = param?.amount;
  return amount ? amount.value : fallback;
}

// Design px. `%` is relative to `axisSize` (the element's own width/height).
export function paramPixels(param: AnimationParam | undefined, fallback: number, axisSize: number): number {
  const amount = param?.amount;
  if (!amount) return fallback;
  return amount.unit === "%" ? (amount.value / 100) * axisSize : amount.value;
}

function clampPositive(value: number): number {
  return Math.max(0.001, value);
}

// Slide distance for an enter/leave effect: `slide-up[120px]`, or
// `slide-up[100%]` = the element's own height (width for left/right).
export function slideDistanceFor(effect: AnimationEffect | undefined, param: AnimationParam | undefined, fallback: number, node: UiNode): number {
  const axis = effect === "slide-left" || effect === "slide-right" ? node.width : node.height;
  return paramPixels(param, fallback, axis);
}

// Scale an enter starts from / a leave ends at, honouring `pop[80%]` etc.
// Only scale-type effects take a scale param (fade keeps its subtle pop).
export function effectScaleParam(effect: AnimationEffect | undefined, param: AnimationParam | undefined, fallback: number): number {
  return effect === "pop" || effect === "grow" || effect === "shrink" ? paramScale(param, fallback) : fallback;
}

// ── Effect geometry ────────────────────────────────────────────────────────

// Design-px offset a slide starts at (enter) / ends at (leave).
export function slideVector(effect: AnimationEffect | undefined, phase: "enter" | "leave", distance: number): { x: number; y: number } | undefined {
  if (!effect || !effect.startsWith("slide-")) return undefined;
  const sign = phase === "enter" ? 1 : -1;
  switch (effect) {
    case "slide-up": // comes up from below, leaves upward
      return { x: 0, y: sign * distance };
    case "slide-down":
      return { x: 0, y: -sign * distance };
    case "slide-left": // comes in from the right, leaves to the left
      return { x: sign * distance, y: 0 };
    case "slide-right":
      return { x: -sign * distance, y: 0 };
    default:
      return undefined;
  }
}

export const SPIN_DEGREES = 180;

// `spin[360]`: enter rotates from −360° into place (i.e. turns clockwise),
// leave rotates out to +360°. A negative value turns counter-clockwise.
export function spinAngle(effect: AnimationEffect | undefined, phase: "enter" | "leave", param?: AnimationParam): number {
  if (effect !== "spin") return 0;
  const degrees = paramDegrees(param, SPIN_DEGREES);
  return phase === "enter" ? -degrees : degrees;
}

// Enter/leave effects that also fade (slides and spins read better that way).
export function effectFades(effect: AnimationEffect | undefined): boolean {
  return effect === "fade" || effect === "spin" || Boolean(effect && effect.startsWith("slide-"));
}

// A UDim2 offset expression for a design-px vector times a factor expression,
// in the node's parent units (scale mode → fraction of the parent size).
export function udim2OffsetExpr(vector: { x: number; y: number }, factor: string, parentWidth: number, parentHeight: number, sizingMode: "scale" | "offset"): string {
  const fx = sizingMode === "scale" ? vector.x / Math.max(parentWidth, 1) : vector.x;
  const fy = sizingMode === "scale" ? vector.y / Math.max(parentHeight, 1) : vector.y;
  const ctor = sizingMode === "scale" ? "UDim2.fromScale" : "UDim2.fromOffset";
  const axis = (value: number) => (value === 0 ? "0" : `${round(value, 5)} * ${factor}`);
  return `${ctor}(${axis(fx)}, ${axis(fy)})`;
}

// ── Idle loops ─────────────────────────────────────────────────────────────

// Default amplitudes / periods applied to `idleWave(kind, t)` (see the Luau
// helper). Overridable per tag: `@idle:pulse[10%,2s]`, `@idle:float[12px]`,
// `@idle:spin[-180]` (deg/s) or `@idle:spin[2s]` (seconds per turn).
export const IDLE = {
  pulseScale: 0.05, // UIScale ±5 %
  pulsePeriod: 1.6,
  floatPx: 6, // Position Y ±6 design px
  floatPeriod: 2.4,
  shakePx: 4, // Position X burst
  wiggleDeg: 6, // Rotation burst (degrees)
  burstPeriod: 2.4, // shake / wiggle cycle
  spinDegPerSecond: 90, // one turn every 4 s
};

// `t` rescaled so the wave runs with the requested period instead of its
// built-in one (idleWave's periods are the IDLE defaults).
function timeFor(t: string, period: number | undefined, defaultPeriod: number): string {
  if (!period || Math.abs(period - defaultPeriod) < 1e-6) return t;
  return `${t} * ${round(defaultPeriod / period, 4)}`;
}

function idleParam(params: AnimationParams | undefined, kind: IdleEffect): AnimationParam | undefined {
  return params?.[`idle:${kind}`];
}

export function idleScaleTerms(clock: string, idle: IdleEffect[] | undefined, params?: AnimationParams): Term[] {
  if (!idle?.includes("pulse")) return [];
  const param = idleParam(params, "pulse");
  const amplitude = round(paramFraction(param, IDLE.pulseScale), 4);
  return [mapTerm(clock, (t) => `(1 + ${amplitude} * idleWave("pulse", ${timeFor(t, param?.period, IDLE.pulsePeriod)}))`)];
}

export function idleRotationTerms(clock: string, idle: IdleEffect[] | undefined, params?: AnimationParams): Term[] {
  const terms: Term[] = [];
  if (idle?.includes("spin")) {
    const param = idleParam(params, "spin");
    // Period wins for speed (seconds per turn); the amount's sign sets the
    // direction. Without a period the amount is degrees per second.
    const sign = (param?.amount?.value ?? 1) < 0 ? -1 : 1;
    const degPerSecond = param?.period ? (sign * 360) / param.period : paramDegrees(param, IDLE.spinDegPerSecond);
    terms.push(mapTerm(clock, (t) => `(${round(degPerSecond, 3)} * ${t}) % 360`));
  }
  if (idle?.includes("wiggle")) {
    const param = idleParam(params, "wiggle");
    const degrees = round(paramDegrees(param, IDLE.wiggleDeg), 3);
    terms.push(mapTerm(clock, (t) => `${degrees} * idleWave("wiggle", ${timeFor(t, param?.period, IDLE.burstPeriod)})`));
  }
  return terms;
}

export function idleOffsetTerms(
  clock: string,
  idle: IdleEffect[] | undefined,
  params: AnimationParams | undefined,
  node: UiNode,
  parentWidth: number,
  parentHeight: number,
  sizingMode: "scale" | "offset",
): Term[] {
  const terms: Term[] = [];
  if (idle?.includes("float")) {
    const param = idleParam(params, "float");
    const px = paramPixels(param, IDLE.floatPx, node.height);
    terms.push(mapTerm(clock, (t) => udim2OffsetExpr({ x: 0, y: px }, `idleWave("float", ${timeFor(t, param?.period, IDLE.floatPeriod)})`, parentWidth, parentHeight, sizingMode)));
  }
  if (idle?.includes("shake")) {
    const param = idleParam(params, "shake");
    const px = paramPixels(param, IDLE.shakePx, node.width);
    terms.push(mapTerm(clock, (t) => udim2OffsetExpr({ x: px, y: 0 }, `idleWave("shake", ${timeFor(t, param?.period, IDLE.burstPeriod)})`, parentWidth, parentHeight, sizingMode)));
  }
  return terms;
}

export function usesIdle(nodes: UiNode[], enabled: boolean): boolean {
  if (!enabled) return false;
  return nodes.some((node) => Boolean(node.animation?.idle?.length) || usesIdle(node.children, enabled));
}

// Luau source of `idleWave` — inlined by React, shipped in VideUtil for Vide.
export const IDLE_WAVE_LUAU = [
  "-- Normalized idle-loop waves: pulse/float are smooth sines, spin returns turns",
  "-- (0..1, wrapping), shake/wiggle are a short decaying burst every 2.4 s.",
  "local function idleWave(kind, t)",
  "    if kind == \"pulse\" then",
  "        return math.sin(t * math.pi * 2 / 1.6)",
  "    elseif kind == \"float\" then",
  "        return math.sin(t * math.pi * 2 / 2.4)",
  "    elseif kind == \"spin\" then",
  "        return (t / 4) % 1",
  "    end",
  "    local p = t % 2.4",
  "    if p > 0.6 then",
  "        return 0",
  "    end",
  "    local k = p / 0.6",
  "    return math.sin(k * math.pi * (kind == \"shake\" and 8 or 4)) * (1 - k)",
  "end",
];

function round(value: number, precision = 2): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}
