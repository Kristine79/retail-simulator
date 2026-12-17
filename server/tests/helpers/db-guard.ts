import "dotenv/config";

function isLocalHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function getHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function assertSafeTestDatabase(env: NodeJS.ProcessEnv = process.env): void {
  const url = env.DATABASE_URL;
  const host = getHost(url);
  const allowRemote = env.ALLOW_REMOTE_TEST_DB === "I_UNDERSTAND";
  const allowAny = env.ALLOW_DB_TESTS === "I_UNDERSTAND";

  if (!url || !host) {
    throw new Error(
      "[db-guard] DATABASE_URL is missing/invalid. Refusing to run DB-touching tests. " +
      "Set an isolated test DATABASE_URL (local Postgres or dedicated Neon branch) before running integration tests."
    );
  }

  if (isLocalHost(host)) return;
  if (allowAny && allowRemote) return;

  throw new Error(
    "[db-guard] Refusing to run DB-touching tests on a non-local database. " +
    "Use an isolated local PostgreSQL, or a dedicated Neon test branch and set ALLOW_DB_TESTS=I_UNDERSTAND and ALLOW_REMOTE_TEST_DB=I_UNDERSTAND. " +
    "Never point integration tests at shared/production Neon."
  );
}

if (process.env.SKIP_DB_GUARD_AUTOASSERT !== "1") {
  assertSafeTestDatabase();
}
