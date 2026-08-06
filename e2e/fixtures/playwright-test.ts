import { test as base } from "@playwright/test";
import { getDatabase } from "../../src/lib/server/db";
import { resetPlaywrightTestData } from "./database-state";

type PlaywrightFixtures = {
  databaseIsolation: void;
};

export const test = base.extend<PlaywrightFixtures>({
  databaseIsolation: [
    async ({}, use) => {
      const db = getDatabase();
      await resetPlaywrightTestData(db);
      try {
        // use()の前をsetup、後をteardownとしてPlaywrightがtest本体を実行する。
        await use();
      } finally {
        // testの成功・失敗にかかわらずteardownで実行し、単独実行後もbaselineに戻す。
        await resetPlaywrightTestData(db);
      }
    },
    {
      // test引数に列挙しなくても、すべてのbrowser testへ分離処理を適用する。
      auto: true,
    },
  ],
});

// spec側が拡張済みtestと通常のweb-first assertionを同じmoduleからimportできるようにする。
export { expect } from "@playwright/test";
