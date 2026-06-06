/** jsnes ROM.load() expects a binary string (uses charCodeAt / indexOf). */
export function uint8ToBinaryString(data: Uint8Array): string {
  const chunk = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < data.length; i += chunk) {
    const slice = data.subarray(i, i + chunk);
    parts.push(String.fromCharCode(...slice));
  }
  return parts.join("");
}
