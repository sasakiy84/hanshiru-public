import { describe, expect, it } from "vitest";
import {
  buildAnnotationBoxTemplateFromSelection,
  buildAnnotationCommandFromKeyboard,
} from "../src/lib/annotation/commands";

describe("annotation keyboard commands", () => {
  it.each([
    [{ key: "z", ctrlKey: true, metaKey: false, shiftKey: false, canUndo: true }, "annotation.undo"],
    [{ key: "z", ctrlKey: false, metaKey: true, shiftKey: true, canRedo: true }, "annotation.redo"],
    [{ key: "y", ctrlKey: true, metaKey: false, shiftKey: false, canRedo: true }, "annotation.redo"],
  ] as const)("builds undo and redo commands", (shortcut, expectedCode) => {
    expect(buildAnnotationCommandFromKeyboard({
      ...shortcut,
      targetTagName: null,
      selectedBoxCount: 0,
      workflowStatus: "in_progress",
      readonly: false,
      dirty: true,
    })?.code).toBe(expectedCode);
  });

  it("leaves text undo to a contenteditable element", () => {
    expect(buildAnnotationCommandFromKeyboard({
      key: "z",
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      targetTagName: "DIV",
      targetIsContentEditable: true,
      selectedBoxCount: 0,
      workflowStatus: "in_progress",
      readonly: false,
      dirty: true,
      canUndo: true,
    })).toBeNull();
  });
  it("builds a save command for primary modifier plus S when dirty", () => {
    expect(
      buildAnnotationCommandFromKeyboard({
        key: "s",
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        targetTagName: null,
        selectedBoxCount: 0,
        workflowStatus: "in_progress",
        readonly: false,
        dirty: true,
      })?.code,
    ).toBe("annotation.save");
  });

  it("does not delete boxes from an input field", () => {
    expect(
      buildAnnotationCommandFromKeyboard({
        key: "Backspace",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        targetTagName: "INPUT",
        selectedBoxCount: 1,
        workflowStatus: "in_progress",
        readonly: false,
        dirty: true,
      }),
    ).toBeNull();
  });

  it.each(["INPUT", "TEXTAREA", "SELECT"])(
    "does not build editor shortcuts while focus is in %s",
    (targetTagName) => {
      const shortcuts = [
        { key: "Delete", ctrlKey: false, metaKey: false },
        { key: "ArrowLeft", ctrlKey: true, metaKey: false },
        { key: "ArrowRight", ctrlKey: false, metaKey: true },
        { key: "+", ctrlKey: false, metaKey: false },
        { key: "-", ctrlKey: false, metaKey: false },
      ];

      for (const shortcut of shortcuts) {
        expect(
          buildAnnotationCommandFromKeyboard({
            ...shortcut,
            shiftKey: false,
            targetTagName,
            selectedBoxCount: 1,
            workflowStatus: "in_progress",
            readonly: false,
            dirty: true,
          }),
        ).toBeNull();
      }
    },
  );

  it("does not delete boxes in readonly mode", () => {
    expect(
      buildAnnotationCommandFromKeyboard({
        key: "Backspace",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        targetTagName: null,
        selectedBoxCount: 1,
        workflowStatus: "reviewed",
        readonly: true,
        dirty: true,
      }),
    ).toBeNull();
  });

  it("builds previous and next page commands for primary modifier plus arrow keys", () => {
    expect(
      buildAnnotationCommandFromKeyboard({
        key: "ArrowLeft",
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        targetTagName: null,
        selectedBoxCount: 0,
        workflowStatus: "in_progress",
        readonly: false,
        dirty: false,
      })?.code,
    ).toBe("page.goPrevious");
    expect(
      buildAnnotationCommandFromKeyboard({
        key: "ArrowRight",
        ctrlKey: false,
        metaKey: true,
        shiftKey: false,
        targetTagName: null,
        selectedBoxCount: 0,
        workflowStatus: "in_progress",
        readonly: false,
        dirty: false,
      })?.code,
    ).toBe("page.goNext");
  });

  it("copies selected box size and categories into a new box template", () => {
    const template = buildAnnotationBoxTemplateFromSelection({
      boxId: "box-1",
      xyxyNormalized: [0.1, 0.2, 0.4, 0.7],
      categoryIds: ["cat-title", "cat-mark"],
      confidence: 1,
      text: null,
    });

    expect(template?.widthNormalized).toBeCloseTo(0.3);
    expect(template?.heightNormalized).toBeCloseTo(0.5);
    expect(template?.categoryIds).toEqual(["cat-title", "cat-mark"]);
  });
});
