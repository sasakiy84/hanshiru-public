type Size = { width: number; height: number };

export function imageScaleToFit(
  image: Size,
  viewport: Size,
  margin: number,
): number | null {
  const availableWidth = viewport.width - margin * 2;
  const availableHeight = viewport.height - margin * 2;
  if (
    image.width <= 0 ||
    image.height <= 0 ||
    availableWidth <= 0 ||
    availableHeight <= 0
  )
    return null;
  return Math.min(
    1,
    availableWidth / image.width,
    availableHeight / image.height,
  );
}
