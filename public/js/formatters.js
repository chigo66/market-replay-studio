export const formatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

export const compactFormatter = new Intl.NumberFormat("zh-CN", {
  notation: "compact",
  maximumFractionDigits: 2
});

export function formatSigned(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatter.format(value)}`;
}
