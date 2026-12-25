/** "5pm PST)" closes a bracket that opened before the time. */
export function withoutStrayClose(text: string): string {
  const close = text.match(/[)\]]$/)?.[0];
  if (!close) return text;
  const count = (bracket: string) => text.split(bracket).length;
  return count(close) > count(close === ")" ? "(" : "[")
    ? withoutStrayClose(text.slice(0, -1).trimEnd())
    : text;
}
