// server action で FormData を読み取り、既存の fail レスポンス形を保つための小さな helper。
import { fail, type ActionFailure } from "@sveltejs/kit";

export type ActionMessageFailure = { message: string };

export function actionMessageFailure(status: number, message: string): ActionFailure<ActionMessageFailure> {
  return fail(status, { message });
}

export function requiredActionFailure(message: string): ActionFailure<ActionMessageFailure> {
  return actionMessageFailure(400, message);
}

export function readFormString(form: FormData, key: string, fallback = ""): string {
  return String(form.get(key) ?? fallback);
}

export function readTrimmedFormString(form: FormData, key: string, fallback = ""): string {
  return readFormString(form, key, fallback).trim();
}

export function readFormInteger(form: FormData, key: string, fallback: number | null = null): number | null {
  // FormData の文字列値を整数として読み、空文字や不正値は null にまとめる。
  const rawValue = form.get(key);
  if (rawValue === null) return fallback;
  const value = Number(rawValue);
  return Number.isInteger(value) ? value : null;
}

export function readFormCheckbox(form: FormData, key: string): boolean {
  return form.get(key) === "on";
}

export function readFormStringList(form: FormData, key: string): string[] {
  return form.getAll(key).map((value: FormDataEntryValue): string => String(value));
}
