/** Stable public farm id derived from a Google account subject. */
export function farmIdFromGoogleSub(googleSub: string): string {
  const trimmed = googleSub.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return `g-${trimmed || "neighbor"}`;
}
