import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { passkey } from "@better-auth/passkey";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export type Env = {
  DB: D1Database;
  API_LIMIT?: RateLimit;
  AUTH_LIMIT?: RateLimit;
  HUB: DurableObjectNamespace;
  ORIGIN: string;
  SETUP_SECRET: string;
  DEVICE_TOKEN: string;
  BETTER_AUTH_SECRET: string;
};
const id = () => text().primaryKey();
const date = () => integer({ mode: "timestamp_ms" }).notNull();
const str = () => text().notNull();
const flag = () => integer({ mode: "boolean" }).notNull();
const user = sqliteTable("user", {
  id: id(),
  name: str(),
  email: str().unique(),
  emailVerified: flag(),
  image: text(),
  createdAt: date(),
  updatedAt: date(),
});
const schema = {
  user,
  account: sqliteTable("account", {
    id: id(),
    accountId: str(),
    providerId: str(),
    userId: str(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: integer({ mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer({ mode: "timestamp_ms" }),
    scope: text(),
    password: text(),
    createdAt: date(),
    updatedAt: date(),
  }),
  session: sqliteTable("session", {
    id: id(),
    expiresAt: date(),
    token: str().unique(),
    createdAt: date(),
    updatedAt: date(),
    ipAddress: text(),
    userAgent: text(),
    userId: str(),
  }),
  verification: sqliteTable("verification", {
    id: id(),
    identifier: str(),
    value: str(),
    expiresAt: date(),
    createdAt: date(),
    updatedAt: date(),
  }),
  passkey: sqliteTable("passkey", {
    id: id(),
    userId: str(),
    name: text(),
    publicKey: str(),
    credentialID: str().unique(),
    counter: integer().notNull(),
    deviceType: str(),
    backedUp: flag(),
    transports: text(),
    createdAt: date(),
    aaguid: text(),
  }),
};
export const claimed = (env: Env) =>
  env.DB.prepare("SELECT 1 FROM user LIMIT 1").first().then(Boolean);
export function auth(env: Env, first = false) {
  const db = drizzle(env.DB);
  return betterAuth({
    baseURL: env.ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.ORIGIN],
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
      transaction: false,
    }),
    session: { expiresIn: 86400 * 7, updateAge: 86400, freshAge: 600 },
    emailAndPassword: { enabled: false },
    advanced: { disableOriginCheck: false },
    plugins: [
      passkey({
        rpID: new URL(env.ORIGIN).hostname,
        rpName: "Boiler",
        origin: env.ORIGIN,
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
        registration: first
          ? {
              requireSession: false,
              resolveUser: async () => ({
                id: "owner",
                name: "Właściciel",
                displayName: "Boiler",
              }),
              afterVerification: async () => {
                const now = new Date();
                // Only one completed ceremony can claim this controller.
                const created = await db
                  .insert(user)
                  .values({
                    id: "owner",
                    name: "Właściciel",
                    email: "owner@boiler.invalid",
                    emailVerified: false,
                    createdAt: now,
                    updatedAt: now,
                  })
                  .onConflictDoNothing()
                  .returning();
                if (!created.length) throw new APIError("FORBIDDEN");
                return { userId: "owner" };
              },
            }
          : { requireSession: true },
      }),
    ],
  });
}
