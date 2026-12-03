import { basePath } from "../../src/lib/server/base-path.js";
import { expect, type Locator, type Page } from "@playwright/test";
import type { AnnotationGraphNode } from "../../src/lib/types/domain";

type NormalizedPoint = { x: number; y: number };

type DisplayedBoxGeometry = {
  widthPercent: number;
  heightPercent: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

/** `/tasks` の一覧から、documentTitle に合致する `/tasks/[taskId]` を開く。 */
export async function openDocumentTaskPage(options: {
  browserPage: Page;
  documentTitle: string;
}): Promise<void> {
  const { browserPage, documentTitle } = options;
  await browserPage.goto(`${basePath}/tasks`);
  const taskRow = browserPage
    .getByRole("row")
    .filter({ hasText: documentTitle });
  await taskRow.getByRole("link", { name: "開く" }).click();
}

/** 開いている `/tasks/[taskId]` から、指定ページの `/annotate/[taskId]/[taskPageId]` を開く。 */
export async function openDocumentAnnotationPage(options: {
  browserPage: Page;
  pageFileName: string;
}): Promise<Locator> {
  const { browserPage, pageFileName } = options;
  const pageCard = browserPage.getByRole("link").filter({
    has: browserPage.getByText(pageFileName, { exact: true }),
  });
  await pageCard.click();

  // `/annotate/[taskId]/[taskPageId]` が表示する annotation canvas は1つだけである。
  const stage = browserPage
    .getByRole("img")
    .and(browserPage.locator("[aria-busy]"));
  await expect(stage).toHaveAttribute("aria-busy", "false");
  return stage;
}

/** 表示中の annotation canvas が公開する task ID を取得する。 */
export async function annotationPageIds(page: Page): Promise<{
  taskId: string;
  taskPageId: string;
}> {
  const stage = page
    .getByRole("img")
    .and(page.locator("[data-task-id][data-task-page-id]"));
  await expect(stage).toHaveCount(1);
  const taskId = await stage.getAttribute("data-task-id");
  const taskPageId = await stage.getAttribute("data-task-page-id");
  if (taskId === null || taskPageId === null)
    throw new Error("Annotation canvas does not expose task IDs.");
  return { taskId, taskPageId };
}

/** Annotation editor の矩形一覧から、利用者に見える文字列で矩形を特定する。 */
export function boxButtonByText(options: {
  browserPage: Page;
  text: string;
}): Locator {
  const { browserPage, text } = options;
  return browserPage
    .getByRole("list", { name: "矩形" })
    .getByRole("listitem")
    .filter({ hasText: text })
    .getByRole("button");
}

/** Annotation editor の矩形一覧から、fixture の安定した box ID で矩形を特定する。 */
export function boxButtonById(options: {
  browserPage: Page;
  boxId: string;
}): Locator {
  return options.browserPage
    .getByRole("list", { name: "矩形" })
    .getByRole("button")
    .and(options.browserPage.locator(`[data-box-id="${options.boxId}"]`));
}

/** Graph の関連一覧から、source/target IDでedge buttonを特定する。 */
export function edgeButtonByEndpoints(options: {
  browserPage: Page;
  source: AnnotationGraphNode;
  target: AnnotationGraphNode;
}): Locator {
  const sourceState = `"source":${JSON.stringify(options.source)}`;
  const targetState = `"target":${JSON.stringify(options.target)}`;
  return options.browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("button")
    .and(
      options.browserPage.locator(
        `[data-edge-state*=${JSON.stringify(sourceState)}][data-edge-state*=${JSON.stringify(targetState)}]`,
      ),
    );
}

/** Graph のグループ一覧から、公開されたgroup stateのIDでbuttonを特定する。 */
export function groupButtonById(options: {
  browserPage: Page;
  groupId: string;
}): Locator {
  return options.browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("button")
    .and(
      options.browserPage.locator(
        `[data-group-state*='"groupId":"${options.groupId}"']`,
      ),
    );
}

/** Fit controlに表示される現在のズーム倍率を取得する。 */
export function zoomValueForFitControl(browserPage: Page): Locator {
  return browserPage
    .getByRole("button", { name: "Fit", exact: true })
    .locator("..")
    .locator("span")
    .filter({ hasText: /^\d+%$/ });
}

/** Annotation canvas 上の正規化した2点間を pointer drag する。 */
export async function dragOnStage(options: {
  browserPage: Page;
  stage: Locator;
  from: NormalizedPoint;
  to: NormalizedPoint;
}): Promise<void> {
  const start = await stageClientPoint({
    stage: options.stage,
    point: options.from,
  });
  const end = await stageClientPoint({
    stage: options.stage,
    point: options.to,
  });
  await options.browserPage.mouse.move(start.x, start.y);
  await options.browserPage.mouse.down();
  await options.browserPage.mouse.move(end.x, end.y, { steps: 5 });
  await options.browserPage.mouse.up();
}

/**
 * 矩形一覧に反映された editor state の座標を検証する。
 * Konva の実描画と hit graph は、期待位置を起点にする drag / resize テストで別に検証する。
 */
export async function expectBoxGeometry(options: {
  box: Locator;
  expected: DisplayedBoxGeometry;
}): Promise<void> {
  const { box, expected } = options;
  await expect(async () => {
    const x1 = await readFiniteGeometryAttribute({
      box,
      attributeName: "data-box-x1-normalized",
    });
    const y1 = await readFiniteGeometryAttribute({
      box,
      attributeName: "data-box-y1-normalized",
    });
    const x2 = await readFiniteGeometryAttribute({
      box,
      attributeName: "data-box-x2-normalized",
    });
    const y2 = await readFiniteGeometryAttribute({
      box,
      attributeName: "data-box-y2-normalized",
    });
    const actual: DisplayedBoxGeometry = {
      widthPercent: (x2 - x1) * 100,
      heightPercent: (y2 - y1) * 100,
      x1,
      y1,
      x2,
      y2,
    };

    for (const key of ["widthPercent", "heightPercent"] as const) {
      expect(Math.abs(actual[key] - expected[key])).toBeLessThanOrEqual(0.3);
    }
    for (const key of ["x1", "y1", "x2", "y2"] as const) {
      expect(Math.abs(actual[key] - expected[key])).toBeLessThanOrEqual(0.003);
    }
  }).toPass();
}

/** Annotation canvas 内の正規化座標を browser の client 座標へ変換する。 */
export async function stageClientPoint(options: {
  stage: Locator;
  point: NormalizedPoint;
}): Promise<NormalizedPoint> {
  const { stage, point } = options;
  const bounds = await stage.boundingBox();
  if (bounds === null) throw new Error("Annotation canvas is not visible.");
  return {
    x: bounds.x + bounds.width * point.x,
    y: bounds.y + bounds.height * point.y,
  };
}

async function readFiniteGeometryAttribute(options: {
  box: Locator;
  attributeName: string;
}): Promise<number> {
  const { box, attributeName } = options;
  const value = await box.getAttribute(attributeName);
  const parsed = value === null ? Number.NaN : Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Box geometry attribute is invalid: ${attributeName}`);
  }
  return parsed;
}
