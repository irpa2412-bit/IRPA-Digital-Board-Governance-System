export const DEFAULT_STAMP_INK = "#5AA9E6";

const clamp = value => Math.max(0, Math.min(255, value));
const parseHex = value => {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value || ""));
  if (!match) throw new TypeError("Stamp ink colour must be a six-digit hexadecimal colour.");
  const hex = match[1];
  return [0, 2, 4].map(index => Number.parseInt(hex.slice(index, index + 2), 16));
};

/**
 * Recolour stamp pixels without changing source bytes. Luminance becomes
 * opacity, retaining antialiasing and fine detail while suppressing paper.
 */
export function recolorStampPixels(imageData, color = DEFAULT_STAMP_INK, mode = "light-blue") {
  if (!imageData || !imageData.data || imageData.data.length % 4 !== 0) {
    throw new TypeError("A valid RGBA ImageData value is required.");
  }
  const output = new Uint8ClampedArray(imageData.data);
  if (mode === "original") return output;
  const [red, green, blue] = parseHex(color);
  for (let index = 0; index < output.length; index += 4) {
    const sourceAlpha = output[index + 3] / 255;
    const luminance = (0.2126 * output[index] + 0.7152 * output[index + 1] + 0.0722 * output[index + 2]) / 255;
    const inkOpacity = luminance >= 0.96 ? 0 : Math.pow(1 - luminance, 0.9);
    output[index] = red;
    output[index + 1] = green;
    output[index + 2] = blue;
    output[index + 3] = clamp(Math.round(sourceAlpha * inkOpacity * 255));
  }
  return output;
}
