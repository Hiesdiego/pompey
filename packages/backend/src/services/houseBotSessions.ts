import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { HouseBotWalletConfig } from "../houseBotConfig.js";

export interface BotSessionClaims { app_id: string; user_id: string; session_id: string; expiration: number }
interface SessionRecord { encryptedToken: string; userId: string; origin: string; expiration: number }
export interface BotSessionState {
  sessions: Record<string, SessionRecord>;
  retryAfter: Record<string, number>;
  cooldownUntil?: number;
}
export interface BotSessionDriver {
  verify(token: string): Promise<BotSessionClaims>;
  login(bot: HouseBotWalletConfig): Promise<{ token: string; claims: BotSessionClaims }>;
}
export class BotSessionRateLimit extends Error {
  constructor(readonly delayMs: number) { super("Privy login rate limited"); }
}
export function sessionRetryDelay(header: string | null, now = Date.now()): number {
  const delay = header && /^\d+$/.test(header) ? Number(header) * 1000 : header ? Date.parse(header) - now : 300_000;
  return Number.isFinite(delay) ? Math.max(1000, delay) : 300_000;
}
export class HouseBotSessions {
  private readonly key: Buffer;
  private readonly verified = new Map<string, { token: string; expiration: number }>();
  constructor(private readonly appId: string, private readonly origin: string, private readonly driver: BotSessionDriver,
    private readonly now = Date.now, encryptionSecret = "") {
    if (!encryptionSecret) throw new Error("Session encryption requires the backend wallet authorization key");
    this.key = Buffer.from(hkdfSync("sha256", encryptionSecret, appId, "tickr-house-bot-session-v1", 32));
  }
  private associatedData(bot: HouseBotWalletConfig) {
    return Buffer.from(JSON.stringify([this.appId, this.origin, bot.walletId, bot.address.toLowerCase(), bot.privyUserId]));
  }
  private encrypt(token: string, bot: HouseBotWalletConfig) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(this.associatedData(bot));
    return Buffer.concat([nonce, cipher.update(token), cipher.final(), cipher.getAuthTag()]).toString("base64");
  }
  private decrypt(value: string, bot: HouseBotWalletConfig) {
    const data = Buffer.from(value, "base64");
    const decipher = createDecipheriv("aes-256-gcm", this.key, data.subarray(0, 12));
    decipher.setAAD(this.associatedData(bot));
    decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString();
  }
  private matches(claims: BotSessionClaims, bot: HouseBotWalletConfig) {
    return claims.app_id === this.appId && claims.user_id === bot.privyUserId &&
      typeof claims.session_id === "string" && claims.session_id.length > 0 && claims.expiration * 1000 > this.now() + 60_000;
  }
  async ensure(bot: HouseBotWalletConfig, state: BotSessionState, persist: () => Promise<void>): Promise<boolean> {
    if (!bot.privyUserId || !this.origin) return false;
    const old = state.sessions[bot.walletId];
    const cached = this.verified.get(bot.walletId);
    if (old?.userId === bot.privyUserId && old.origin === this.origin && old.expiration * 1000 > this.now() + 60_000) {
      if (cached?.token === old.encryptedToken && cached.expiration * 1000 > this.now() + 60_000) return true;
      try {
        const claims = await this.driver.verify(this.decrypt(old.encryptedToken, bot));
        if (this.matches(claims, bot)) {
          this.verified.set(bot.walletId, { token: old.encryptedToken, expiration: claims.expiration });
          return true;
        }
      } catch { /* An unusable saved token requires a new, verified login. */ }
    }
    if ((state.cooldownUntil ?? 0) > this.now() || (state.retryAfter[bot.walletId] ?? 0) > this.now()) return false;
    let result: { token: string; claims: BotSessionClaims };
    try {
      result = await this.driver.login(bot);
      if (!this.matches(result.claims, bot)) throw new Error("Bot session identity mismatch");
    } catch (error) {
      state.retryAfter[bot.walletId] = this.now() + 300_000;
      if (error instanceof BotSessionRateLimit) state.cooldownUntil = this.now() + error.delayMs;
      await persist();
      return false;
    }
    const encryptedToken = this.encrypt(result.token, bot);
    state.sessions[bot.walletId] = { encryptedToken, userId: result.claims.user_id, origin: this.origin, expiration: result.claims.expiration };
    delete state.retryAfter[bot.walletId];
    await persist(); // A durable session must exist before authorizing any send.
    this.verified.set(bot.walletId, { token: encryptedToken, expiration: result.claims.expiration });
    return true;
  }
}

/** Existing registered testnet users only; never signs up users or bypasses CAPTCHA. */
export function createBotSessionDriver(options: {
  appId: string; appSecret: string; authorizationPrivateKey: string; origin: string; requestGapMs: number;
}): BotSessionDriver {
  let client: import("@privy-io/node").PrivyClient | undefined;
  let lastRequest = 0;
  let settingsAt = 0;
  const getClient = async () => {
    if (!client) {
      const { PrivyClient } = await import("@privy-io/node");
      client = new PrivyClient({ appId: options.appId, appSecret: options.appSecret, maxRetries: 0, timeout: 20_000 });
    }
    return client;
  };
  const paced = async <T>(fn: () => PromiseLike<T>): Promise<T> => {
    const delay = Math.max(1000, options.requestGapMs) - (Date.now() - lastRequest);
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    lastRequest = Date.now();
    try { return await fn(); }
    catch (error) {
      if (error && typeof error === "object" && "status" in error && error.status === 429) {
        const headers = (error as { headers?: Headers }).headers;
        throw new BotSessionRateLimit(sessionRetryDelay(headers?.get?.("retry-after") ?? null));
      }
      throw new Error("Privy bot authentication request failed");
    }
  };
  const verify = async (token: string) => (await getClient()).utils().auth().verifyAccessToken(token);
  const post = async (route: string, body: unknown): Promise<Record<string, unknown>> => {
    const response = await paced(() => fetch(`https://auth.privy.io/api/v1/${route}`, {
      method: "POST", signal: AbortSignal.timeout(20_000),
      headers: { "Content-Type": "application/json", "privy-app-id": options.appId, Origin: options.origin },
      body: JSON.stringify(body),
    }));
    if (response.status === 429) {
      throw new BotSessionRateLimit(sessionRetryDelay(response.headers.get("retry-after")));
    }
    if (!response.ok) throw new Error("Privy bot login rejected");
    return await response.json() as Record<string, unknown>;
  };
  return { verify, async login(bot) {
    const sdk = await getClient();
    if (Date.now() - settingsAt > 900_000) {
      const settings = await paced(() => sdk.apps().getSettings());
      const origin = new URL(options.origin);
      if (!settings.wallet_auth || settings.captcha_enabled ||
          (origin.protocol !== "https:" && origin.hostname !== "localhost") ||
          !settings.allowed_domains.some(domain => { try { return new URL(domain).origin === origin.origin; } catch { return false; } })) {
        throw new Error("Privy wallet login requires an allowlisted origin and supported non-interactive flow");
      }
      settingsAt = Date.now();
    }
    if (!bot.privyUserId) throw new Error("Bot has no registered user");
    const user = await paced(() => sdk.users()._get(bot.privyUserId!));
    if (!user.linked_accounts.some(account => account.type === "wallet" && account.address.toLowerCase() === bot.address.toLowerCase()) ||
        user.custom_metadata?.account_type !== "house_bot" || user.custom_metadata?.wallet_id !== bot.walletId) throw new Error("Bot user ownership mismatch");
    const { getAddress, verifyMessage } = await import("viem");
    const { createSiweMessage } = await import("viem/siwe");
    const address = getAddress(bot.address);
    const challenge = await post("siwe/init", { address });
    if (typeof challenge.address !== "string" || getAddress(challenge.address) !== address || typeof challenge.nonce !== "string" ||
        typeof challenge.expires_at !== "string" || !(Date.parse(challenge.expires_at) > Date.now())) throw new Error("Invalid Privy challenge");
    const message = createSiweMessage({ address, chainId: 84532, domain: new URL(options.origin).host, uri: options.origin,
      version: "1", nonce: challenge.nonce, issuedAt: new Date(), statement: "Log in to TICKR as an automated testnet participant.", resources: ["https://privy.io"] });
    const signed = await paced(() => sdk.wallets().ethereum().signMessage(bot.walletId, { message,
      authorization_context: { authorization_private_keys: [options.authorizationPrivateKey] } }));
    if (!await verifyMessage({ address, message, signature: signed.signature as `0x${string}` })) throw new Error("Bot signature mismatch");
    const response = await post("siwe/authenticate", { message, signature: signed.signature, chainId: "84532", mode: "no-signup" });
    const token = response.token ?? response.access_token;
    if (typeof token !== "string") throw new Error("Privy did not issue a token");
    return { token, claims: await verify(token) };
  } };
}
