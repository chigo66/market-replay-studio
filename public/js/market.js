export function usesChinaMarketColors(meta) {
  return meta?.market !== "美股" && ![105, 106, 107].includes(meta?.marketCode);
}

export function getMarketPalette(meta) {
  return usesChinaMarketColors(meta)
    ? { rise: "#e25645", fall: "#3d9b72", neutral: "#3c4754" }
    : { rise: "#3d9b72", fall: "#e25645", neutral: "#3c4754" };
}

export function getSignedColor(value, meta) {
  const palette = getMarketPalette(meta);
  if (value > 0) return palette.rise;
  if (value < 0) return palette.fall;
  return palette.neutral;
}
