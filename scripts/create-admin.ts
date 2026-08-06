import { getDatabase } from "../src/lib/server/db";
import { hashPassword } from "../src/lib/server/password";
import { insertUserRow } from "../src/lib/server/repositories/user-sql";

type CreateAdminOptions = {
  loginId: string | null;
  displayName: string | null;
  password: string | null;
};

const options = parseOptions(process.argv.slice(2));
if (options.loginId === null || options.displayName === null || options.password === null) {
  console.error("usage: bun run admin:create -- --login-id admin --display-name 管理者 --password change-me");
  process.exit(1);
}

const db = getDatabase();
const existing = db.query<{ id: string }, [string]>("SELECT id FROM users WHERE login_id = ?").get(options.loginId);
if (existing !== null) {
  console.error(`login_id already exists: ${options.loginId}`);
  process.exit(1);
}

const now = new Date().toISOString();
insertUserRow(db, {
  id: crypto.randomUUID(),
  loginId: options.loginId,
  displayName: options.displayName,
  role: "admin",
  locale: "ja",
  passwordHash: await hashPassword(options.password),
  createdAt: now,
  updatedAt: now
});

console.log(`admin created: ${options.loginId}`);

function parseOptions(args: string[]): CreateAdminOptions {
  // CLI 引数を管理者作成用の最小オプションに畳む。password が未指定なら対話入力側へ委ねる。
  return {
    loginId: readOption(args, "--login-id"),
    displayName: readOption(args, "--display-name"),
    password: readOption(args, "--password")
  };
}

function readOption(args: string[], name: string): string | null {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1] ?? null;
}
