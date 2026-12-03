import { isRecord, hasOnlyKeys } from "./annotation/annotation-payload";

export type IssuedPassword = {
  userId: string;
  loginId: string;
  password: string;
};

export function parseIssuedPassword(value: unknown): IssuedPassword | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["userId", "loginId", "password"]) ||
    typeof value.userId !== "string" ||
    value.userId === "" ||
    typeof value.loginId !== "string" ||
    value.loginId === "" ||
    typeof value.password !== "string" ||
    !/^[A-Za-z0-9_-]{24}$/.test(value.password)
  )
    return null;
  return {
    userId: value.userId,
    loginId: value.loginId,
    password: value.password,
  };
}
