/** Import first: points everything at the test services before any module reads its environment. */
if (!process.env.TEST_DATABASE_URL) throw new Error("Set TEST_DATABASE_URL to a test database");

Object.assign(process.env, {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    REDIS_URL: process.env.TEST_REDIS_URL ?? "",
    APP_URL: "https://miniou.example.test",
    JWT_SECRET: "test",
    CORSAIR_KEK: "0".repeat(64),
});
