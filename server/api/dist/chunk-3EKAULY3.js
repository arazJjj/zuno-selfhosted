// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  createUserID
} from "./chunk-KXELTXH2.js";
import {
  statusError
} from "./chunk-QC7CXY3L.js";
import {
  APIErrorCodes,
  Config,
  DELETED_USER_DISCRIMINATOR,
  DELETED_USER_GLOBAL_NAME,
  DELETED_USER_ID,
  DELETED_USER_USERNAME,
  Locales,
  PREMIUM_GRACE_PERIOD_DAYS,
  PREMIUM_PAYMENT_RECOVERY_GRACE_DAYS,
  PremiumFlags,
  ProfileFieldPrivacyFlags,
  UserFlags,
  UserPremiumTypes,
  readEnvValue
} from "./chunk-M6QTSQZG.js";

// src/api/utils/IntegerOptions.ts
function readOptionalEnv(name) {
  return readEnvValue(process.env, name);
}
function readOptionalIntegerEnv(name) {
  const raw = readOptionalEnv(name)?.trim();
  if (raw === void 0) return void 0;
  const value = Number(raw);
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer`);
  }
  return value;
}
function requireIntegerInRange(name, value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

// pkgs/nats/src/NatsConnectionManager.ts
import { connect, DrainingConnectionError } from "@nats-io/transport-node";
var DEFAULT_MAX_RECONNECT_ATTEMPTS = -1;
var DEFAULT_RECONNECT_TIME_WAIT_MS = 500;
var DEFAULT_CONNECT_TIMEOUT_MS = 5e3;
var DEFAULT_DRAIN_TIMEOUT_MS = 5e3;
var MAX_TIMER_DELAY_MS = 2147483647;
var NatsConnectionManager = class {
  connection = null;
  connectPromise = null;
  drainPromise = null;
  drainGeneration = 0;
  options;
  drainTimeoutMs;
  constructor(options) {
    this.options = options;
    this.drainTimeoutMs = options.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
    if (!Number.isSafeInteger(this.drainTimeoutMs) || this.drainTimeoutMs < 1 || this.drainTimeoutMs > MAX_TIMER_DELAY_MS) {
      throw new RangeError(`NATS drainTimeoutMs must be an integer between 1 and ${MAX_TIMER_DELAY_MS}`);
    }
  }
  async connect() {
    this.assertNotDraining();
    if (this.connection !== null && !this.connection.isClosed()) {
      return;
    }
    const generation = this.drainGeneration;
    this.connectPromise ??= this.openConnection().finally(() => {
      this.connectPromise = null;
    });
    await this.connectPromise;
    if (generation !== this.drainGeneration) {
      throw new DrainingConnectionError();
    }
  }
  async openConnection() {
    this.connection = await connect({
      servers: this.options.url,
      token: this.options.token || void 0,
      name: this.options.name,
      maxReconnectAttempts: this.options.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS,
      reconnectTimeWait: this.options.reconnectTimeWaitMs ?? DEFAULT_RECONNECT_TIME_WAIT_MS,
      timeout: this.options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS
    });
  }
  getConnection() {
    this.assertNotDraining();
    if (this.connection === null || this.connection.isClosed()) {
      throw new Error("NATS connection is not established. Call connect() first.");
    }
    return this.connection;
  }
  drain() {
    if (this.drainPromise !== null) {
      return this.drainPromise;
    }
    if (this.connection === null && this.connectPromise === null) {
      return Promise.resolve();
    }
    this.drainGeneration++;
    const connectPromise = this.connectPromise;
    const timeout = Promise.withResolvers();
    const deadline = { expired: false, promise: timeout.promise };
    const timeoutError = new Error(`NATS connection drain exceeded ${this.drainTimeoutMs}ms`);
    const timer = setTimeout(() => {
      deadline.expired = true;
      timeout.reject(timeoutError);
    }, this.drainTimeoutMs);
    const cleanup = Promise.resolve().then(() => this.drainConnection(connectPromise, deadline)).catch((error) => {
      if (deadline.expired && error !== timeoutError) {
        process.emitWarning(new Error("NATS connection cleanup failed after its drain deadline", { cause: error }));
      }
      throw error;
    }).finally(() => {
      clearTimeout(timer);
      this.drainPromise = null;
    });
    this.drainPromise = Promise.race([cleanup, deadline.promise]);
    return this.drainPromise;
  }
  async drainConnection(connectPromise, deadline) {
    if (connectPromise !== null) {
      try {
        await connectPromise;
      } catch {
        return;
      }
    }
    const connection = this.connection;
    if (connection === null) {
      return;
    }
    const errors = [];
    try {
      if (!deadline.expired && !connection.isClosed()) {
        await Promise.race([connection.drain(), deadline.promise]);
        if (!connection.isClosed()) {
          throw new Error("NATS connection remained open after draining.");
        }
      }
    } catch (error) {
      errors.push(error);
    }
    try {
      await connection.close();
    } catch (error) {
      errors.push(error);
    } finally {
      if (this.connection === connection) {
        this.connection = null;
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, "NATS connection drain and close failed");
  }
  assertNotDraining() {
    if (this.drainPromise !== null) {
      throw new DrainingConnectionError();
    }
  }
  isClosed() {
    return this.connection === null || this.connection.isClosed();
  }
};

// ../packages/errors/src/domains/core/NotFoundError.ts
var NotFoundError = class extends statusError(404) {
};

// ../packages/errors/src/domains/user/UnknownUserError.ts
var UnknownUserError = class extends NotFoundError {
  constructor() {
    super({ code: APIErrorCodes.UNKNOWN_USER });
  }
};

// src/api/constants/Core.ts
var SYSTEM_USER_ID = createUserID(0n);
var SYNTHETIC_USER_IDS = [SYSTEM_USER_ID, createUserID(DELETED_USER_ID)];
function isSyntheticUserId(userId) {
  return SYNTHETIC_USER_IDS.includes(userId);
}
function assertMutableUserId(userId) {
  if (isSyntheticUserId(userId)) {
    throw new UnknownUserError();
  }
}

// ../packages/constants/src/Core.ts
var FLUXER_EPOCH = 14200704e5;
var ADMIN_OAUTH2_APPLICATION_ID = 1234567890123456789n;
var DeletionReasons = {
  USER_REQUESTED: 1,
  OTHER: 2,
  SPAM: 3,
  CHEATING_OR_EXPLOITATION: 4,
  COORDINATED_RAIDING: 5,
  AUTOMATION_OR_SELFBOT: 6,
  NONCONSENSUAL_SEXUAL_CONTENT: 7,
  SCAM_OR_SOCIAL_ENGINEERING: 8,
  CHILD_SEXUAL_CONTENT: 9,
  PRIVACY_VIOLATION_OR_DOXXING: 10,
  HARASSMENT_OR_BULLYING: 11,
  PAYMENT_FRAUD: 12,
  CHILD_SAFETY_VIOLATION: 13,
  BILLING_DISPUTE_OR_ABUSE: 14,
  UNSOLICITED_EXPLICIT_CONTENT: 15,
  GRAPHIC_VIOLENCE: 16,
  BAN_EVASION: 17,
  TOKEN_OR_CREDENTIAL_SCAM: 18,
  INACTIVITY: 19,
  HATE_SPEECH_OR_EXTREMIST_CONTENT: 20,
  MALICIOUS_LINKS_OR_MALWARE: 21,
  IMPERSONATION_OR_FAKE_IDENTITY: 22,
  THREATS_OR_VIOLENT_SPEECH: 23,
  VIOLENT_EXTREMISM: 24,
  SELF_HARM_PROMOTION: 25,
  SEXUAL_CONTENT_PLACEMENT: 26,
  ILLEGAL_GOODS_OR_ACTIVITY: 27,
  HARMFUL_DECEPTION: 28,
  REPORTING_ABUSE: 29,
  UNDERAGE_ACCOUNT: 30,
  COPYRIGHT: 31,
  BELOW_MINIMUM_AGE: 32,
  UNCLAIMED_ACCOUNT_ABANDONED: 33,
  LEGACY_BILLING_DISPUTE: 34,
  FICTIONAL_MINOR_SEXUAL_CONTENT: 35
};

// ../packages/errors/src/domains/core/ForbiddenError.ts
var ForbiddenError = class extends statusError(403) {
};

// ../packages/snowflake/src/Snowflake.ts
var FLUXER_EPOCH2 = BigInt(FLUXER_EPOCH);
var WORKER_ID_BITS = 10n;
var SEQUENCE_BITS = 12n;
var WORKER_ID_SHIFT = SEQUENCE_BITS;
var TIMESTAMP_SHIFT = WORKER_ID_BITS + SEQUENCE_BITS;
var MAX_WORKER_ID = (1n << WORKER_ID_BITS) - 1n;
var MAX_SEQUENCE = (1n << SEQUENCE_BITS) - 1n;
var MAX_FUTURE_DRIFT_MS = 864e5;
function resolveSnowflakeGeneratorOptions(workerIdOrOptions) {
  if (typeof workerIdOrOptions === "number") {
    return {
      workerId: workerIdOrOptions,
      now: Date.now
    };
  }
  if (workerIdOrOptions == null) {
    return {
      workerId: 0,
      now: Date.now
    };
  }
  return {
    workerId: workerIdOrOptions.workerId ?? 0,
    now: workerIdOrOptions.now ?? Date.now
  };
}
function assertValidWorkerId(workerId) {
  if (!Number.isInteger(workerId)) {
    throw new Error(`Worker ID must be between 0 and ${MAX_WORKER_ID}`);
  }
  const workerIdBigInt = BigInt(workerId);
  if (workerIdBigInt < 0n || workerIdBigInt > MAX_WORKER_ID) {
    throw new Error(`Worker ID must be between 0 and ${MAX_WORKER_ID}`);
  }
  return workerIdBigInt;
}
function assertValidSequence(sequence) {
  if (!Number.isInteger(sequence)) {
    throw new Error(`Sequence must be between 0 and ${MAX_SEQUENCE}`);
  }
  const sequenceBigInt = BigInt(sequence);
  if (sequenceBigInt < 0n || sequenceBigInt > MAX_SEQUENCE) {
    throw new Error(`Sequence must be between 0 and ${MAX_SEQUENCE}`);
  }
  return sequenceBigInt;
}
function assertValidRelativeTimestamp(relativeTimestamp) {
  if (relativeTimestamp < 0n) {
    throw new Error("Timestamp must be on or after the Zuno epoch");
  }
}
function toRelativeTimestamp(timestamp) {
  const timestampBigInt = BigInt(timestamp);
  const relativeTimestamp = timestampBigInt - FLUXER_EPOCH2;
  assertValidRelativeTimestamp(relativeTimestamp);
  return relativeTimestamp;
}
function toEpochTimestamp(relativeTimestamp) {
  return relativeTimestamp + FLUXER_EPOCH2;
}
function createSnowflakeBigInt(relativeTimestamp, workerId, sequence) {
  return relativeTimestamp << TIMESTAMP_SHIFT | workerId << WORKER_ID_SHIFT | sequence;
}
function getTimestampFromNow(now) {
  return BigInt(now()) - FLUXER_EPOCH2;
}
var SnowflakeGenerator = class {
  workerId;
  now;
  sequence = 0n;
  lastTimestamp = -1n;
  constructor(workerIdOrOptions = 0) {
    const options = resolveSnowflakeGeneratorOptions(workerIdOrOptions);
    this.workerId = assertValidWorkerId(options.workerId);
    this.now = options.now;
  }
  generate() {
    let timestamp = getTimestampFromNow(this.now);
    if (timestamp < this.lastTimestamp) {
      timestamp = this.lastTimestamp;
    }
    assertValidRelativeTimestamp(timestamp);
    let sequence = 0n;
    if (timestamp === this.lastTimestamp) {
      sequence = this.sequence + 1n & MAX_SEQUENCE;
      if (sequence === 0n) {
        timestamp = this.waitUntilNextTimestamp();
      }
    }
    const snowflake = createSnowflakeBigInt(timestamp, this.workerId, sequence);
    this.sequence = sequence;
    this.lastTimestamp = timestamp;
    return snowflake;
  }
  waitUntilNextTimestamp() {
    let timestamp = getTimestampFromNow(this.now);
    while (timestamp <= this.lastTimestamp) {
      timestamp = getTimestampFromNow(this.now);
    }
    return timestamp;
  }
};
var defaultGenerator = null;
function createSnowflakeGenerator(options = {}) {
  return new SnowflakeGenerator(options);
}
function generateSnowflake(workerIdOrOptions) {
  if (workerIdOrOptions !== void 0) {
    return new SnowflakeGenerator(workerIdOrOptions).generate();
  }
  if (!defaultGenerator) {
    defaultGenerator = createSnowflakeGenerator();
  }
  return defaultGenerator.generate();
}
function createSnowflake(options) {
  const workerId = assertValidWorkerId(options.workerId ?? 0);
  const sequence = assertValidSequence(options.sequence ?? 0);
  const relativeTimestamp = toRelativeTimestamp(options.timestamp);
  return createSnowflakeBigInt(relativeTimestamp, workerId, sequence);
}
function snowflakeToDate(snowflake) {
  return new Date(Number(toEpochTimestamp(snowflake >> TIMESTAMP_SHIFT)));
}
function isValidSnowflake(value) {
  if (typeof value !== "bigint") {
    return false;
  }
  if (value < 0n) {
    return false;
  }
  const timestamp = toEpochTimestamp(value >> TIMESTAMP_SHIFT);
  const timestampNumber = Number(timestamp);
  if (timestampNumber > Date.now() + MAX_FUTURE_DRIFT_MS) {
    return false;
  }
  return true;
}
function createSnowflakeFromTimestamp(timestamp, workerId = 0) {
  return createSnowflake({ timestamp, workerId });
}

// src/api/utils/JsonBoundaryUtils.ts
function isJsonRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseJsonUnknown(text) {
  const parsed = JSON.parse(text);
  return parsed;
}
function parseJsonRecord(text) {
  return parseJsonWithGuard(text, isJsonRecord);
}
function parseJsonArray(text) {
  return parseJsonWithGuard(text, Array.isArray);
}
function parseJsonWithGuard(text, guard) {
  try {
    const parsed = parseJsonUnknown(text);
    return guard(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function isStringArray(value) {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}
function parseJsonOrNull(raw) {
  try {
    return parseJsonUnknown(raw);
  } catch {
    return null;
  }
}

// src/api/limits/InstancePremiumModeCache.ts
var cachedPremiumMode = "everyone";
function getCachedInstancePremiumMode() {
  return cachedPremiumMode;
}
function setCachedInstancePremiumMode(mode) {
  cachedPremiumMode = mode;
}

// ../packages/errors/src/domains/user/AccountLimitedError.ts
var AccountLimitedError = class extends ForbiddenError {
  constructor() {
    super({ code: APIErrorCodes.ACCOUNT_LIMITED });
  }
};

// src/api/user/AccountLimit.ts
function isAccountLimitExempt(user) {
  return user.isBot || user.isSystem || (user.flags & UserFlags.STAFF) !== 0n || (user.flags & UserFlags.LIMIT_EXEMPT) !== 0n;
}
function isAccountLimited(user) {
  return (user.flags & UserFlags.ACCOUNT_LIMITED) !== 0n && !isAccountLimitExempt(user);
}
function assertAccountNotLimited(user) {
  if (isAccountLimited(user)) {
    throw new AccountLimitedError();
  }
}

// ../packages/constants/src/EnforcementReasons.ts
var ACCOUNT_DELETION_MIN_DAYS = 14;
var ENFORCEMENT_APPEAL_WINDOW_DAYS = 60;
var ENFORCEMENT_CLOSURE_MIN_DAYS = ENFORCEMENT_APPEAL_WINDOW_DAYS + ACCOUNT_DELETION_MIN_DAYS;
var HARASSMENT_ANCHOR = "1-harassment-threats-and-privacy";
var VIOLENCE_ANCHOR = "3-violence-extremism-and-self-harm";
var SEXUAL_CONTENT_ANCHOR = "4-sexual-content-and-protection-of-minors";
var ILLEGAL_ACTIVITY_ANCHOR = "5-illegal-and-dangerous-activity";
var SERVICE_ABUSE_ANCHOR = "6-spam-and-service-abuse";
function guidelinesRule(anchor, showOnNetworkScreen) {
  return { policy: "guidelines", anchor, barsNewAccounts: true, showOnNetworkScreen };
}
var ENFORCEMENT_RULES = {
  spam: guidelinesRule(SERVICE_ABUSE_ANCHOR, true),
  service_abuse: guidelinesRule(SERVICE_ABUSE_ANCHOR, true),
  raids: guidelinesRule(HARASSMENT_ANCHOR, true),
  automation: guidelinesRule(SERVICE_ABUSE_ANCHOR, true),
  intimate_images: guidelinesRule(HARASSMENT_ANCHOR, false),
  fraud: guidelinesRule(ILLEGAL_ACTIVITY_ANCHOR, false),
  child_safety: guidelinesRule(SEXUAL_CONTENT_ANCHOR, false),
  privacy: guidelinesRule(HARASSMENT_ANCHOR, false),
  harassment: guidelinesRule(HARASSMENT_ANCHOR, false),
  payments: {
    policy: "terms",
    anchor: "4-4-failed-payments-and-disputes",
    barsNewAccounts: true,
    showOnNetworkScreen: false
  },
  unwanted_sexual_content: guidelinesRule(HARASSMENT_ANCHOR, false),
  violent_content: guidelinesRule(VIOLENCE_ANCHOR, true),
  ban_evasion: guidelinesRule(SERVICE_ABUSE_ANCHOR, false),
  hate: guidelinesRule("2-hate-and-discrimination", false),
  malware: guidelinesRule(ILLEGAL_ACTIVITY_ANCHOR, false),
  impersonation: guidelinesRule(SERVICE_ABUSE_ANCHOR, true),
  threats: guidelinesRule(HARASSMENT_ANCHOR, false),
  violent_extremism: guidelinesRule(VIOLENCE_ANCHOR, false),
  self_harm: guidelinesRule(VIOLENCE_ANCHOR, false),
  adult_content: guidelinesRule(SEXUAL_CONTENT_ANCHOR, true),
  fictional_minor_sexual_content: guidelinesRule(SEXUAL_CONTENT_ANCHOR, false),
  illegal_activity: guidelinesRule(ILLEGAL_ACTIVITY_ANCHOR, false),
  harmful_deception: guidelinesRule("7-harmful-deception-and-manipulated-media", false),
  report_abuse: guidelinesRule("8-reporting", true),
  age_requirement: {
    policy: "terms",
    anchor: "1-agreement-and-eligibility",
    barsNewAccounts: false,
    showOnNetworkScreen: false
  },
  copyright: { policy: "terms", anchor: "3-4-copyright", barsNewAccounts: true, showOnNetworkScreen: true }
};
var RESTRICTED_KINDS = ["suspension", "content_removal"];
var PAYMENT_KINDS = ["warning", "suspension", "closure", "feature_limit"];
var ENFORCEMENT_REASONS = {
  [DeletionReasons.SPAM]: { rule: "spam", handling: "standard", kinds: "any" },
  [DeletionReasons.CHEATING_OR_EXPLOITATION]: { rule: "service_abuse", handling: "standard", kinds: "any" },
  [DeletionReasons.COORDINATED_RAIDING]: { rule: "raids", handling: "standard", kinds: "any" },
  [DeletionReasons.AUTOMATION_OR_SELFBOT]: { rule: "automation", handling: "standard", kinds: "any" },
  [DeletionReasons.NONCONSENSUAL_SEXUAL_CONTENT]: { rule: "intimate_images", handling: "protected", kinds: "any" },
  [DeletionReasons.SCAM_OR_SOCIAL_ENGINEERING]: { rule: "fraud", handling: "standard", kinds: "any" },
  [DeletionReasons.CHILD_SEXUAL_CONTENT]: { rule: "child_safety", handling: "restricted", kinds: RESTRICTED_KINDS },
  [DeletionReasons.PRIVACY_VIOLATION_OR_DOXXING]: { rule: "privacy", handling: "protected", kinds: "any" },
  [DeletionReasons.HARASSMENT_OR_BULLYING]: { rule: "harassment", handling: "protected", kinds: "any" },
  [DeletionReasons.PAYMENT_FRAUD]: { rule: "payments", handling: "standard", kinds: PAYMENT_KINDS },
  [DeletionReasons.CHILD_SAFETY_VIOLATION]: { rule: "child_safety", handling: "restricted", kinds: RESTRICTED_KINDS },
  [DeletionReasons.BILLING_DISPUTE_OR_ABUSE]: { rule: "payments", handling: "standard", kinds: PAYMENT_KINDS },
  [DeletionReasons.UNSOLICITED_EXPLICIT_CONTENT]: {
    rule: "unwanted_sexual_content",
    handling: "protected",
    kinds: "any"
  },
  [DeletionReasons.GRAPHIC_VIOLENCE]: { rule: "violent_content", handling: "standard", kinds: "any" },
  [DeletionReasons.BAN_EVASION]: {
    rule: "ban_evasion",
    handling: "standard",
    kinds: ["warning", "suspension", "closure"]
  },
  [DeletionReasons.TOKEN_OR_CREDENTIAL_SCAM]: { rule: "fraud", handling: "standard", kinds: "any" },
  [DeletionReasons.HATE_SPEECH_OR_EXTREMIST_CONTENT]: { rule: "hate", handling: "standard", kinds: "any" },
  [DeletionReasons.MALICIOUS_LINKS_OR_MALWARE]: { rule: "malware", handling: "standard", kinds: "any" },
  [DeletionReasons.IMPERSONATION_OR_FAKE_IDENTITY]: { rule: "impersonation", handling: "standard", kinds: "any" },
  [DeletionReasons.THREATS_OR_VIOLENT_SPEECH]: { rule: "threats", handling: "protected", kinds: "any" },
  [DeletionReasons.VIOLENT_EXTREMISM]: { rule: "violent_extremism", handling: "restricted", kinds: RESTRICTED_KINDS },
  [DeletionReasons.SELF_HARM_PROMOTION]: {
    rule: "self_harm",
    handling: "standard",
    kinds: ["warning", "suspension", "content_removal", "profile_reset", "community_removal"]
  },
  [DeletionReasons.SEXUAL_CONTENT_PLACEMENT]: { rule: "adult_content", handling: "standard", kinds: "any" },
  [DeletionReasons.ILLEGAL_GOODS_OR_ACTIVITY]: { rule: "illegal_activity", handling: "standard", kinds: "any" },
  [DeletionReasons.HARMFUL_DECEPTION]: { rule: "harmful_deception", handling: "standard", kinds: "any" },
  [DeletionReasons.REPORTING_ABUSE]: {
    rule: "report_abuse",
    handling: "standard",
    kinds: ["warning", "feature_limit", "suspension"]
  },
  [DeletionReasons.UNDERAGE_ACCOUNT]: { rule: "age_requirement", handling: "standard", kinds: ["closure"] },
  [DeletionReasons.COPYRIGHT]: {
    rule: "copyright",
    handling: "standard",
    kinds: ["warning", "content_removal", "profile_reset", "community_removal"]
  },
  [DeletionReasons.LEGACY_BILLING_DISPUTE]: { rule: "payments", handling: "standard", kinds: PAYMENT_KINDS },
  [DeletionReasons.FICTIONAL_MINOR_SEXUAL_CONTENT]: {
    rule: "fictional_minor_sexual_content",
    handling: "standard",
    kinds: "any"
  }
};
var ENFORCEMENT_SPAMMER_LIMIT_RULES = /* @__PURE__ */ new Set([
  "spam",
  "automation",
  "fraud",
  "malware"
]);
var ENFORCEMENT_LIMIT_RULES = {
  direct_messages: ENFORCEMENT_SPAMMER_LIMIT_RULES,
  reports: /* @__PURE__ */ new Set(["report_abuse"]),
  purchases: /* @__PURE__ */ new Set(["payments"])
};
var ACCOUNT_KINDS = /* @__PURE__ */ new Set(["suspension", "closure"]);
function isAccountKind(kind) {
  return ACCOUNT_KINDS.has(kind);
}
function isEnforcementReasonCode(code) {
  return code !== null && code !== void 0 && Object.hasOwn(ENFORCEMENT_REASONS, code);
}
function enforcementReasonOf(code) {
  return isEnforcementReasonCode(code) ? ENFORCEMENT_REASONS[code] : null;
}
var ENFORCEMENT_LIMITS = Object.keys(ENFORCEMENT_LIMIT_RULES);
function isEnforcementLimitAllowed(code, limit) {
  return ENFORCEMENT_LIMIT_RULES[limit].has(ENFORCEMENT_REASONS[code].rule);
}
function isEnforcementKindAllowed(code, kind) {
  const { kinds } = ENFORCEMENT_REASONS[code];
  if (kinds !== "any" && !kinds.includes(kind)) return false;
  return kind !== "feature_limit" || ENFORCEMENT_LIMITS.some((limit) => isEnforcementLimitAllowed(code, limit));
}

// ../packages/date_utils/src/DateConstants.ts
var DEFAULT_LOCALE = Locales.EN_US;
var MS_PER_SECOND = 1e3;
var SECONDS_PER_MINUTE = 60;
var MINUTES_PER_HOUR = 60;
var HOURS_PER_DAY = 24;
var DAYS_PER_MONTH = 30;
var MS_PER_MINUTE = SECONDS_PER_MINUTE * MS_PER_SECOND;
var MS_PER_HOUR = MINUTES_PER_HOUR * MS_PER_MINUTE;
var MS_PER_DAY = HOURS_PER_DAY * MS_PER_HOUR;
var SECONDS_PER_HOUR = MINUTES_PER_HOUR * SECONDS_PER_MINUTE;
var SECONDS_PER_DAY = HOURS_PER_DAY * SECONDS_PER_HOUR;

// src/api/user/UserHelpers.ts
function isSsoUserWithoutPassword(user) {
  return user.passwordHash === null && user.traits.has("sso");
}
function isSsoLinkedUser(user) {
  return user.traits.has("sso");
}
function isEnforcementDeletion(user) {
  return user.enforcementDecisionId !== null || isEnforcementReasonCode(user.deletionReasonCode);
}
function isAccountClosed(user) {
  return (user.flags & UserFlags.DELETED) !== 0n || user.deletionStartedAt != null;
}
function isDeletionComplete(user) {
  return (user.flags & UserFlags.DELETED) !== 0n && user.pendingDeletionAt === null;
}
var FIELDS_CLEARED_ON_DELETION = [
  "email",
  "email_bounced",
  "password_hash",
  "password_last_changed_at",
  "totp_secret",
  "authenticator_types",
  "avatar_hash",
  "avatar_color",
  "banner_hash",
  "banner_color",
  "bio",
  "pronouns",
  "accent_color",
  "timezone",
  "date_of_birth",
  "attested_age_floor",
  "age_attested_at",
  "locale",
  "premium_flags",
  "hidden_profile_badges",
  "premium_type",
  "premium_since",
  "premium_until",
  "premium_gift_extension_ends_at",
  "premium_will_cancel",
  "premium_billing_cycle",
  "premium_lifetime_sequence",
  "premium_grace_ends_at",
  "stripe_subscription_id",
  "stripe_customer_id",
  "has_ever_purchased",
  "terms_agreed_at",
  "privacy_agreed_at",
  "last_active_at",
  "last_active_ip",
  "acls",
  "traits",
  "first_refund_at",
  "gift_inventory_server_seq",
  "gift_inventory_client_seq",
  "premium_onboarding_dismissed_at",
  "mention_flags",
  "last_voice_activity_sharing_change_at"
];
function deletedUserIdentity() {
  return {
    username: DELETED_USER_USERNAME,
    discriminator: DELETED_USER_DISCRIMINATOR,
    global_name: DELETED_USER_GLOBAL_NAME,
    email_verified: false,
    timezone_privacy_flags: ProfileFieldPrivacyFlags.EVERYONE,
    flags: UserFlags.DELETED
  };
}
function personalFieldsToClear(row) {
  const patch = {};
  for (const field of FIELDS_CLEARED_ON_DELETION) {
    const value = row[field];
    if (!value || value instanceof Set && value.size === 0) continue;
    patch[field] = null;
  }
  return patch;
}
function isTemporarilyBanned(user, now = Date.now()) {
  return (user.flags & UserFlags.DISABLED) !== 0n && user.tempBannedUntil != null && user.tempBannedUntil.getTime() > now;
}
function isAccountDisabled(user, now = Date.now()) {
  if ((user.flags & UserFlags.DISABLED) === 0n) return false;
  return user.tempBannedUntil == null || user.tempBannedUntil.getTime() > now;
}
function isHeldByDecision(user) {
  return user.enforcementDecisionId !== null && isSignInRefused(user);
}
function isSignInRefused(user) {
  return isAccountClosed(user) || isTemporarilyBanned(user);
}
function canOwnerRunBots(owner) {
  return !isAccountClosed(owner) && !isAccountDisabled(owner) && !isAccountLimited(owner);
}
function isContentHidden(user, messageId) {
  return user.contentHiddenSince !== null && snowflakeToDate(messageId) >= user.contentHiddenSince;
}
function isDirectDeliverySuppressed(user) {
  return !user.isBot && (user.flags & UserFlags.SPAMMER) === UserFlags.SPAMMER;
}
var PREMIUM_GRACE_PERIOD_MS = PREMIUM_GRACE_PERIOD_DAYS * MS_PER_DAY;
function getPremiumPaymentRecoveryGraceMs(billingCycle) {
  const days = billingCycle === "yearly" ? PREMIUM_PAYMENT_RECOVERY_GRACE_DAYS.yearly : PREMIUM_PAYMENT_RECOVERY_GRACE_DAYS.monthly;
  return days * MS_PER_DAY;
}
function getEffectivePremiumUntil(user) {
  const subUntil = user.premiumUntil?.getTime() ?? null;
  const giftUntil = user.premiumGiftExtensionEndsAt?.getTime() ?? null;
  if (subUntil == null && giftUntil == null) {
    return null;
  }
  const effectiveMs = Math.max(subUntil ?? 0, giftUntil ?? 0);
  return new Date(effectiveMs);
}
function getPaidPremiumAccessEndsAt(user) {
  const effective = getEffectivePremiumUntil(user);
  if (effective == null) {
    return null;
  }
  const graceEndsMs = user.premiumGraceEndsAt?.getTime() ?? effective.getTime() + PREMIUM_GRACE_PERIOD_MS;
  return new Date(Math.max(effective.getTime(), graceEndsMs));
}
function checkHasActivePaidPremium(user) {
  if (user.premiumType == null || user.premiumType <= 0) {
    return false;
  }
  const endsAt = getPaidPremiumAccessEndsAt(user);
  return endsAt == null || Date.now() <= endsAt.getTime();
}
function checkIsPremium(user) {
  if (Config.instance.selfHosted && getCachedInstancePremiumMode() === "everyone") {
    return true;
  }
  if (user.isBot) {
    return true;
  }
  if ((user.premiumFlags & PremiumFlags.PERKS_DISABLED) !== 0) {
    return false;
  }
  if ((user.premiumFlags & PremiumFlags.ENABLED_OVERRIDE) !== 0) {
    return true;
  }
  if (checkHasActivePaidPremium(user)) {
    return true;
  }
  return false;
}
function getBadgePremiumType(user) {
  if (user.premiumType != null && user.premiumType !== UserPremiumTypes.NONE) {
    return user.premiumType;
  }
  if ((user.premiumFlags & (PremiumFlags.ENABLED_OVERRIDE | PremiumFlags.PERKS_DISABLED)) === PremiumFlags.ENABLED_OVERRIDE) {
    return UserPremiumTypes.SUBSCRIPTION;
  }
  return void 0;
}
var PREMIUM_CLEAR_FIELDS = [
  "premium_type",
  "premium_since",
  "premium_until",
  "premium_gift_extension_ends_at",
  "premium_will_cancel",
  "premium_billing_cycle",
  "premium_grace_ends_at"
];
function shouldStripExpiredPremium(user) {
  if ((user.premiumType ?? 0) <= 0) {
    return false;
  }
  return !checkHasActivePaidPremium(user);
}
function mapExpiredPremiumFields(mapper) {
  const result = {};
  for (const field of PREMIUM_CLEAR_FIELDS) {
    result[field] = mapper(field);
  }
  return result;
}
function createPremiumClearPatch() {
  return mapExpiredPremiumFields(() => null);
}
function clearPerksSanitizedFlag(premiumFlags) {
  return premiumFlags & ~PremiumFlags.PERKS_SANITIZED;
}
var PROFILE_SUBSTRING_EXEMPT_FLAGS = UserFlags.STAFF;
function isProfileSubstringExempt(user) {
  return (user.flags & PROFILE_SUBSTRING_EXEMPT_FLAGS) !== 0n;
}

// src/api/instance/AttachmentAccessMode.ts
var cachedProxyAttachmentsThroughApi = null;
function isApiProxiedAttachments() {
  return cachedProxyAttachmentsThroughApi === true;
}
function setCachedProxyAttachmentsThroughApi(value) {
  cachedProxyAttachmentsThroughApi = value;
}

// ../packages/snowflake/src/SnowflakeUtils.ts
var FLUXER_EPOCH_NUMBER = Number(FLUXER_EPOCH2);
function extractTimestampWithEpoch(snowflake, epoch) {
  return Number((snowflake >> TIMESTAMP_SHIFT) + epoch);
}
function extractTimestamp(snowflake) {
  try {
    return extractTimestampWithEpoch(BigInt(snowflake), FLUXER_EPOCH2);
  } catch (_error) {
    return Number.NaN;
  }
}
function extractTimestampBigInt(snowflake) {
  return extractTimestampWithEpoch(snowflake, FLUXER_EPOCH2);
}

export {
  NotFoundError,
  UnknownUserError,
  SYSTEM_USER_ID,
  SYNTHETIC_USER_IDS,
  isSyntheticUserId,
  assertMutableUserId,
  readOptionalEnv,
  readOptionalIntegerEnv,
  requireIntegerInRange,
  NatsConnectionManager,
  FLUXER_EPOCH,
  ADMIN_OAUTH2_APPLICATION_ID,
  DeletionReasons,
  ForbiddenError,
  FLUXER_EPOCH2,
  TIMESTAMP_SHIFT,
  generateSnowflake,
  createSnowflake,
  snowflakeToDate,
  isValidSnowflake,
  createSnowflakeFromTimestamp,
  extractTimestamp,
  extractTimestampBigInt,
  isJsonRecord,
  parseJsonUnknown,
  parseJsonRecord,
  parseJsonArray,
  parseJsonWithGuard,
  isStringArray,
  parseJsonOrNull,
  getCachedInstancePremiumMode,
  setCachedInstancePremiumMode,
  isAccountLimitExempt,
  isAccountLimited,
  assertAccountNotLimited,
  ACCOUNT_DELETION_MIN_DAYS,
  ENFORCEMENT_APPEAL_WINDOW_DAYS,
  ENFORCEMENT_CLOSURE_MIN_DAYS,
  ENFORCEMENT_RULES,
  ENFORCEMENT_REASONS,
  isAccountKind,
  isEnforcementReasonCode,
  enforcementReasonOf,
  isEnforcementLimitAllowed,
  isEnforcementKindAllowed,
  MS_PER_SECOND,
  DAYS_PER_MONTH,
  MS_PER_MINUTE,
  MS_PER_HOUR,
  MS_PER_DAY,
  isSsoUserWithoutPassword,
  isSsoLinkedUser,
  isEnforcementDeletion,
  isAccountClosed,
  isDeletionComplete,
  deletedUserIdentity,
  personalFieldsToClear,
  isTemporarilyBanned,
  isAccountDisabled,
  isHeldByDecision,
  isSignInRefused,
  canOwnerRunBots,
  isContentHidden,
  isDirectDeliverySuppressed,
  getPremiumPaymentRecoveryGraceMs,
  getEffectivePremiumUntil,
  getPaidPremiumAccessEndsAt,
  checkHasActivePaidPremium,
  checkIsPremium,
  getBadgePremiumType,
  shouldStripExpiredPremium,
  createPremiumClearPatch,
  clearPerksSanitizedFlag,
  isProfileSubstringExempt,
  isApiProxiedAttachments,
  setCachedProxyAttachmentsThroughApi
};
//# sourceMappingURL=chunk-3EKAULY3.js.map
