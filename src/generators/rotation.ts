export function figmaRotationToRoblox(rotation: number): number {
  return rotation === 0 ? 0 : -rotation;
}

// The Figma Plugin API expresses a node's rotation around its top-left corner.
// Roblox rotates GuiObjects around their center. Moving the unrotated top-left
// by A*center - center preserves Figma's transform when Roblox applies the
// opposite-signed angle returned by figmaRotationToRoblox().
export function rotatedTopLeftOffset(rotation: number, width: number, height: number): { x: number; y: number } {
  if (rotation === 0) {
    return { x: 0, y: 0 };
  }

  const radians = (rotation * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const centerX = width / 2;
  const centerY = height / 2;

  return {
    x: cosine * centerX + sine * centerY - centerX,
    y: -sine * centerX + cosine * centerY - centerY,
  };
}
