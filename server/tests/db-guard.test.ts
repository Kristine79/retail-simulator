import { describe, expect, it } from "vitest";

describe("db-guard", () => {
  it("allows localhost database", async () => {
    process.env.SKIP_DB_GUARD_AUTOASSERT = "1";
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5432/test";
    const { assertSafeTestDatabase } = await import("./helpers/db-guard.js");
    expect(() => assertSafeTestDatabase({ DATABASE_URL: "postgresql://u:p@localhost:5432/test" })).not.toThrow();
    expect(() => assertSafeTestDatabase({ DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/test" })).not.toThrow();
  });

  it("blocks missing/invalid DATABASE_URL", async () => {
    process.env.SKIP_DB_GUARD_AUTOASSERT = "1";
    const { assertSafeTestDatabase } = await import("./helpers/db-guard.js");
    expect(() => assertSafeTestDatabase({} as any)).toThrow(/DATABASE_URL is missing/);
    expect(() => assertSafeTestDatabase({ DATABASE_URL: "not-a-url" } as any)).toThrow(/DATABASE_URL is missing/);
  });

  it("blocks remote DB without explicit opt-in", async () => {
    process.env.SKIP_DB_GUARD_AUTOASSERT = "1";
    const { assertSafeTestDatabase } = await import("./helpers/db-guard.js");
    expect(() => assertSafeTestDatabase({ DATABASE_URL: "postgresql://u:p@ep-example.neon.tech/db" } as any)).toThrow(/Refusing to run DB-touching tests/);
  });

  it("allows remote DB only with explicit double opt-in", async () => {
    process.env.SKIP_DB_GUARD_AUTOASSERT = "1";
    const { assertSafeTestDatabase } = await import("./helpers/db-guard.js");
    expect(() => assertSafeTestDatabase({
      DATABASE_URL: "postgresql://u:p@ep-example.neon.tech/db",
      ALLOW_DB_TESTS: "I_UNDERSTAND",
      ALLOW_REMOTE_TEST_DB: "I_UNDERSTAND",
    } as any)).not.toThrow();
  });
});
