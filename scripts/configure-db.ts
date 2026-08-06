import { getDatabase } from "../src/lib/server/db";

const db = getDatabase({ checkSchemaVersion: false });
const journalMode = db.query<{ journal_mode: string }, []>("PRAGMA journal_mode = WAL").get();
db.run("PRAGMA foreign_keys = ON");
console.log(`journal_mode=${journalMode?.journal_mode ?? "unknown"}`);
