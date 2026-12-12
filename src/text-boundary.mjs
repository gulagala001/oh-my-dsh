// Offsets in tool responses are UTF-16 code units. Keep complete code points
// inside a bounded preview, including when its first or last unit is astral.
export function textBoundary(text, offset, direction = -1) {
  return (text.charCodeAt(offset) & 0xfc00) === 0xdc00 && (text.charCodeAt(offset - 1) & 0xfc00) === 0xd800
    ? offset + direction : offset;
}
