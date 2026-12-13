const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngEnd = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);

export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

export function isImageMime(mime: string): mime is ImageMime {
  return mime === "image/jpeg" || mime === "image/png" || mime === "image/webp";
}

export function matchesImageHeader(
  mime: ImageMime,
  bytes: Buffer,
  size: number,
): boolean {
  switch (mime) {
    case "image/jpeg":
      return (
        size >= 5 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      );
    case "image/png":
      return (
        size >= 45 &&
        bytes.length >= 16 &&
        bytes.subarray(0, 8).equals(pngSignature) &&
        bytes.readUInt32BE(8) === 13 &&
        bytes.toString("ascii", 12, 16) === "IHDR"
      );
    case "image/webp":
      return (
        bytes.length >= 20 &&
        bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.readUInt32LE(4) + 8 === size &&
        bytes.toString("ascii", 8, 12) === "WEBP" &&
        ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16)) &&
        bytes.readUInt32LE(16) > 0 &&
        bytes.readUInt32LE(16) + 20 <= size
      );
  }
}

export function imageTrailer(mime: ImageMime): Buffer | undefined {
  if (mime === "image/jpeg") return Buffer.from([0xff, 0xd9]);
  if (mime === "image/png") return pngEnd;
  return undefined;
}
