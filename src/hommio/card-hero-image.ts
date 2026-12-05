export const maxCardHeroBase64Length = 81_920;

export function cardHeroDataUrl(base64: string | null | undefined): string | undefined {
  if (!base64 || base64.length < 24 || base64.length > maxCardHeroBase64Length ||
      base64.length % 4 !== 0 || !/^[a-z\d+/]+={0,2}$/i.test(base64)) return;
  const header = Buffer.from(base64.slice(0, 16), "base64");
  if (header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "WEBP") {
    return `data:image/webp;base64,${base64}`;
  }
}
