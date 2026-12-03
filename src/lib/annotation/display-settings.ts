import { isRecord } from "./annotation-payload";

type BoxDisplayStyle = {
  strokeWidth: number;
  fillOpacity: number;
};

export type AnnotationDisplaySettings = BoxDisplayStyle & {
  sidebarOpen: boolean;
  graphBoxStyle: BoxDisplayStyle;
  selectedCategoryKeys: string[] | null;
};

export const annotationDisplaySettingsKey = "hanshiru.annotation.display";
export const defaultAnnotationDisplaySettings: AnnotationDisplaySettings = {
  sidebarOpen: true,
  strokeWidth: 2,
  fillOpacity: 0.08,
  graphBoxStyle: { strokeWidth: 1, fillOpacity: 0.06 },
  selectedCategoryKeys: null,
};

export function parseAnnotationDisplaySettings(
  value: unknown,
): AnnotationDisplaySettings {
  const settings = isRecord(value) ? value : {};
  const { sidebarOpen, selectedCategoryKeys } = settings;
  return {
    ...parseBoxDisplayStyle(settings, defaultAnnotationDisplaySettings),
    sidebarOpen:
      typeof sidebarOpen === "boolean"
        ? sidebarOpen
        : defaultAnnotationDisplaySettings.sidebarOpen,
    graphBoxStyle: parseBoxDisplayStyle(settings.graphBoxStyle, defaultAnnotationDisplaySettings.graphBoxStyle),
    selectedCategoryKeys:
      Array.isArray(selectedCategoryKeys) &&
      selectedCategoryKeys.every(
        (key: unknown) => typeof key === "string" && key.length > 0,
      )
        ? [...new Set(selectedCategoryKeys)]
        : null,
  };
}

function parseBoxDisplayStyle(value: unknown, defaults: BoxDisplayStyle): BoxDisplayStyle {
  const { strokeWidth, fillOpacity } = isRecord(value) ? value : {};
  return {
    strokeWidth:
      typeof strokeWidth === "number" &&
      Number.isFinite(strokeWidth) &&
      strokeWidth >= 0.5 &&
      strokeWidth <= 8
        ? strokeWidth
        : defaults.strokeWidth,
    fillOpacity:
      typeof fillOpacity === "number" &&
      Number.isFinite(fillOpacity) &&
      fillOpacity >= 0 &&
      fillOpacity <= 1
        ? fillOpacity
        : defaults.fillOpacity,
  };
}
