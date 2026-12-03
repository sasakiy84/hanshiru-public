import { describe, expect, it } from "vitest";
import {
  defaultAnnotationDisplaySettings,
  parseAnnotationDisplaySettings,
} from "../src/lib/annotation/display-settings";

describe("注釈の表示設定", () => {
  it("保存済みの開閉状態、線幅、不透明度、カテゴリ選択を読み込む", () => {
    expect(
      parseAnnotationDisplaySettings({
        sidebarOpen: false,
        strokeWidth: 4,
        fillOpacity: 0.5,
        selectedCategoryKeys: ["cat-title", "__uncategorized__"],
      }),
    ).toEqual({
      sidebarOpen: false,
      strokeWidth: 4,
      fillOpacity: 0.5,
      graphBoxStyle: { strokeWidth: 1, fillOpacity: 0.06 },
      selectedCategoryKeys: ["cat-title", "__uncategorized__"],
    });
  });

  it("グラフモードで調整した値を矩形モードとは別に復元する", () => {
    expect(
      parseAnnotationDisplaySettings({
        strokeWidth: 4,
        fillOpacity: 0,
        graphBoxStyle: { strokeWidth: 3, fillOpacity: -1 },
      }),
    ).toMatchObject({
      strokeWidth: 4,
      fillOpacity: 0,
      graphBoxStyle: { strokeWidth: 3, fillOpacity: 0.06 },
    });
  });

  it.each([
    { value: null, expected: null },
    { value: [], expected: [] },
    {
      value: ["cat-title", "cat-title", "unknown"],
      expected: ["cat-title", "unknown"],
    },
  ])(
    "全選択・全解除・未登録カテゴリを含む選択を復元する: %j",
    ({ value, expected }) => {
      expect(
        parseAnnotationDisplaySettings({ selectedCategoryKeys: value })
          .selectedCategoryKeys,
      ).toEqual(expected);
    },
  );

  it.each([
    { selectedCategoryKeys: "cat-title" },
    { selectedCategoryKeys: ["cat-title", 1] },
    { selectedCategoryKeys: [""] },
  ])("不正なカテゴリ選択は全選択に戻す: %j", (value) => {
    expect(
      parseAnnotationDisplaySettings({ fillOpacity: 0.5, ...value }),
    ).toMatchObject({ fillOpacity: 0.5, selectedCategoryKeys: null });
  });

  it.each([null, "invalid", []])(
    "オブジェクト以外の保存値は既定値に戻す: %j",
    (value) => {
      expect(parseAnnotationDisplaySettings(value)).toEqual(
        defaultAnnotationDisplaySettings,
      );
    },
  );

  it.each([
    { sidebarOpen: "false", strokeWidth: -1, fillOpacity: 2 },
    { strokeWidth: 9, fillOpacity: -0.1 },
    { strokeWidth: Number.NaN, fillOpacity: Number.POSITIVE_INFINITY },
  ])("型・範囲が不正な項目は既定値に戻す: %j", (value) => {
    expect(parseAnnotationDisplaySettings(value)).toEqual(
      defaultAnnotationDisplaySettings,
    );
  });

  it("境界の線幅と完全透明・不透明を読み込む", () => {
    expect(
      parseAnnotationDisplaySettings({ strokeWidth: 0.5, fillOpacity: 0 }),
    ).toMatchObject({ strokeWidth: 0.5, fillOpacity: 0 });
    expect(
      parseAnnotationDisplaySettings({ strokeWidth: 8, fillOpacity: 1 }),
    ).toMatchObject({ strokeWidth: 8, fillOpacity: 1 });
  });
});
