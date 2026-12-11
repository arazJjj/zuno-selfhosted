// SPDX-License-Identifier: AGPL-3.0-or-later

// src/api/Config.ts
import { availableParallelism } from "node:os";

// src/api/utils/IpRangeUtils.ts
import { isIP } from "node:net";

// ../packages/ip_utils/src/IpAddress.ts
import { isIPv4, isIPv6 } from "node:net";
var SAME_IP_DECISION_KEY_OPTIONS = {
  ipv4PrefixLength: "exact",
  ipv6PrefixLength: 64
};
var RESERVED_IPV4_RANGES = [
  [0, 8],
  [167772160, 8],
  [1681915904, 10],
  [2130706432, 8],
  [2851995648, 16],
  [2886729728, 12],
  [3221225472, 24],
  [3221225984, 24],
  [3232235520, 16],
  [3323068416, 15],
  [3325256704, 24],
  [3405803776, 24],
  [3758096384, 4],
  [4026531840, 4]
];
function stripIpv6Brackets(value) {
  if (value.startsWith("[") && value.endsWith("]")) {
    return value.slice(1, -1);
  }
  return value;
}
function stripIpv6ZoneIdentifier(value) {
  const zoneIndex = value.indexOf("%");
  if (zoneIndex === -1) {
    return value;
  }
  const addressPart = value.slice(0, zoneIndex);
  if (!addressPart.includes(":")) {
    return value;
  }
  return addressPart;
}
function normalizeIpv6(value) {
  if (!isIPv6(value)) {
    return value;
  }
  try {
    const hostname = new URL(`http://[${value}]`).hostname;
    if (hostname.startsWith("[") && hostname.endsWith("]")) {
      return hostname.slice(1, -1);
    }
    return hostname;
  } catch {
    return value;
  }
}
function getAddressFamily(value) {
  if (isIPv4(value)) {
    return "ipv4";
  }
  if (isIPv6(value)) {
    return "ipv6";
  }
  return null;
}
function normalizeIpString(value) {
  const trimmed = value.trim();
  const withoutBrackets = stripIpv6Brackets(trimmed);
  const withoutZone = stripIpv6ZoneIdentifier(withoutBrackets);
  return normalizeIpv6(withoutZone);
}
function parseIpAddress(value) {
  const normalized = normalizeIpString(value);
  const family = getAddressFamily(normalized);
  if (!family) {
    return null;
  }
  return {
    raw: value,
    normalized,
    family
  };
}
function canonicalizeIpAddress(value) {
  const parsed = parseIpAddress(value);
  if (!parsed) {
    return null;
  }
  if (parsed.family === "ipv4") {
    return parsed.normalized;
  }
  return getIpv4MappedIpv6(expandIpv6ToGroups(parsed.normalized)) ?? parsed.normalized;
}
function isValidIp(value) {
  return parseIpAddress(value) !== null;
}
function maskIpForDisplay(ip) {
  const parsed = ip === null ? null : parseIpAddress(ip);
  if (!parsed) {
    return null;
  }
  if (parsed.family === "ipv4") {
    return maskIpv4ForDisplay(parsed.normalized);
  }
  return maskIpv6ForDisplay(parsed.normalized);
}
function expandIpv6ToGroups(address) {
  const halves = address.split("::");
  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - left.length - right.length;
    const middle = Array(missing).fill("0000");
    return [...left, ...middle, ...right].map((g) => g.padStart(4, "0"));
  }
  return address.split(":").map((g) => g.padStart(4, "0"));
}
function isIpv4MappedIpv6Groups(groups) {
  return groups[0] === "0000" && groups[1] === "0000" && groups[2] === "0000" && groups[3] === "0000" && groups[4] === "0000" && groups[5] === "ffff";
}
function ipv4FromMappedIpv6Groups(groups) {
  const hi = parseInt(groups[6], 16);
  const lo = parseInt(groups[7], 16);
  const a = hi >> 8 & 255;
  const b = hi & 255;
  const c = lo >> 8 & 255;
  const d = lo & 255;
  return `${a}.${b}.${c}.${d}`;
}
function maskIpv4ForDisplay(address) {
  const octets = parseIpv4Octets(address);
  if (!octets) {
    return null;
  }
  return `${octets[0]}.${octets[1]}.${octets[2]}.x`;
}
function maskIpv6ForDisplay(address) {
  const groups = expandIpv6ToGroups(address);
  const mappedIpv4 = isIpv4MappedIpv6Groups(groups) ? ipv4FromMappedIpv6Groups(groups) : null;
  if (mappedIpv4) {
    return maskIpv4ForDisplay(mappedIpv4) ?? "x.x.x.x";
  }
  return getIpv6NetworkKey(address, 64);
}
function assertPrefixLength(prefixLength, maxBits) {
  if (!Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > maxBits) {
    throw new RangeError(`Prefix length must be an integer between 0 and ${maxBits}`);
  }
}
function getIpv4NetworkKey(address, prefixLength) {
  if (prefixLength === "exact") {
    return address;
  }
  assertPrefixLength(prefixLength, 32);
  const octets = address.split(".").map((octet) => Number.parseInt(octet, 10));
  let value = 0;
  for (const octet of octets) {
    value = value << 8 | octet;
  }
  const shift = 32 - prefixLength;
  const mask = prefixLength === 0 ? 0 : 4294967295 << shift >>> 0;
  const network = value & mask;
  return `${network >>> 24 & 255}.${network >>> 16 & 255}.${network >>> 8 & 255}.${network & 255}/${prefixLength}`;
}
function getIpv6NetworkKey(address, prefixLength) {
  if (prefixLength === "exact") {
    return address;
  }
  assertPrefixLength(prefixLength, 128);
  const groups = expandIpv6ToGroups(address);
  let remainingBits = prefixLength;
  const maskedGroups = groups.map((group) => {
    if (remainingBits >= 16) {
      remainingBits -= 16;
      return group;
    }
    if (remainingBits <= 0) {
      return "0000";
    }
    const value = parseInt(group, 16);
    const mask = (65535 << 16 - remainingBits & 65535) >>> 0;
    remainingBits = 0;
    return (value & mask).toString(16).padStart(4, "0");
  });
  const normalized = normalizeIpv6(maskedGroups.join(":"));
  return `${normalized}/${prefixLength}`;
}
function getIpNetworkKey(ip, options) {
  const parsed = parseIpAddress(ip);
  if (!parsed) {
    return null;
  }
  if (parsed.family === "ipv4") {
    return getIpv4NetworkKey(parsed.normalized, options.ipv4PrefixLength);
  }
  const groups = expandIpv6ToGroups(parsed.normalized);
  if (isIpv4MappedIpv6Groups(groups)) {
    return getIpv4NetworkKey(ipv4FromMappedIpv6Groups(groups), options.ipv4PrefixLength);
  }
  return getIpv6NetworkKey(parsed.normalized, options.ipv6PrefixLength);
}
function getSameIpDecisionKey(ip) {
  return getIpNetworkKey(ip, SAME_IP_DECISION_KEY_OPTIONS);
}
function parseIpv4Octets(address) {
  if (!isIPv4(address)) {
    return null;
  }
  const octets = address.split(".").map((octet) => Number.parseInt(octet, 10));
  return octets.length === 4 && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) ? octets : null;
}
function isIpv4InCidr(octets, base, prefixLength) {
  const value = (octets[0] << 24 | octets[1] << 16 | octets[2] << 8 | octets[3]) >>> 0;
  const shift = 32 - prefixLength;
  const mask = prefixLength === 0 ? 0 : 4294967295 << shift >>> 0;
  return (value & mask) >>> 0 === (base & mask) >>> 0;
}
function isPublicIpv4Address(address) {
  const octets = parseIpv4Octets(address);
  if (!octets) {
    return false;
  }
  return !RESERVED_IPV4_RANGES.some(([base, prefixLength]) => isIpv4InCidr(octets, base, prefixLength));
}
function getIpv4MappedIpv6(groups) {
  if (!isIpv4MappedIpv6Groups(groups)) {
    return null;
  }
  return ipv4FromMappedIpv6Groups(groups);
}
function isPublicIpv6Address(address) {
  const groups = expandIpv6ToGroups(address);
  const mappedIpv4 = getIpv4MappedIpv6(groups);
  if (mappedIpv4) {
    return isPublicIpv4Address(mappedIpv4);
  }
  const first = Number.parseInt(groups[0], 16);
  const second = Number.parseInt(groups[1], 16);
  if ((first & 57344) !== 8192) {
    return false;
  }
  return first !== 8193 || second !== 3512;
}
function isPublicIpAddress(ip) {
  const parsed = parseIpAddress(ip);
  if (!parsed) {
    return false;
  }
  if (parsed.family === "ipv4") {
    return isPublicIpv4Address(parsed.normalized);
  }
  return isPublicIpv6Address(parsed.normalized);
}
function isLoopbackIpv4Address(address) {
  const octets = parseIpv4Octets(address);
  if (!octets) {
    return false;
  }
  return isIpv4InCidr(octets, 2130706432, 8);
}
function isLoopbackIpAddress(ip) {
  const parsed = parseIpAddress(ip);
  if (!parsed) {
    return false;
  }
  if (parsed.family === "ipv4") {
    return isLoopbackIpv4Address(parsed.normalized);
  }
  const groups = expandIpv6ToGroups(parsed.normalized);
  const mappedIpv4 = getIpv4MappedIpv6(groups);
  if (mappedIpv4) {
    return isLoopbackIpv4Address(mappedIpv4);
  }
  return groups.length === 8 && groups.slice(0, 7).every((group) => group === "0000") && groups[7] === "0001";
}
function getSubnet(ip) {
  return getIpNetworkKey(ip, {
    ipv4PrefixLength: 24,
    ipv6PrefixLength: 48
  });
}
function ipToBytes(address) {
  const normalized = stripIpv6Brackets(address.trim().toLowerCase());
  if (isIPv4(normalized)) return { family: "ipv4", bytes: Uint8Array.from(normalized.split(".").map(Number)) };
  if (!isIPv6(normalized)) {
    return null;
  }
  let head = normalized;
  let embeddedIpv4Octets = null;
  const lastColonIndex = head.lastIndexOf(":");
  const trailing = head.slice(lastColonIndex + 1);
  if (trailing.includes(".")) {
    if (!isIPv4(trailing)) {
      return null;
    }
    embeddedIpv4Octets = trailing.split(".").map((part) => Number.parseInt(part, 10));
    head = `${head.slice(0, lastColonIndex + 1)}0:0`;
  }
  let groups;
  if (head.indexOf("::") === -1) {
    groups = head.split(":");
    if (groups.length !== 8) {
      return null;
    }
  } else {
    const [beforePart, afterPart] = head.split("::");
    const before = beforePart.length > 0 ? beforePart.split(":") : [];
    const after = afterPart.length > 0 ? afterPart.split(":") : [];
    const missing = 8 - before.length - after.length;
    if (missing < 1) {
      return null;
    }
    groups = [...before, ...new Array(missing).fill("0"), ...after];
  }
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 8; index += 1) {
    const value = parseHexGroup(groups[index]);
    if (value === null) {
      return null;
    }
    bytes[index * 2] = value >> 8 & 255;
    bytes[index * 2 + 1] = value & 255;
  }
  if (embeddedIpv4Octets) {
    bytes[12] = embeddedIpv4Octets[0];
    bytes[13] = embeddedIpv4Octets[1];
    bytes[14] = embeddedIpv4Octets[2];
    bytes[15] = embeddedIpv4Octets[3];
  }
  return { family: "ipv6", bytes };
}
function parseHexGroup(value) {
  if (!value || !/^[0-9a-f]{1,4}$/.test(value)) {
    return null;
  }
  return Number.parseInt(value, 16);
}

// src/api/utils/IpRangeUtils.ts
var BIT_LENGTHS = {
  ipv4: 32,
  ipv6: 128
};
function bufferToBigInt(bytes) {
  let value = 0n;
  for (const byte of bytes) {
    value = value << 8n | BigInt(byte);
  }
  return value;
}
function formatNormalizedAddress(family, bytes) {
  if (family === "ipv4") {
    return Array.from(bytes.values()).join(".");
  }
  const groups = [];
  for (let i = 0; i < 16; i += 2) {
    const high = bytes[i];
    const low = bytes[i + 1];
    const value = high << 8 | low;
    groups.push(value.toString(16).padStart(4, "0"));
  }
  return groups.join(":");
}
function parseRange(value) {
  const normalized = normalizeIpString(value);
  if (!normalized) return null;
  const parsed = parseCIDR(normalized);
  if (!parsed) return null;
  const { family, address, prefixLength } = parsed;
  const totalBits = BIT_LENGTHS[family];
  const hostBits = totalBits - prefixLength;
  const baseValue = bufferToBigInt(address);
  const mask = hostBits === 0 ? 0n : (1n << BigInt(hostBits)) - 1n;
  const start = baseValue & ~mask;
  const end = baseValue | mask;
  return {
    type: "range",
    family,
    canonical: `${formatNormalizedAddress(family, address)}/${prefixLength}`,
    prefixLength,
    start,
    end
  };
}
function parseSingle(value) {
  const normalized = normalizeIpString(value);
  if (!normalized || normalized.includes("/")) return null;
  const parsed = parseIP(normalized);
  if (!parsed) return null;
  const resolved = resolveMappedIpv4(parsed);
  return {
    type: "single",
    family: resolved.family,
    canonical: formatNormalizedAddress(resolved.family, resolved.bytes),
    value: bufferToBigInt(resolved.bytes)
  };
}
function parseIP(value) {
  const ipWithoutZone = value.split("%", 1)[0].trim();
  if (!ipWithoutZone) return null;
  if (!isIP(ipWithoutZone)) return null;
  const parsed = ipToBytes(ipWithoutZone);
  if (!parsed) return null;
  const bytes = Buffer.from(parsed.bytes);
  return { family: parsed.family, bytes, mappedIpv4Bytes: parsed.family === "ipv6" ? extractMappedIpv4(bytes) : null };
}
function resolveMappedIpv4(parsed) {
  if (parsed.family === "ipv6" && parsed.mappedIpv4Bytes) {
    return { family: "ipv4", bytes: parsed.mappedIpv4Bytes };
  }
  return { family: parsed.family, bytes: parsed.bytes };
}
function extractMappedIpv4(bytes) {
  if (bytes.length !== 16) return null;
  for (let i = 0; i < 10; i++) {
    if (bytes[i] !== 0) return null;
  }
  if (bytes[10] !== 255 || bytes[11] !== 255) return null;
  return Buffer.from(bytes.subarray(12, 16));
}
function parseCIDR(cidr) {
  const trimmed = cidr.trim();
  if (!trimmed) return null;
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx === -1) return null;
  const ipPart = trimmed.slice(0, slashIdx).trim();
  const prefixPart = trimmed.slice(slashIdx + 1).trim();
  if (!ipPart || !prefixPart) return null;
  const prefixLength = Number(prefixPart);
  if (!Number.isInteger(prefixLength) || prefixLength < 0) return null;
  const parsed = parseIP(ipPart);
  if (!parsed) return null;
  let resolvedFamily = parsed.family;
  let resolvedAddress = Buffer.from(parsed.bytes);
  let resolvedPrefix = prefixLength;
  if (parsed.family === "ipv6" && parsed.mappedIpv4Bytes && prefixLength >= 96) {
    resolvedFamily = "ipv4";
    resolvedAddress = Buffer.from(parsed.mappedIpv4Bytes);
    resolvedPrefix = prefixLength - 96;
  }
  const maxPrefix = resolvedFamily === "ipv4" ? 32 : 128;
  if (resolvedPrefix > maxPrefix) return null;
  const network = Buffer.from(resolvedAddress);
  const fullBytes = Math.floor(resolvedPrefix / 8);
  const remainingBits = resolvedPrefix % 8;
  if (remainingBits > 0 && fullBytes < network.length) {
    const mask = 255 << 8 - remainingBits & 255;
    network[fullBytes] &= mask;
    for (let i = fullBytes + 1; i < network.length; i++) {
      network[i] = 0;
    }
  } else {
    for (let i = fullBytes; i < network.length; i++) {
      network[i] = 0;
    }
  }
  return {
    family: resolvedFamily,
    address: network,
    prefixLength: resolvedPrefix
  };
}
function parseIpBanEntry(value) {
  return parseRange(value) ?? parseSingle(value);
}
function tryParseSingleIp(value) {
  const parsed = parseIpBanEntry(value);
  return parsed?.type === "single" ? parsed : null;
}

// src/api/utils/UrlUtils.ts
function trimTrailingSlash(url) {
  return url.replace(/\/+$/u, "");
}

// ../packages/config/src/ConfigLoader.ts
import { createECDH } from "node:crypto";
import path from "node:path";

// ../packages/config/src/config_loader/ConfigObject.ts
function isConfigObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// ../packages/config/src/config_loader/EnvironmentOverrides.ts
import { readFileSync } from "node:fs";
var NAMED_FLUXER_ENV_OVERRIDES = {
  FLUXER_ENV: { path: ["env"] },
  FLUXER_BASE_DOMAIN: { path: ["domain", "base_domain"] },
  FLUXER_PUBLIC_ORIGIN: { path: ["domain", "public_origin"] },
  FLUXER_PUBLIC_SCHEME: { path: ["domain", "public_scheme"] },
  FLUXER_PUBLIC_PORT: { path: ["domain", "public_port"], parse: parseInteger },
  FLUXER_STATIC_CDN_DOMAIN: { path: ["domain", "static_cdn_domain"] },
  FLUXER_INVITE_DOMAIN: { path: ["domain", "invite_domain"] },
  FLUXER_GIFT_DOMAIN: { path: ["domain", "gift_domain"] },
  FLUXER_API_ENDPOINT: { path: ["endpoint_overrides", "api"] },
  FLUXER_API_CLIENT_ENDPOINT: { path: ["endpoint_overrides", "api_client"] },
  FLUXER_APP_ENDPOINT: { path: ["endpoint_overrides", "app"] },
  FLUXER_GATEWAY_ENDPOINT: { path: ["endpoint_overrides", "gateway"] },
  FLUXER_MEDIA_ENDPOINT: { path: ["endpoint_overrides", "media"] },
  FLUXER_STATIC_CDN_ENDPOINT: { path: ["endpoint_overrides", "static_cdn"] },
  FLUXER_ADMIN_ENDPOINT: { path: ["endpoint_overrides", "admin"] },
  FLUXER_MARKETING_ENDPOINT: { path: ["endpoint_overrides", "marketing"] },
  FLUXER_INVITE_ENDPOINT: { path: ["endpoint_overrides", "invite"] },
  FLUXER_GIFT_ENDPOINT: { path: ["endpoint_overrides", "gift"] },
  FLUXER_TRUST_CLIENT_IP_HEADER: { path: ["proxy", "trust_client_ip_header"], parse: parseBoolean },
  FLUXER_CLIENT_IP_HEADER_NAME: { path: ["proxy", "client_ip_header"] },
  FLUXER_CASSANDRA_HOSTS: { path: ["database", "cassandra", "hosts"], parse: parseCsv },
  FLUXER_CASSANDRA_PORT: { path: ["database", "cassandra", "port"], parse: parseInteger },
  FLUXER_CASSANDRA_KEYSPACE: { path: ["database", "cassandra", "keyspace"] },
  FLUXER_CASSANDRA_LOCAL_DC: { path: ["database", "cassandra", "local_dc"] },
  FLUXER_CASSANDRA_CONSISTENCY: { path: ["database", "cassandra", "consistency"] },
  FLUXER_CASSANDRA_SERIAL_CONSISTENCY: { path: ["database", "cassandra", "serial_consistency"] },
  FLUXER_CASSANDRA_USERNAME: { path: ["database", "cassandra", "username"] },
  FLUXER_CASSANDRA_PASSWORD: { path: ["database", "cassandra", "password"] },
  FLUXER_POSTGRES_URL: { path: ["database", "postgres", "url"] },
  FLUXER_POSTGRES_HOST: { path: ["database", "postgres", "host"] },
  FLUXER_POSTGRES_PORT: { path: ["database", "postgres", "port"], parse: parseInteger },
  FLUXER_POSTGRES_DATABASE: { path: ["database", "postgres", "database"] },
  FLUXER_POSTGRES_USERNAME: { path: ["database", "postgres", "username"] },
  FLUXER_POSTGRES_PASSWORD: { path: ["database", "postgres", "password"] },
  FLUXER_POSTGRES_SSL: { path: ["database", "postgres", "ssl"], parse: parseBoolean },
  FLUXER_POSTGRES_SSL_CA: { path: ["database", "postgres", "ssl_ca"] },
  FLUXER_POSTGRES_MAX_CONNECTIONS: { path: ["database", "postgres", "max_connections"], parse: parseInteger },
  FLUXER_POSTGRES_KV_TABLE: { path: ["database", "postgres", "kv_table"] },
  FLUXER_POSTGRES_PREPARED_STATEMENTS: { path: ["database", "postgres", "prepared_statements"], parse: parseBoolean },
  FLUXER_DATABASE_BACKEND: { path: ["database", "backend"] },
  FLUXER_KV_URL: { path: ["internal", "kv"] },
  FLUXER_KV_MODE: { path: ["internal", "kv_mode"] },
  FLUXER_KV_POSTGRES_MAX_CONNECTIONS: { path: ["internal", "kv_postgres", "max_connections"], parse: parseInteger },
  FLUXER_KV_POSTGRES_MAX_BYTES: { path: ["internal", "kv_postgres", "max_bytes"], parse: parseInteger },
  FLUXER_STORAGE_BACKEND: { path: ["storage", "backend"] },
  FLUXER_STORAGE_ROOT: { path: ["storage", "root"] },
  FLUXER_STORAGE_UPLOADS_TTL: { path: ["storage", "uploads_ttl"] },
  FLUXER_STORAGE_READ_ONLY: { path: ["storage", "read_only"], parse: parseBoolean },
  FLUXER_INTERNAL_MEDIA_PROXY_ENDPOINT: { path: ["internal", "media_proxy"] },
  FLUXER_S3_ENDPOINT: { path: ["s3", "endpoint"] },
  FLUXER_S3_PUBLIC_ENDPOINT: { path: ["s3", "presigned_url_base"] },
  FLUXER_S3_FORCE_PATH_STYLE: { path: ["s3", "force_path_style"], parse: parseBoolean },
  FLUXER_S3_REGION: { path: ["s3", "region"] },
  FLUXER_S3_ACCESS_KEY_ID: { path: ["s3", "access_key_id"] },
  FLUXER_S3_SECRET_ACCESS_KEY: { path: ["s3", "secret_access_key"] },
  FLUXER_S3_BUCKET_CDN: { path: ["s3", "buckets", "cdn"] },
  FLUXER_S3_BUCKET_UPLOADS: { path: ["s3", "buckets", "uploads"] },
  FLUXER_S3_BUCKET_REPORTS: { path: ["s3", "buckets", "reports"] },
  FLUXER_S3_BUCKET_HARVESTS: { path: ["s3", "buckets", "harvests"] },
  FLUXER_S3_STORE_ID: { path: ["s3", "store_id"] },
  FLUXER_S3_DUAL_STORE_ENABLED: { path: ["s3", "dual_store_enabled"], parse: parseBoolean },
  FLUXER_S3_FALLBACK_READS_ENABLED: { path: ["s3", "fallback_reads_enabled"], parse: parseBoolean },
  FLUXER_S3_FALLBACK_STORE_ID: { path: ["s3", "fallback", "store_id"] },
  FLUXER_S3_FALLBACK_ENDPOINT: { path: ["s3", "fallback", "endpoint"] },
  FLUXER_S3_FALLBACK_PUBLIC_ENDPOINT: { path: ["s3", "fallback", "presigned_url_base"] },
  FLUXER_S3_FALLBACK_FORCE_PATH_STYLE: { path: ["s3", "fallback", "force_path_style"], parse: parseBoolean },
  FLUXER_S3_FALLBACK_REGION: { path: ["s3", "fallback", "region"] },
  FLUXER_S3_FALLBACK_ACCESS_KEY_ID: { path: ["s3", "fallback", "access_key_id"] },
  FLUXER_S3_FALLBACK_SECRET_ACCESS_KEY: { path: ["s3", "fallback", "secret_access_key"] },
  FLUXER_S3_FALLBACK_BUCKET_MAP: { path: ["s3", "fallback", "bucket_map"] },
  FLUXER_NATS_URL: { path: ["services", "nats", "core_url"] },
  FLUXER_NATS_JETSTREAM_URL: { path: ["services", "nats", "jetstream_url"] },
  FLUXER_NATS_AUTH_TOKEN: { path: ["services", "nats", "auth_token"] },
  FLUXER_API_PORT: { path: ["services", "api", "port"], parse: parseInteger },
  FLUXER_API_METRICS_PORT: { path: ["services", "api", "metrics_port"], parse: parseInteger },
  FLUXER_API_ADMIN_SESSION_TOKENS: { path: ["services", "api", "admin_access", "session_tokens"] },
  FLUXER_API_ADMIN_KEY_MAX_DAYS: { path: ["services", "api", "admin_access", "api_key_max_days"], parse: parseInteger },
  FLUXER_API_ADMIN_SERVICE_KEY_IDS: { path: ["services", "api", "admin_access", "service_api_key_ids"], parse: parseCsv },
  FLUXER_API_HOST: { path: ["services", "api", "host"] },
  FLUXER_API_HEADERS_TIMEOUT_MS: { path: ["services", "api", "headers_timeout_ms"], parse: parseInteger },
  FLUXER_API_REQUEST_TIMEOUT_MS: { path: ["services", "api", "request_timeout_ms"], parse: parseInteger },
  FLUXER_API_MAX_INFLIGHT_REQUESTS: { path: ["services", "api", "max_inflight_requests"], parse: parseInteger },
  FLUXER_API_MAX_CONCURRENT_FORM_UPLOADS: {
    path: ["services", "api", "max_concurrent_form_uploads"],
    parse: parseInteger
  },
  FLUXER_API_AUTOMATED_MESSAGE_DELETION_DELAY_DAYS: {
    path: ["services", "api", "automated_message_deletion_delay_days"],
    parse: parseInteger
  },
  FLUXER_API_IP_BAN_EXEMPT_IPS: { path: ["services", "api", "ip_ban_exempt_ips"], parse: parseCsv },
  FLUXER_API_TRUSTED_CALLERS: { path: ["services", "api", "trusted_callers"], parse: parseJsonArray },
  FLUXER_API_PRESIGNED_ATTACHMENT_UPLOADS_ENABLED: {
    path: ["services", "api", "presigned_attachment_uploads_enabled"],
    parse: parseBoolean
  },
  FLUXER_API_PRESIGNED_HARVEST_DOWNLOADS_ENABLED: {
    path: ["services", "api", "presigned_harvest_downloads_enabled"],
    parse: parseBoolean
  },
  FLUXER_API_WORKER_MODE: { path: ["services", "api", "worker", "mode"] },
  FLUXER_API_WORKER_LANE: { path: ["services", "api", "worker", "lane"] },
  FLUXER_API_WORKER_TASK: { path: ["services", "api", "worker", "task"] },
  FLUXER_API_WORKER_ENABLE_CRON_SCHEDULER: {
    path: ["services", "api", "worker", "enable_cron_scheduler"],
    parse: parseBoolean
  },
  FLUXER_API_WORKER_METRICS_PORT: { path: ["services", "api", "worker", "metrics_port"], parse: parseInteger },
  FLUXER_API_EMBEDDED_WORKER: { path: ["services", "api", "worker", "embedded"], parse: parseBoolean },
  FLUXER_API_WORKER_LANE_CONCURRENCY_OVERRIDES: {
    path: ["services", "api", "worker", "lane_concurrency_overrides"],
    parse: parseJsonObject
  },
  FLUXER_API_STORAGE_CHANGE_FEED_ENABLED: {
    path: ["services", "api", "storage_change_feed", "enabled"],
    parse: parseBoolean
  },
  FLUXER_API_STORAGE_CHANGE_FEED_STREAM: { path: ["services", "api", "storage_change_feed", "stream"] },
  FLUXER_API_STORAGE_CHANGE_FEED_SKIP_BUCKETS: {
    path: ["services", "api", "storage_change_feed", "skip_buckets"],
    parse: parseBucketList
  },
  FLUXER_CASSANDRA_CAPTURE_MODE: {
    path: ["services", "api", "cassandra_write_capture", "mode"],
    parse: parseCaptureMode
  },
  FLUXER_CASSANDRA_CAPTURE_NATS_URL: { path: ["services", "api", "cassandra_write_capture", "nats_url"] },
  FLUXER_CASSANDRA_CAPTURE_AUTH_TOKEN: { path: ["services", "api", "cassandra_write_capture", "auth_token"] },
  FLUXER_CASSANDRA_CAPTURE_STREAM: { path: ["services", "api", "cassandra_write_capture", "stream"] },
  FLUXER_API_UNFURL_IGNORED_HOSTS: { path: ["services", "api", "unfurl_ignored_hosts"], parse: parseCsv },
  FLUXER_APP_ORIGIN_ALIASES: { path: ["services", "api", "app_origin_aliases"], parse: parseCsv },
  FLUXER_API_DISCOVERY_PUBLIC_ENDPOINT: { path: ["services", "api", "discovery_public_endpoint"] },
  FLUXER_API_DISCOVERY_TRANSPORT_ENDPOINT: { path: ["services", "api", "discovery_transport_endpoint"] },
  FLUXER_MEDIA_PROXY_SECRET_KEY: { path: ["services", "media_proxy", "secret_key"] },
  FLUXER_MEDIA_PROXY_UPLOAD_RELAY_ENDPOINT: { path: ["services", "media_proxy", "upload_relay", "endpoint"] },
  FLUXER_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64: { path: ["services", "media_proxy", "upload_relay", "secret_base64"] },
  FLUXER_MEDIA_PROXY_UPLOAD_RELAY_MAX_BODY_BYTES: {
    path: ["services", "media_proxy", "upload_relay", "max_body_bytes"],
    parse: parseInteger
  },
  FLUXER_MEDIA_PROXY_UPLOAD_RELAY_TOKEN_TTL_SECS: {
    path: ["services", "media_proxy", "upload_relay", "token_ttl_secs"],
    parse: parseInteger
  },
  FLUXER_MEDIA_PROXY_UPLOAD_RELAY_KEEP_DIRECT_COUNTRIES: {
    path: ["services", "media_proxy", "upload_relay", "keep_direct_countries"],
    parse: parseCsv
  },
  FLUXER_MEDIA_PROXY_ATTACHMENT_URL_SECRETS_BASE64: {
    path: ["services", "media_proxy", "attachment_urls", "secrets_base64"],
    parse: parseCsv
  },
  FLUXER_ADMIN_SECRET_KEY_BASE: { path: ["services", "admin", "secret_key_base"] },
  FLUXER_ADMIN_OAUTH_CLIENT_SECRET: { path: ["services", "admin", "oauth_client_secret"] },
  FLUXER_ADMIN_SESSION_TTL_HOURS: { path: ["services", "admin", "session_ttl_hours"], parse: parseInteger },
  FLUXER_ADMIN_SSO_ISSUER: { path: ["services", "admin", "sso", "issuer"] },
  FLUXER_ADMIN_SSO_CLIENT_ID: { path: ["services", "admin", "sso", "client_id"] },
  FLUXER_GATEWAY_RPC_AUTH_TOKEN: { path: ["services", "gateway", "rpc_auth_token"] },
  FLUXER_SUDO_MODE_SECRET: { path: ["auth", "sudo_mode_secret"] },
  FLUXER_CONNECTION_INITIATION_SECRET: { path: ["auth", "connection_initiation_secret"] },
  FLUXER_PROFILE_PSEUDONYM_SECRET: { path: ["auth", "profile_pseudonym_secret"] },
  FLUXER_ADDRESS_HASH_SECRET: { path: ["auth", "address_hash_secret"] },
  FLUXER_SSO_ALLOW_PRIVATE_ADDRESSES: { path: ["auth", "sso_allow_private_addresses"], parse: parseBoolean },
  FLUXER_SSO_ENABLED: { path: ["auth", "sso", "enabled"], parse: parseBoolean },
  FLUXER_SSO_ENFORCED: { path: ["auth", "sso", "enforced"], parse: parseBoolean },
  FLUXER_SSO_AUTO_PROVISION: { path: ["auth", "sso", "auto_provision"], parse: parseBoolean },
  FLUXER_SSO_ISSUER: { path: ["auth", "sso", "issuer"] },
  FLUXER_SSO_CLIENT_ID: { path: ["auth", "sso", "client_id"] },
  FLUXER_SSO_CLIENT_SECRET: { path: ["auth", "sso", "client_secret"] },
  FLUXER_SSO_SCOPE: { path: ["auth", "sso", "scope"] },
  FLUXER_SSO_DISPLAY_NAME: { path: ["auth", "sso", "display_name"] },
  FLUXER_SSO_ALLOWED_DOMAINS: { path: ["auth", "sso", "allowed_domains"], parse: parseCsv },
  FLUXER_VAPID_PUBLIC_KEY: { path: ["auth", "vapid", "public_key"] },
  FLUXER_VAPID_PRIVATE_KEY: { path: ["auth", "vapid", "private_key"] },
  FLUXER_VAPID_EMAIL: { path: ["auth", "vapid", "email"] },
  FLUXER_PASSKEY_RP_NAME: { path: ["auth", "passkeys", "rp_name"] },
  FLUXER_PASSKEY_RP_ID: { path: ["auth", "passkeys", "rp_id"] },
  FLUXER_PASSKEY_ADDITIONAL_ALLOWED_ORIGINS: {
    path: ["auth", "passkeys", "additional_allowed_origins"],
    parse: parsePasskeyOrigins
  },
  FLUXER_AUTH_BLUESKY_ENABLED: { path: ["auth", "bluesky", "enabled"], parse: parseBoolean },
  FLUXER_AUTH_BLUESKY_CLIENT_NAME: { path: ["auth", "bluesky", "client_name"] },
  FLUXER_AUTH_BLUESKY_CLIENT_URI: { path: ["auth", "bluesky", "client_uri"] },
  FLUXER_AUTH_BLUESKY_LOGO_URI: { path: ["auth", "bluesky", "logo_uri"] },
  FLUXER_AUTH_BLUESKY_TOS_URI: { path: ["auth", "bluesky", "tos_uri"] },
  FLUXER_AUTH_BLUESKY_POLICY_URI: { path: ["auth", "bluesky", "policy_uri"] },
  FLUXER_AUTH_BLUESKY_KEYS: { path: ["auth", "bluesky", "keys"], parse: parseJsonArray },
  FLUXER_EMAIL_ENABLED: { path: ["integrations", "email", "enabled"], parse: parseBoolean },
  FLUXER_EMAIL_PROVIDER: { path: ["integrations", "email", "provider"] },
  FLUXER_EMAIL_DELIVERY: { path: ["integrations", "email", "delivery"] },
  FLUXER_EMAIL_FROM_EMAIL: { path: ["integrations", "email", "from_email"] },
  FLUXER_EMAIL_FROM_NAME: { path: ["integrations", "email", "from_name"] },
  FLUXER_EMAIL_REPLY_TO_EMAIL: { path: ["integrations", "email", "reply_to_email"] },
  FLUXER_EMAIL_SUPPORT_ALERT_EMAIL: { path: ["integrations", "email", "support_alert_email"] },
  FLUXER_EMAIL_APP_BASE_URL: { path: ["integrations", "email", "app_base_url"] },
  FLUXER_EMAIL_WEBHOOK_SECRET: { path: ["integrations", "email", "webhook_secret"] },
  FLUXER_EMAIL_SMTP_HOST: { path: ["integrations", "email", "smtp", "host"] },
  FLUXER_EMAIL_SMTP_PORT: { path: ["integrations", "email", "smtp", "port"], parse: parseInteger },
  FLUXER_EMAIL_SMTP_USERNAME: { path: ["integrations", "email", "smtp", "username"] },
  FLUXER_EMAIL_SMTP_PASSWORD: { path: ["integrations", "email", "smtp", "password"] },
  FLUXER_EMAIL_SMTP_TLS_MODE: { path: ["integrations", "email", "smtp", "tls_mode"], parse: parseSmtpTlsMode },
  FLUXER_EMAIL_SMTP_SECURE: { path: ["integrations", "email", "smtp", "secure"], parse: parseBoolean },
  FLUXER_EMAIL_OUTBOX_TEMPLATES: { path: ["integrations", "email", "outbox_templates"], parse: parseCsv },
  FLUXER_EMAIL_FALLBACK_DOMAINS: { path: ["integrations", "email", "fallback", "domains"], parse: parseCsv },
  FLUXER_EMAIL_FALLBACK_FAILOVER: { path: ["integrations", "email", "fallback", "failover"], parse: parseBoolean },
  FLUXER_EMAIL_FALLBACK_SMTP_HOST: { path: ["integrations", "email", "fallback", "smtp", "host"] },
  FLUXER_EMAIL_FALLBACK_SMTP_PORT: { path: ["integrations", "email", "fallback", "smtp", "port"], parse: parseInteger },
  FLUXER_EMAIL_FALLBACK_SMTP_USERNAME: { path: ["integrations", "email", "fallback", "smtp", "username"] },
  FLUXER_EMAIL_FALLBACK_SMTP_PASSWORD: { path: ["integrations", "email", "fallback", "smtp", "password"] },
  FLUXER_EMAIL_FALLBACK_SMTP_TLS_MODE: {
    path: ["integrations", "email", "fallback", "smtp", "tls_mode"],
    parse: parseSmtpTlsMode
  },
  FLUXER_EMAIL_FALLBACK_SMTP_HEADERS: {
    path: ["integrations", "email", "fallback", "smtp", "headers"],
    parse: parseJsonObject
  },
  FLUXER_LIVEKIT_ENABLED: { path: ["integrations", "voice", "enabled"], parse: parseBoolean },
  FLUXER_LIVEKIT_API_KEY: { path: ["integrations", "voice", "api_key"] },
  FLUXER_LIVEKIT_API_SECRET: { path: ["integrations", "voice", "api_secret"] },
  FLUXER_LIVEKIT_URL: { path: ["integrations", "voice", "url"] },
  FLUXER_LIVEKIT_INTERNAL_URL: { path: ["integrations", "voice", "internal_url"] },
  FLUXER_LIVEKIT_BUNDLED: { path: ["integrations", "voice", "bundled"], parse: parseBoolean },
  FLUXER_LIVEKIT_DEFAULT_REGION: { path: ["integrations", "voice", "default_region"], parse: parseJsonObject },
  FLUXER_VOICE_P2P_STUN_URLS: { path: ["integrations", "voice", "p2p_stun_urls"], parse: parseCsv },
  FLUXER_LIVEKIT_TURN_SERVERS: { path: ["integrations", "voice", "turn_servers"], parse: parseTurnServers },
  FLUXER_VOICE_JOIN_ALLOW_PRIVATE_ENDPOINTS: {
    path: ["integrations", "voice", "join_allow_private_endpoints"],
    parse: parseBoolean
  },
  FLUXER_VOICE_HEALTH_INTERVAL_MS: { path: ["integrations", "voice", "health_interval_ms"], parse: parseInteger },
  FLUXER_VOICE_PARTICIPANT_SWEEP_ENABLED: {
    path: ["integrations", "voice", "participant_sweep_enabled"],
    parse: parseBoolean
  },
  FLUXER_VOICE_PARTICIPANT_SWEEP_DRY_RUN: {
    path: ["integrations", "voice", "participant_sweep_dry_run"],
    parse: parseBoolean
  },
  FLUXER_VOICE_STAGE_RELAY_URL: { path: ["integrations", "voice", "stage_relay_url"] },
  FLUXER_VOICE_STAGE_RELAY_SECRET: { path: ["integrations", "voice", "stage_relay_secret"] },
  FLUXER_SEARCH_ENGINE: { path: ["integrations", "search", "engine"] },
  FLUXER_SEARCH_URL: { path: ["integrations", "search", "url"] },
  FLUXER_SEARCH_API_KEY: { path: ["integrations", "search", "api_key"] },
  FLUXER_SEARCH_USERNAME: { path: ["integrations", "search", "username"] },
  FLUXER_SEARCH_PASSWORD: { path: ["integrations", "search", "password"] },
  FLUXER_SEARCH_TLS_REJECT_UNAUTHORIZED: {
    path: ["integrations", "search", "tls_reject_unauthorized"],
    parse: parseBoolean
  },
  FLUXER_STRIPE_ENABLED: { path: ["integrations", "stripe", "enabled"], parse: parseBoolean },
  FLUXER_STRIPE_SECRET_KEY: { path: ["integrations", "stripe", "secret_key"] },
  FLUXER_STRIPE_WEBHOOK_SECRET: { path: ["integrations", "stripe", "webhook_secret"] },
  FLUXER_STRIPE_PRICES: { path: ["integrations", "stripe", "prices"], parse: parseJsonObject },
  FLUXER_STRIPE_LEGACY_PRICES: { path: ["integrations", "stripe", "legacy_prices"], parse: parseJsonObject },
  FLUXER_STRIPE_GIFT_MAX_QUANTITY: { path: ["integrations", "stripe", "gift_max_quantity"], parse: parseInteger },
  FLUXER_STRIPE_DEFAULT_CURRENCY: { path: ["integrations", "stripe", "default_currency"] },
  FLUXER_STRIPE_COUNTRY_CURRENCIES: { path: ["integrations", "stripe", "country_currencies"], parse: parseJsonObject },
  FLUXER_STRIPE_PAYMENT_METHODS: { path: ["integrations", "stripe", "payment_methods"], parse: parseJsonObject },
  FLUXER_STRIPE_AUTOMATIC_TAX: { path: ["integrations", "stripe", "automatic_tax"], parse: parseBoolean },
  FLUXER_STRIPE_TAX_ID_COLLECTION: { path: ["integrations", "stripe", "tax_id_collection"], parse: parseBoolean },
  FLUXER_STRIPE_TERMS_CONSENT_REQUIRED: {
    path: ["integrations", "stripe", "terms_consent_required"],
    parse: parseBoolean
  },
  FLUXER_STRIPE_ADAPTIVE_PRICING: { path: ["integrations", "stripe", "adaptive_pricing"], parse: parseBoolean },
  FLUXER_STRIPE_CHECKOUT_NOTICES: { path: ["integrations", "stripe", "checkout_notices"], parse: parseJsonObject },
  FLUXER_BILLING_EMAILS: { path: ["integrations", "stripe", "billing_emails"], parse: parseBoolean },
  FLUXER_BILLING_SELLER_LINE: { path: ["integrations", "stripe", "seller_line"], parse: parseLocalizedText },
  FLUXER_BILLING_SELLER_ADDRESS: { path: ["integrations", "stripe", "seller_address"], parse: parseLocalizedText },
  FLUXER_BILLING_SELLER_DETAILS: { path: ["integrations", "stripe", "seller_details"], parse: parseLocalizedText },
  FLUXER_BILLING_SELLER_EMAIL: { path: ["integrations", "stripe", "seller_email"] },
  FLUXER_PREMIUM_LIFETIME_GIFT_CODES: {
    path: ["integrations", "stripe", "lifetime_gift_codes"],
    parse: parseBoolean
  },
  FLUXER_CLAMAV_ENABLED: { path: ["integrations", "clamav", "enabled"], parse: parseBoolean },
  FLUXER_CLAMAV_HOST: { path: ["integrations", "clamav", "host"] },
  FLUXER_CLAMAV_PORT: { path: ["integrations", "clamav", "port"], parse: parseInteger },
  FLUXER_CLAMAV_FAIL_OPEN: { path: ["integrations", "clamav", "fail_open"], parse: parseBoolean },
  FLUXER_KLIPY_API_KEY: { path: ["integrations", "klipy", "api_key"] },
  FLUXER_YOUTUBE_API_KEY: { path: ["integrations", "youtube", "api_key"] },
  FLUXER_UNFURL_ENABLED: { path: ["integrations", "unfurl", "enabled"], parse: parseBoolean },
  FLUXER_CACHE_PURGE_ADAPTER: { path: ["integrations", "cache_purge", "adapter"] },
  FLUXER_CACHE_PURGE_HTTP_ENDPOINT: { path: ["integrations", "cache_purge", "http", "endpoint"] },
  FLUXER_CACHE_PURGE_HTTP_TOKEN: { path: ["integrations", "cache_purge", "http", "token"] },
  FLUXER_CACHE_PURGE_HTTP_TIMEOUT_MS: {
    path: ["integrations", "cache_purge", "http", "timeout_ms"],
    parse: parseInteger
  },
  FLUXER_CACHE_PURGE_CONTROLLER_ENDPOINT: { path: ["integrations", "cache_purge", "controller", "endpoint"] },
  FLUXER_CACHE_PURGE_CONTROLLER_TOKEN: { path: ["integrations", "cache_purge", "controller", "token"] },
  FLUXER_CACHE_PURGE_CONTROLLER_TIMEOUT_MS: {
    path: ["integrations", "cache_purge", "controller", "timeout_ms"],
    parse: parseInteger
  },
  FLUXER_BLOCKLIST_FEEDS_ENABLED: { path: ["integrations", "blocklist_feeds", "enabled"], parse: parseBoolean },
  FLUXER_BREACHED_PASSWORD_CHECK_ENABLED: {
    path: ["integrations", "breached_password_check", "enabled"],
    parse: parseBoolean
  },
  FLUXER_SELF_HOSTED: { path: ["instance", "self_hosted"], parse: parseBoolean },
  FLUXER_AUTO_JOIN_INVITE_CODE: { path: ["instance", "auto_join_invite_code"] },
  FLUXER_PAYMENT_DISPUTE_CLOSURE_EFFECTIVE_AT: { path: ["payment_disputes", "closure_effective_at"] },
  FLUXER_APP_PRODUCT_NAME: { path: ["instance", "branding", "product_name"] },
  FLUXER_PREMIUM_PRODUCT_NAME: { path: ["instance", "branding", "premium_product_name"] },
  FLUXER_PREMIUM_INFO_URL: { path: ["instance", "branding", "premium_info_url"] },
  FLUXER_PREMIUM_UPI_MANDATE_DESCRIPTION: { path: ["instance", "branding", "premium_upi_mandate_description"] },
  FLUXER_APP_ICON_URL: { path: ["instance", "branding", "icon_url"] },
  FLUXER_APP_SYMBOL_URL: { path: ["instance", "branding", "symbol_url"] },
  FLUXER_APP_LOGO_URL: { path: ["instance", "branding", "logo_url"] },
  FLUXER_APP_WORDMARK_URL: { path: ["instance", "branding", "wordmark_url"] },
  FLUXER_APP_FAVICON_URL: { path: ["instance", "branding", "favicon_url"] },
  FLUXER_APP_FAVICON_DARK_URL: { path: ["instance", "branding", "favicon_dark_url"] },
  FLUXER_APP_SIGN_IN_BACKDROP_URL: { path: ["instance", "branding", "sign_in_backdrop_url"] },
  FLUXER_APP_THEME_COLOR: { path: ["instance", "branding", "theme_color"] },
  FLUXER_APP_STATUS_PAGE_URL: { path: ["instance", "branding", "status_page_url"] },
  FLUXER_APP_STATUS_PAGE_INCIDENT_HISTORY_URL: { path: ["instance", "branding", "status_page_incident_history_url"] },
  FLUXER_INSTANCE_SETUP_CONFIGURED: { path: ["instance", "setup", "configured"], parse: parseBoolean },
  FLUXER_SETUP_TOKEN: { path: ["instance", "setup", "token"] },
  FLUXER_INSTALL_METHOD: { path: ["instance", "setup", "install_method"] },
  FLUXER_SETUP_COMMAND: { path: ["instance", "setup", "command"] },
  FLUXER_ACCOUNT_IDENTITY: { path: ["instance", "account_identity"], parse: parseAccountIdentity },
  FLUXER_TAG_STYLE: { path: ["instance", "tag_style"], parse: parseTagStyle },
  FLUXER_AGE_POLICY_ENABLED: { path: ["instance", "age_policy", "enabled"], parse: parseBoolean },
  FLUXER_AGE_POLICY_RESTRICTED_REGIONS: { path: ["instance", "age_policy", "restricted_regions"], parse: parseCsv },
  FLUXER_DISCOVERY_ENABLED: { path: ["discovery", "enabled"], parse: parseBoolean },
  FLUXER_DISCOVERY_MIN_MEMBER_COUNT: { path: ["discovery", "min_member_count"], parse: parseInteger },
  FLUXER_DELETION_GRACE_PERIOD_HOURS: { path: ["deletion_grace_period_hours"], parse: parseInteger },
  FLUXER_REPORT_RETENTION_DAYS: { path: ["report_retention", "days"], parse: parseInteger },
  FLUXER_REPORT_RETENTION_DRY_RUN: { path: ["report_retention", "dry_run"], parse: parseBoolean },
  FLUXER_RELAX_REGISTRATION_RATE_LIMITS: { path: ["dev", "relax_registration_rate_limits"], parse: parseBoolean },
  FLUXER_DISABLE_RATE_LIMITS: { path: ["dev", "disable_rate_limits"], parse: parseBoolean },
  FLUXER_TEST_MODE_ENABLED: { path: ["dev", "test_mode_enabled"], parse: parseBoolean },
  FLUXER_TEST_HARNESS_TOKEN: { path: ["dev", "test_harness_token"] },
  FLUXER_VALIDATE_RESPONSES: { path: ["dev", "validate_responses"], parse: parseBoolean },
  FLUXER_GEOIP_DB_PATH: { path: ["geoip", "maxmind_db_path"] }
};
function isContainer(value) {
  return isConfigObject(value) || Array.isArray(value);
}
function createChildContainer(nextKey) {
  return typeof nextKey === "number" ? [] : {};
}
function getChildValue(target, key) {
  return Object.hasOwn(target, key) ? Reflect.get(target, key) : void 0;
}
function setChildValue(target, key, value) {
  if (key === "__proto__") {
    Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
    return;
  }
  if (Array.isArray(target) && typeof key === "number") {
    target[key] = value;
    return;
  }
  target[String(key)] = value;
}
function parseBoolean(raw) {
  switch (raw.trim().toLowerCase()) {
    case "true":
      return true;
    case "false":
      return false;
    default:
      throw new Error("must be true or false");
  }
}
function parseAccountIdentity(raw) {
  const value = raw.trim().toLowerCase();
  if (value === "email" || value === "username") return value;
  throw new Error("must be email or username");
}
function parseTagStyle(raw) {
  const value = raw.trim().toLowerCase();
  if (value === "none" || value === "random") return value;
  throw new Error("must be none or random");
}
function parseCaptureMode(raw) {
  const value = raw.trim().toLowerCase();
  if (value === "off" || value === "behind") return value;
  throw new Error("must be off or behind");
}
function parseSmtpTlsMode(raw) {
  const value = raw.trim().toLowerCase();
  if (value === "implicit" || value === "starttls" || value === "opportunistic" || value === "none") return value;
  throw new Error("must be implicit, starttls, opportunistic or none");
}
function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("must be valid JSON");
  }
}
function parseJsonObject(raw) {
  const value = parseJson(raw);
  if (isConfigObject(value)) return value;
  throw new Error("must be a JSON object");
}
function parseLocalizedText(raw) {
  return raw.trimStart().startsWith("{") ? parseJsonObject(raw) : raw;
}
function parseJsonArray(raw) {
  const value = parseJson(raw);
  if (Array.isArray(value)) return value;
  throw new Error("must be a JSON array");
}
var TURN_SERVER_FIELDS = /* @__PURE__ */ new Set(["host", "port", "protocol", "username", "credential", "secret", "ttl"]);
function optionalString(entry, key, n) {
  const value = entry[key];
  if (value === void 0) return void 0;
  if (typeof value !== "string" || value === "") throw new Error(`entry ${n} must have a text ${key}`);
  return value;
}
function parseTurnServers(raw) {
  if (raw.trim() === "") return [];
  return parseJsonArray(raw).map((entry, index) => {
    const n = index + 1;
    if (!isConfigObject(entry)) throw new Error(`entry ${n} must be a JSON object`);
    for (const key of Object.keys(entry)) {
      if (!TURN_SERVER_FIELDS.has(key)) throw new Error(`entry ${n} has the unknown field ${key}`);
    }
    const { host, port, protocol, ttl } = entry;
    if (typeof host !== "string" || host === "" || /[:/\s[\]]/.test(host)) {
      throw new Error(`entry ${n} must have a host that is a hostname or an IPv4 address`);
    }
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`entry ${n} must have a port from 1 to 65535`);
    }
    if (protocol !== "udp" && protocol !== "tcp" && protocol !== "tls") {
      throw new Error(`entry ${n} must have the protocol udp, tcp or tls`);
    }
    const username = optionalString(entry, "username", n);
    const credential = optionalString(entry, "credential", n);
    const secret = optionalString(entry, "secret", n);
    if (secret !== void 0 && (username !== void 0 || credential !== void 0)) {
      throw new Error(`entry ${n} must have a secret, or a username and credential, and not both`);
    }
    if (username === void 0 !== (credential === void 0)) {
      throw new Error(`entry ${n} must have both a username and a credential`);
    }
    if (ttl !== void 0 && (secret === void 0 || typeof ttl !== "number" || !Number.isInteger(ttl) || ttl < 1)) {
      throw new Error(`entry ${n} may have a ttl only with a secret, as a whole number of seconds`);
    }
    return entry;
  });
}
function parseInteger(raw) {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`must be an integer, got ${JSON.stringify(raw)}`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) throw new Error("must be a safe integer");
  return value;
}
function parseCsv(raw) {
  return raw.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
}
function parseBucketList(raw) {
  return raw.trim().toLowerCase() === "none" ? [] : parseCsv(raw);
}
function parsePasskeyOrigins(raw) {
  if (new RegExp("\\p{Cc}", "u").test(raw)) {
    throw new Error("must not contain control characters");
  }
  return parseCsv(raw);
}
function setNestedValue(target, keys, value) {
  if (keys.length === 0) {
    return;
  }
  const [first, ...rest] = keys;
  if (rest.length === 0) {
    setChildValue(target, first, value);
    return;
  }
  const current = getChildValue(target, first);
  let child;
  if (isContainer(current)) {
    child = current;
  } else {
    child = createChildContainer(rest[0]);
    setChildValue(target, first, child);
  }
  setNestedValue(child, rest, value);
}
var NAMED_FLUXER_ENV_ALIASES = {
  FLUXER_INTERNAL_MEDIA_PROXY_ENDPOINT: "FLUXER_MEDIA_PROXY_ENDPOINT",
  FLUXER_NATS_URL: "FLUXER_NATS_CORE_URL",
  FLUXER_STORAGE_UPLOADS_TTL: "FLUXER_SEAWEEDFS_UPLOADS_TTL"
};
function nonBlank(value) {
  return value === void 0 || value.trim().length === 0 ? void 0 : value;
}
function readEnvValue(env, name) {
  const value = nonBlank(env[name]);
  const filePath = nonBlank(env[`${name}_FILE`]);
  if (filePath === void 0) {
    return value;
  }
  if (value !== void 0) {
    throw new Error(`${name} and ${name}_FILE are both set, set only one`);
  }
  let contents;
  try {
    contents = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(filePath));
  } catch (error) {
    const reason = error instanceof Error && "code" in error ? String(error.code) : "unreadable";
    throw new Error(`${name}_FILE could not read ${filePath} (${reason})`);
  }
  return nonBlank(contents.replace(/\r?\n$/, ""));
}
function buildNamedFluxerEnvOverrides(env) {
  const overrides = {};
  for (const [envKey, mapping] of Object.entries(NAMED_FLUXER_ENV_OVERRIDES)) {
    const alias = NAMED_FLUXER_ENV_ALIASES[envKey];
    const raw = readEnvValue(env, envKey) ?? (alias === void 0 ? void 0 : readEnvValue(env, alias));
    if (raw === void 0) {
      continue;
    }
    let parsed;
    try {
      parsed = mapping.parse ? mapping.parse(raw) : raw;
    } catch (error) {
      throw new Error(`${envKey} ${error instanceof Error ? error.message : String(error)}`);
    }
    setNestedValue(overrides, mapping.path, parsed);
  }
  return overrides;
}

// ../packages/config/src/EndpointDerivation.ts
function isStandardPort(scheme, port) {
  return scheme === "http" && port === 80 || scheme === "https" && port === 443 || scheme === "ws" && port === 80 || scheme === "wss" && port === 443;
}
function canonicalizeDomain(value) {
  const trimmed = value.trim().toLowerCase();
  return trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
}
function defaultPortForScheme(scheme) {
  return scheme === "https" ? 443 : 80;
}
function parseWebOrigin(origin) {
  const trimmed = origin.trim();
  const authority = /^https?:\/\/([^/?#\\\s]+)\/?$/i.exec(trimmed)?.[1];
  if (!authority || new RegExp("\\p{Cc}", "u").test(origin) || authority.includes("@") || authority.endsWith(":")) {
    return null;
  }
  const parsed = URL.parse(trimmed);
  if (!parsed || parsed.port === "0" || parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  return parsed;
}
function parsePublicOrigin(origin) {
  const parsed = parseWebOrigin(origin);
  if (!parsed) {
    return null;
  }
  const scheme = parsed.protocol === "https:" ? "https" : "http";
  const base_domain = canonicalizeDomain(parsed.hostname);
  if (base_domain.length === 0) {
    return null;
  }
  return {
    public_scheme: scheme,
    base_domain,
    public_port: parsed.port.length === 0 ? defaultPortForScheme(scheme) : Number.parseInt(parsed.port, 10)
  };
}
function buildUrl(scheme, domain, port, path3) {
  const portPart = port && !isStandardPort(scheme, port) ? `:${port}` : "";
  const pathPart = path3 || "";
  return `${scheme}://${domain}${portPart}${pathPart}`;
}
function normalizePublicEndpoint(url, baseDomain, publicPort) {
  const domain = canonicalizeDomain(baseDomain);
  if (domain.length === 0 || !publicPort) {
    return url;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (canonicalizeDomain(parsed.hostname) !== domain) {
    return url;
  }
  if (isStandardPort(parsed.protocol.slice(0, -1), publicPort)) {
    return url;
  }
  const schemeEnd = url.indexOf("://");
  if (schemeEnd === -1 || url.startsWith("/", schemeEnd + 3)) {
    return url;
  }
  const authorityStart = schemeEnd + 3;
  const relativeEnd = url.slice(authorityStart).search(/[/\\?#]/);
  const authorityEnd = relativeEnd === -1 ? url.length : authorityStart + relativeEnd;
  const host = url.slice(authorityStart, authorityEnd).split("@").pop() ?? "";
  if (host.slice(host.lastIndexOf("]") + 1).includes(":")) {
    return url;
  }
  return `${url.slice(0, authorityEnd)}:${publicPort}${url.slice(authorityEnd)}`;
}
function deriveDomain(endpointType, config) {
  switch (endpointType) {
    case "static_cdn":
      return config.static_cdn_domain || config.base_domain;
    case "invite":
      return config.invite_domain || config.base_domain;
    case "gift":
      return config.gift_domain || config.base_domain;
    default:
      return config.base_domain;
  }
}
function deriveEndpointsFromDomain(config) {
  const { public_scheme, public_port } = config;
  const gatewayScheme = public_scheme === "https" ? "wss" : "ws";
  return {
    api: buildUrl(public_scheme, deriveDomain("api", config), public_port, "/api"),
    api_client: buildUrl(public_scheme, deriveDomain("api_client", config), public_port, "/api"),
    app: buildUrl(public_scheme, deriveDomain("app", config), public_port),
    gateway: buildUrl(gatewayScheme, deriveDomain("gateway", config), public_port, "/gateway"),
    media: buildUrl(public_scheme, deriveDomain("media", config), public_port, "/media"),
    static_cdn: config.static_cdn_domain ? buildUrl("https", deriveDomain("static_cdn", config), void 0) : buildUrl(public_scheme, deriveDomain("static_cdn", config), public_port),
    admin: buildUrl(public_scheme, deriveDomain("admin", config), public_port, "/admin"),
    marketing: buildUrl(public_scheme, deriveDomain("marketing", config), public_port, "/marketing"),
    invite: buildUrl(public_scheme, deriveDomain("invite", config), public_port, "/invite"),
    gift: buildUrl(public_scheme, deriveDomain("gift", config), public_port, "/gift")
  };
}

// ../packages/config/src/MasterConfig.ts
var KV_MODE_NAMES = ["standalone", "cluster", "postgres"];
var STORAGE_BACKEND_NAMES = ["s3", "filesystem"];
var CACHE_PURGE_ADAPTER_NAMES = ["none", "http", "controller"];
var ADMIN_ACCESS_MODE_NAMES = ["allow", "log", "refuse"];
var ACCOUNT_IDENTITY_MODE_NAMES = ["email", "username"];
var TAG_STYLE_NAMES = ["none", "random"];

// ../packages/config/src/ConfigLoader.ts
var cachedConfig = null;
var MAX_REPORT_RETENTION_DAYS = 36500;
var DAY_MS = 864e5;
var UPLOADS_TTL_PATTERN = /^(\d+)([mhdwMy])$/;
var UPLOADS_TTL_UNIT_MS = {
  m: 6e4,
  h: 36e5,
  d: DAY_MS,
  w: 7 * DAY_MS,
  M: 30 * DAY_MS,
  y: 365 * DAY_MS
};
function parseUploadsTtlMs(value) {
  if (value === "off") {
    return null;
  }
  const match = UPLOADS_TTL_PATTERN.exec(value);
  const ms = match ? Number(match[1]) * (UPLOADS_TTL_UNIT_MS[match[2]] ?? Number.NaN) : Number.NaN;
  if (!Number.isSafeInteger(ms)) {
    throw new Error(
      `FLUXER_STORAGE_UPLOADS_TTL must be a number followed by m, h, d, w, M or y, such as 1d, or off, got ${JSON.stringify(value)}`
    );
  }
  return ms === 0 ? null : ms;
}
var OFFICIAL_ANDROID_PASSKEY_ORIGINS = [
  "android:apk-key-hash:keSY4bimyLqZQV7bKXgpa2xYuqXi0qZJzsYtp6gpx7w",
  "android:apk-key-hash:Ld4qnT0TfBeHMT3Yu2H0WTwqlxgFs-32uDmwqtLndsk"
];
function defaultConfig() {
  return {
    env: "development",
    domain: {
      base_domain: "",
      public_origin: "",
      public_scheme: "http",
      public_port: 8088,
      static_cdn_domain: "",
      invite_domain: "",
      gift_domain: ""
    },
    endpoints: {
      api: "",
      api_client: "",
      app: "",
      gateway: "",
      media: "",
      static_cdn: "",
      admin: "",
      marketing: "",
      invite: "",
      gift: ""
    },
    internal: {
      kv: "redis://localhost:6379/0",
      kv_mode: "standalone",
      media_proxy: "http://127.0.0.1:8082"
    },
    storage: {
      backend: "s3",
      root: "",
      uploads_ttl: "1d",
      read_only: false
    },
    database: {
      backend: "postgres",
      cassandra: {
        hosts: ["127.0.0.1"],
        port: 9042,
        keyspace: "fluxer",
        local_dc: "datacenter1",
        consistency: "local_quorum",
        serial_consistency: "local_serial",
        username: "",
        password: ""
      },
      postgres: {
        url: "",
        host: "127.0.0.1",
        port: 5432,
        database: "fluxer",
        username: "fluxer",
        password: "fluxer",
        ssl: false,
        ssl_ca: "",
        max_connections: 20,
        kv_table: "fluxer_kv",
        prepared_statements: true
      }
    },
    s3: {
      endpoint: "http://localhost:3900",
      force_path_style: false,
      region: "local",
      access_key_id: "",
      secret_access_key: "",
      buckets: {
        cdn: "fluxer",
        uploads: "fluxer-uploads",
        reports: "fluxer-reports",
        harvests: "fluxer-harvests"
      },
      store_id: "primary",
      dual_store_enabled: false,
      fallback_reads_enabled: false
    },
    services: {
      api: {
        port: 8080,
        headers_timeout_ms: 3e4,
        request_timeout_ms: 12e4,
        max_inflight_requests: 512,
        max_concurrent_form_uploads: 16,
        automated_message_deletion_delay_days: 7,
        ip_ban_exempt_ips: [],
        trusted_callers: [],
        presigned_attachment_uploads_enabled: false,
        presigned_harvest_downloads_enabled: true,
        unfurl_ignored_hosts: [],
        app_origin_aliases: [],
        discovery_public_endpoint: "",
        discovery_transport_endpoint: "",
        admin_access: {
          session_tokens: "allow",
          api_key_max_days: 0,
          service_api_key_ids: []
        },
        storage_change_feed: {
          enabled: false,
          stream: "STORAGE_CHANGES"
        }
      },
      nats: {
        core_url: "nats://127.0.0.1:4222",
        jetstream_url: "nats://127.0.0.1:4222",
        auth_token: ""
      },
      media_proxy: {
        secret_key: "",
        upload_relay: {
          endpoint: "http://localhost:8088/media",
          secret_base64: "",
          max_body_bytes: 524288e3,
          token_ttl_secs: 900,
          keep_direct_countries: []
        },
        attachment_urls: {
          secrets_base64: []
        }
      },
      gateway: {
        rpc_auth_token: ""
      },
      admin: {
        secret_key_base: "",
        oauth_client_secret: "",
        session_ttl_hours: 168,
        sso: {
          issuer: "",
          client_id: ""
        }
      }
    },
    auth: {
      sudo_mode_secret: "",
      connection_initiation_secret: "",
      profile_pseudonym_secret: "",
      address_hash_secret: "",
      sso_allow_private_addresses: false,
      sso: {
        enabled: null,
        enforced: null,
        auto_provision: null,
        issuer: "",
        client_id: "",
        client_secret: "",
        scope: "",
        display_name: "",
        allowed_domains: []
      },
      passkeys: {
        rp_name: "Zuno",
        rp_id: "",
        additional_allowed_origins: []
      },
      vapid: {
        public_key: "",
        private_key: "",
        email: ""
      },
      bluesky: {
        enabled: false,
        client_name: "Zuno",
        client_uri: "",
        logo_uri: "",
        tos_uri: "",
        policy_uri: "",
        keys: []
      }
    },
    integrations: {
      email: {
        enabled: false,
        provider: "none",
        from_email: "",
        from_name: "",
        reply_to_email: "",
        app_base_url: ""
      },
      voice: {
        enabled: false,
        api_key: "",
        api_secret: "",
        url: "",
        internal_url: ""
      },
      search: {
        engine: "elasticsearch",
        url: "http://127.0.0.1:9200",
        api_key: "",
        username: "",
        password: "",
        tls_reject_unauthorized: true
      },
      stripe: {
        enabled: false,
        secret_key: "",
        webhook_secret: "",
        prices: {},
        legacy_prices: {}
      },
      clamav: {
        enabled: false,
        host: "127.0.0.1",
        port: 3310,
        fail_open: false
      },
      klipy: {
        api_key: ""
      },
      youtube: {
        api_key: ""
      },
      unfurl: {
        enabled: true
      },
      cache_purge: {
        adapter: "none",
        http: {
          endpoint: "",
          token: "",
          timeout_ms: 1e4
        },
        controller: {
          endpoint: "",
          token: "",
          timeout_ms: 1e4
        }
      },
      blocklist_feeds: {},
      breached_password_check: {}
    },
    instance: {
      self_hosted: false,
      branding: {
        product_name: "Zuno"
      },
      setup: {
        configured: false
      },
      account_identity: null,
      tag_style: null,
      age_policy: {}
    },
    payment_disputes: {},
    dev: {
      relax_registration_rate_limits: false,
      disable_rate_limits: false,
      test_mode_enabled: false
    },
    geoip: {
      maxmind_db_path: ""
    },
    proxy: {
      trust_client_ip_header: false,
      client_ip_header: "x-forwarded-for"
    },
    discovery: {
      enabled: true,
      min_member_count: 1
    },
    attachment_decay_enabled: true,
    deletion_grace_period_hours: 336,
    report_retention: {
      days: 365,
      dry_run: false
    }
  };
}
function mergeConfig(base, overrides) {
  if (!isConfigObject(base) || !isConfigObject(overrides)) {
    return overrides === void 0 ? base : overrides;
  }
  const out = new Map(Object.entries(base));
  for (const [key, value] of Object.entries(overrides)) {
    const current = out.get(key);
    out.set(key, isConfigObject(current) && isConfigObject(value) ? mergeConfig(current, value) : value);
  }
  return Object.fromEntries(out);
}
function assertOneOf(value, allowed, path3) {
  if (!allowed.includes(value)) {
    throw new Error(`Invalid ${path3}: ${value}`);
  }
}
function missingSetting(envName) {
  const version = process.env.BUILD_VERSION?.trim();
  const image = version ? `image ${version}` : "this image";
  return new Error(
    `${envName} is required. If .env or the Helm values set it, the stack files or the Helm chart in use are older than ${image} and don't pass it on. Run rexctl upgrade, or upgrade the Helm chart to the same release as the image.`
  );
}
function requireString(value, envName) {
  if (!value || value.trim().length === 0) {
    throw missingSetting(envName);
  }
}
var DEVELOPMENT_PROFILE_PSEUDONYM_SECRET = "fluxer-dev-profile-pseudonym-secret";
function applyProfilePseudonymSecret(config) {
  if (config.auth.profile_pseudonym_secret.trim().length > 0) {
    return;
  }
  if (config.env === "production") {
    throw missingSetting("FLUXER_PROFILE_PSEUDONYM_SECRET");
  }
  config.auth.profile_pseudonym_secret = DEVELOPMENT_PROFILE_PSEUDONYM_SECRET;
}
var DEVELOPMENT_ADDRESS_HASH_SECRET = "fluxer-dev-address-hash-secret";
function applyAddressHashSecret(config) {
  if (config.auth.address_hash_secret.trim().length > 0) {
    return;
  }
  if (config.env === "production") {
    throw missingSetting("FLUXER_ADDRESS_HASH_SECRET");
  }
  config.auth.address_hash_secret = DEVELOPMENT_ADDRESS_HASH_SECRET;
}
function validateSingleEmail(value, name) {
  if (value !== "" && !/^[^\s@<>,;"]+@[^\s@<>,;"]+$/.test(value)) {
    throw new Error(`${name} must be a single email address such as support@example.com`);
  }
}
var EMAIL_DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
var EMAIL_TEMPLATE_KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/u;
var DEFAULT_SMTP_PORT = 587;
var SMTP_HEADER_NAME_PATTERN = /^[\x21-\x39\x3b-\x7e]+$/u;
var SMTP_HEADER_VALUE_PATTERN = /^[\x20-\x7e\t]*$/u;
var SMTP_HEADER_MAX_LINE_LENGTH = 998;
var CORE_SMTP_HEADER_NAMES = /* @__PURE__ */ new Set([
  "from",
  "to",
  "cc",
  "bcc",
  "subject",
  "reply-to",
  "message-id",
  "date",
  "content-type",
  "mime-version"
]);
function validateSmtpHeaders(headers, envName) {
  if (headers === void 0) return;
  if (!isConfigObject(headers)) throw new Error(`${envName} must be a JSON object of header names to strings`);
  for (const [name, value] of Object.entries(headers)) {
    if (!SMTP_HEADER_NAME_PATTERN.test(name)) {
      throw new Error(`${envName} header name ${JSON.stringify(name)} is not a valid header field name`);
    }
    if (CORE_SMTP_HEADER_NAMES.has(name.toLowerCase())) {
      throw new Error(`${envName} must not set the ${name} header`);
    }
    if (typeof value !== "string") throw new Error(`${envName} value of ${name} must be a string`);
    if (!SMTP_HEADER_VALUE_PATTERN.test(value)) {
      throw new Error(`${envName} value of ${name} must be printable ASCII without line breaks`);
    }
    if (name.length + 2 + value.length > SMTP_HEADER_MAX_LINE_LENGTH) {
      throw new Error(`${envName} header ${name} must fit on one ${SMTP_HEADER_MAX_LINE_LENGTH} character line`);
    }
  }
}
function normalizeEmailOutboxConfig(config) {
  const templates = config.integrations.email.outbox_templates;
  if (templates === void 0) return;
  const normalized = [...new Set(templates.map((template) => template.trim().toLowerCase()))];
  if (normalized.includes("all") && normalized.length > 1) {
    throw new Error("FLUXER_EMAIL_OUTBOX_TEMPLATES must be either all or a list of email templates");
  }
  for (const template of normalized) {
    if (!EMAIL_TEMPLATE_KEY_PATTERN.test(template)) {
      throw new Error(
        `FLUXER_EMAIL_OUTBOX_TEMPLATES entry ${JSON.stringify(template)} must be an email template such as email_verification`
      );
    }
  }
  config.integrations.email.outbox_templates = normalized;
}
function normalizeEmailFallbackConfig(config) {
  const email = config.integrations.email;
  if (!email.fallback) return;
  const { domains, smtp, failover } = email.fallback;
  if (failover !== void 0) assertBoolean(failover, "FLUXER_EMAIL_FALLBACK_FAILOVER");
  if (!domains?.length && !smtp && failover !== true) {
    delete email.fallback;
    return;
  }
  const missing = (envName) => new Error(`${envName} is required when an email fallback provider is set`);
  if (!domains?.length && failover !== true) throw missing("FLUXER_EMAIL_FALLBACK_DOMAINS");
  if (!smtp?.host?.trim()) throw missing("FLUXER_EMAIL_FALLBACK_SMTP_HOST");
  if (!smtp.username?.trim()) throw missing("FLUXER_EMAIL_FALLBACK_SMTP_USERNAME");
  if (!smtp.password?.trim()) throw missing("FLUXER_EMAIL_FALLBACK_SMTP_PASSWORD");
  const port = smtp.port ?? DEFAULT_SMTP_PORT;
  assertIntegerInRange(port, "FLUXER_EMAIL_FALLBACK_SMTP_PORT", 1, 65535);
  validateSmtpHeaders(smtp.headers, "FLUXER_EMAIL_FALLBACK_SMTP_HEADERS");
  const normalizedDomains = (domains ?? []).map((domain) => domain.trim().toLowerCase());
  if (normalizedDomains.includes("*") && new Set(normalizedDomains).size > 1) {
    throw new Error("FLUXER_EMAIL_FALLBACK_DOMAINS must be either * or a list of domains");
  }
  if (failover === true && normalizedDomains.includes("*")) {
    throw new Error(
      "FLUXER_EMAIL_FALLBACK_FAILOVER needs a primary relay, so FLUXER_EMAIL_FALLBACK_DOMAINS cannot be *"
    );
  }
  for (const domain of normalizedDomains) {
    if (domain !== "*" && !EMAIL_DOMAIN_PATTERN.test(domain)) {
      throw new Error(
        `FLUXER_EMAIL_FALLBACK_DOMAINS entry ${JSON.stringify(domain)} must be a domain such as gmail.com`
      );
    }
  }
  email.fallback = {
    domains: [...new Set(normalizedDomains)],
    failover: failover === true,
    smtp: { ...smtp, port }
  };
}
function validateUploadRelaySecret(value) {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw missingSetting("FLUXER_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64");
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(trimmed)) {
    throw new Error("FLUXER_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64 must be base64");
  }
  if (Buffer.from(trimmed, "base64").length < 32) {
    throw new Error("FLUXER_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64 must decode to at least 32 bytes");
  }
}
function isCanonicalStandardBase64(value) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
    return false;
  }
  return Buffer.from(value, "base64").toString("base64") === value;
}
function validateAttachmentUrlSecrets(values) {
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (!isCanonicalStandardBase64(trimmed)) {
      throw new Error("FLUXER_MEDIA_PROXY_ATTACHMENT_URL_SECRETS_BASE64 entries must be standard base64");
    }
    if (Buffer.from(trimmed, "base64").length < 32) {
      throw new Error("FLUXER_MEDIA_PROXY_ATTACHMENT_URL_SECRETS_BASE64 entries must decode to at least 32 bytes");
    }
  }
}
function assertBoolean(value, envName) {
  if (typeof value !== "boolean") {
    throw new Error(`${envName} must be true or false`);
  }
}
function assertIntegerInRange(value, envName, min, max) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${envName} must be an integer between ${min} and ${max}`);
  }
}
function validateAdminApiKeyLimits(config) {
  const { api_key_max_days, service_api_key_ids } = config.services.api.admin_access;
  assertIntegerInRange(api_key_max_days, "FLUXER_API_ADMIN_KEY_MAX_DAYS", 0, 365);
  if (!Array.isArray(service_api_key_ids) || service_api_key_ids.some((id) => !/^[1-9][0-9]{0,19}$/.test(id))) {
    throw new Error("FLUXER_API_ADMIN_SERVICE_KEY_IDS must be admin API key IDs separated by commas");
  }
}
function validateApiMetricsPort(config) {
  const metricsPort = config.services.api.metrics_port;
  if (metricsPort === void 0) {
    return;
  }
  assertIntegerInRange(metricsPort, "FLUXER_API_METRICS_PORT", 1, 65535);
  if (metricsPort === config.services.api.port) {
    throw new Error("FLUXER_API_METRICS_PORT must differ from FLUXER_API_PORT");
  }
}
function assertIdentifier(value, envName) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(value)) {
    throw new Error(`${envName} must be a safe Postgres identifier`);
  }
}
var VAPID_REMEDY = "Run rexctl doctor --fix to make a new pair. Browsers that have notifications on subscribe again on their next visit.";
function vapidMismatch() {
  return new Error(`FLUXER_VAPID_PRIVATE_KEY does not match FLUXER_VAPID_PUBLIC_KEY. ${VAPID_REMEDY}`);
}
function decodeVapidKey(value) {
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9_+/-]+={0,2}$/u.test(trimmed)) {
    return null;
  }
  return Buffer.from(trimmed.replace(/=+$/u, ""), "base64url");
}
function validateVapidConfig(config) {
  requireString(config.auth.vapid.public_key, "FLUXER_VAPID_PUBLIC_KEY");
  requireString(config.auth.vapid.private_key, "FLUXER_VAPID_PRIVATE_KEY");
  const pub = decodeVapidKey(config.auth.vapid.public_key);
  const priv = decodeVapidKey(config.auth.vapid.private_key);
  if (pub == null || pub.length !== 65 || pub[0] !== 4) {
    throw new Error(
      `FLUXER_VAPID_PUBLIC_KEY must be the base64url 65-byte uncompressed P-256 point, with no quotes or spaces. ${VAPID_REMEDY}`
    );
  }
  if (priv == null || priv.length !== 32) {
    throw new Error(
      `FLUXER_VAPID_PRIVATE_KEY must be the base64url 32-byte P-256 scalar, with no quotes or spaces. ${VAPID_REMEDY}`
    );
  }
  let derived;
  try {
    const curve = createECDH("prime256v1");
    curve.setPrivateKey(priv);
    derived = curve.getPublicKey();
  } catch {
    throw vapidMismatch();
  }
  if (!derived.equals(pub)) {
    throw vapidMismatch();
  }
}
function validatePostgresConfig(config) {
  const postgres = config.database.postgres;
  assertIntegerInRange(postgres.port, "FLUXER_POSTGRES_PORT", 1, 65535);
  assertIntegerInRange(postgres.max_connections, "FLUXER_POSTGRES_MAX_CONNECTIONS", 1, 1e3);
  assertBoolean(postgres.ssl, "FLUXER_POSTGRES_SSL");
  assertIdentifier(postgres.kv_table, "FLUXER_POSTGRES_KV_TABLE");
  assertBoolean(postgres.prepared_statements, "FLUXER_POSTGRES_PREPARED_STATEMENTS");
  if (config.env !== "production" || config.database.backend !== "postgres") {
    return;
  }
  if (!postgres.url) {
    requireString(postgres.host, "FLUXER_POSTGRES_HOST");
    requireString(postgres.database, "FLUXER_POSTGRES_DATABASE");
    requireString(postgres.username, "FLUXER_POSTGRES_USERNAME");
    requireString(postgres.password, "FLUXER_POSTGRES_PASSWORD");
    if (["127.0.0.1", "localhost"].includes(postgres.host.trim().toLowerCase())) {
      throw new Error("FLUXER_POSTGRES_HOST must be explicitly configured for production");
    }
    if (postgres.password === "fluxer") {
      throw new Error("FLUXER_POSTGRES_PASSWORD must not use the development default in production");
    }
  }
  if (!postgres.ssl && !config.instance.self_hosted) {
    throw new Error("FLUXER_POSTGRES_SSL must be true in production");
  }
}
function validateApiWorkerConfig(config) {
  const worker = config.services.api?.worker;
  if (!worker) {
    return;
  }
  if (worker.mode !== void 0) {
    assertOneOf(worker.mode, ["all_lanes", "single_lane", "single_task"], "FLUXER_API_WORKER_MODE");
  }
  if (worker.lane !== void 0) {
    assertOneOf(
      worker.lane,
      ["realtime", "unfurl", "lifecycle", "batch", "crosspost", "email"],
      "FLUXER_API_WORKER_LANE"
    );
  }
  if (worker.mode === "single_task") {
    requireString(worker.task, "FLUXER_API_WORKER_TASK");
  }
}
function validateReportRetentionConfig(config) {
  const retention = config.report_retention;
  assertIntegerInRange(retention.days, "FLUXER_REPORT_RETENTION_DAYS", 1, MAX_REPORT_RETENTION_DAYS);
  assertBoolean(retention.dry_run, "FLUXER_REPORT_RETENTION_DRY_RUN");
}
function validateStorageConfig(config) {
  const storage = config.storage;
  assertOneOf(storage.backend, STORAGE_BACKEND_NAMES, "FLUXER_STORAGE_BACKEND");
  assertBoolean(storage.read_only, "FLUXER_STORAGE_READ_ONLY");
  if (storage.backend === "s3") {
    requireString(config.s3?.access_key_id, "FLUXER_S3_ACCESS_KEY_ID");
    requireString(config.s3?.secret_access_key, "FLUXER_S3_SECRET_ACCESS_KEY");
    validateDualStoreConfig(config);
    return;
  }
  requireString(storage.root, "FLUXER_STORAGE_ROOT");
  if (!path.isAbsolute(storage.root)) {
    throw new Error("FLUXER_STORAGE_ROOT must be an absolute path");
  }
  parseUploadsTtlMs(storage.uploads_ttl);
}
function validateDualStoreConfig(config) {
  const s3 = config.s3;
  if (!s3) return;
  assertBoolean(s3.dual_store_enabled, "FLUXER_S3_DUAL_STORE_ENABLED");
  assertBoolean(s3.fallback_reads_enabled, "FLUXER_S3_FALLBACK_READS_ENABLED");
  requireString(s3.store_id, "FLUXER_S3_STORE_ID");
  if (!s3.dual_store_enabled) return;
  const fallback = s3.fallback;
  if (!fallback) {
    throw new Error("FLUXER_S3_DUAL_STORE_ENABLED needs FLUXER_S3_FALLBACK_* settings");
  }
  requireString(fallback.store_id, "FLUXER_S3_FALLBACK_STORE_ID");
  requireString(fallback.endpoint, "FLUXER_S3_FALLBACK_ENDPOINT");
  requireString(fallback.region, "FLUXER_S3_FALLBACK_REGION");
  requireString(fallback.access_key_id, "FLUXER_S3_FALLBACK_ACCESS_KEY_ID");
  requireString(fallback.secret_access_key, "FLUXER_S3_FALLBACK_SECRET_ACCESS_KEY");
  requireString(fallback.bucket_map, "FLUXER_S3_FALLBACK_BUCKET_MAP");
  if (fallback.store_id === s3.store_id) {
    throw new Error("FLUXER_S3_FALLBACK_STORE_ID must differ from FLUXER_S3_STORE_ID");
  }
}
function validateKVConfig(config) {
  assertOneOf(config.internal.kv_mode, KV_MODE_NAMES, "FLUXER_KV_MODE");
  const pool = config.internal.kv_postgres;
  if (pool?.max_connections !== void 0) {
    assertIntegerInRange(pool.max_connections, "FLUXER_KV_POSTGRES_MAX_CONNECTIONS", 1, 1e3);
  }
  if (pool?.max_bytes !== void 0) {
    assertIntegerInRange(pool.max_bytes, "FLUXER_KV_POSTGRES_MAX_BYTES", 1, Number.MAX_SAFE_INTEGER);
  }
  if (config.internal.kv_mode === "postgres" && config.database.backend !== "postgres") {
    throw new Error(
      "FLUXER_KV_MODE=postgres keeps key-value data in the main Postgres database, so FLUXER_DATABASE_BACKEND must be postgres"
    );
  }
}
function validateStorageChangeFeedConfig(config) {
  const feed = config.services.api?.storage_change_feed;
  if (!feed?.enabled) {
    return;
  }
  if (feed.stream === void 0 || !/^[A-Za-z0-9_-]+$/u.test(feed.stream)) {
    throw new Error(
      "FLUXER_API_STORAGE_CHANGE_FEED_STREAM must be letters, digits, underscores or hyphens when the storage change feed is enabled"
    );
  }
}
function validateCassandraWriteCaptureConfig(config) {
  const capture = config.services.api?.cassandra_write_capture;
  if (capture?.mode === void 0) {
    return;
  }
  assertOneOf(capture.mode, ["off", "behind"], "FLUXER_CASSANDRA_CAPTURE_MODE");
  if (capture.mode === "off") {
    return;
  }
  if (config.database.backend !== "cassandra") {
    throw new Error("FLUXER_CASSANDRA_CAPTURE_MODE needs FLUXER_DATABASE_BACKEND=cassandra");
  }
  if (!capture.nats_url) {
    throw new Error(
      `FLUXER_CASSANDRA_CAPTURE_NATS_URL is required when FLUXER_CASSANDRA_CAPTURE_MODE is ${capture.mode}`
    );
  }
  if (capture.stream !== void 0 && !/^[A-Za-z0-9_-]+$/u.test(capture.stream)) {
    throw new Error("FLUXER_CASSANDRA_CAPTURE_STREAM must be letters, digits, underscores or hyphens");
  }
}
function normalizeAppOriginAliases(config) {
  const api = config.services.api;
  api.app_origin_aliases = [
    ...new Set(
      api.app_origin_aliases.map((alias, index) => {
        const origin = parseWebOrigin(alias);
        if (!origin) {
          throw new Error(`FLUXER_APP_ORIGIN_ALIASES entry ${index + 1} must be an HTTP(S) origin`);
        }
        return origin.origin;
      })
    )
  ];
}
function validateCachePurgeTarget(target, envPrefix, protocols) {
  requireString(target.endpoint, `${envPrefix}_ENDPOINT`);
  const endpoint = URL.parse(target.endpoint);
  if (endpoint === null || !protocols.includes(endpoint.protocol) || endpoint.username !== "" || endpoint.password !== "") {
    const schemes = protocols.map((protocol) => protocol.slice(0, -1)).join(" or ");
    throw new Error(`${envPrefix}_ENDPOINT must be an absolute ${schemes} URL without credentials`);
  }
  requireString(target.token, `${envPrefix}_TOKEN`);
  if (!/^[\x21-\x7e]+$/u.test(target.token)) {
    throw new Error(`${envPrefix}_TOKEN must contain only visible ASCII characters`);
  }
  assertIntegerInRange(target.timeout_ms, `${envPrefix}_TIMEOUT_MS`, 1e3, 1e4);
}
function validateCachePurgeConfig(config) {
  const cachePurge = config.integrations.cache_purge;
  if (cachePurge.adapter === "http") {
    validateCachePurgeTarget(cachePurge.http, "FLUXER_CACHE_PURGE_HTTP", ["http:", "https:"]);
  }
  if (cachePurge.adapter === "controller") {
    validateCachePurgeTarget(cachePurge.controller, "FLUXER_CACHE_PURGE_CONTROLLER", ["https:"]);
  }
}
var AGE_POLICY_REGION_PATTERN = /^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/u;
function normalizeAgePolicyRegions(regions, envName) {
  if (regions === void 0) return void 0;
  const normalized = regions.map((region) => region.trim().toUpperCase());
  for (const region of normalized) {
    if (!AGE_POLICY_REGION_PATTERN.test(region)) {
      throw new Error(
        `${envName} entry ${JSON.stringify(region)} must be a country code such as GB or a country and region code such as US-CA`
      );
    }
  }
  return [...new Set(normalized)];
}
function normalizeAgePolicyConfig(config) {
  const agePolicy = config.instance.age_policy;
  if (agePolicy.enabled !== void 0) {
    assertBoolean(agePolicy.enabled, "FLUXER_AGE_POLICY_ENABLED");
  }
  config.instance.age_policy = {
    enabled: agePolicy.enabled,
    restricted_regions: normalizeAgePolicyRegions(agePolicy.restricted_regions, "FLUXER_AGE_POLICY_RESTRICTED_REGIONS")
  };
}
function validateDomain(value, envName) {
  if (value === "") return;
  const parsed = URL.parse(`http://${value}/`);
  const hasPort = value.startsWith("[") ? !value.endsWith("]") : value.includes(":");
  if (!parsed || hasPort || /[\s\p{Cc}/\\?#@%]/u.test(value) || !parsed.hostname || parsed.port || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error(`${envName} must be a hostname without a scheme, port, credentials, or path`);
  }
}
function validatePublicEndpoints(endpoints) {
  for (const [key, value] of Object.entries(endpoints)) {
    const envName = `FLUXER_${key.toUpperCase()}_ENDPOINT`;
    requireString(value, envName);
    const gateway = key === "gateway";
    const parsed = URL.parse(value);
    if (parsed?.port === "0") throw new Error(`${envName} must not use port 0`);
    const authority = /^[a-z]+:\/\/([^/?#]+)/i.exec(value)?.[1];
    const allowedProtocols = gateway ? ["ws:", "wss:"] : ["http:", "https:"];
    if (!parsed || !authority || !allowedProtocols.includes(parsed.protocol) || !parsed.hostname || /[\s\p{Cc}\\]/u.test(value) || authority.includes("@") || authority.endsWith(":") || value.includes("#") || !gateway && value.includes("?")) {
      const expected = gateway ? "ws/wss URL without credentials or a fragment" : "http/https base URL without credentials, a query, or a fragment";
      throw new Error(`${envName} must be an absolute ${expected}`);
    }
  }
}
function normalizeConfig(config) {
  assertOneOf(config.env, ["development", "production", "test"], "FLUXER_ENV");
  assertOneOf(config.domain.public_scheme, ["http", "https"], "FLUXER_PUBLIC_SCHEME");
  assertOneOf(config.database.backend, ["postgres", "cassandra"], "FLUXER_DATABASE_BACKEND");
  assertOneOf(config.integrations.email.provider, ["smtp", "none"], "FLUXER_EMAIL_PROVIDER");
  if (config.integrations.email.delivery !== void 0) {
    assertOneOf(config.integrations.email.delivery, ["off", "smtp"], "FLUXER_EMAIL_DELIVERY");
  }
  assertOneOf(config.integrations.search.engine, ["elasticsearch", "meilisearch", "none"], "FLUXER_SEARCH_ENGINE");
  assertOneOf(config.integrations.cache_purge.adapter, CACHE_PURGE_ADAPTER_NAMES, "FLUXER_CACHE_PURGE_ADAPTER");
  assertOneOf(
    config.services.api.admin_access.session_tokens,
    ADMIN_ACCESS_MODE_NAMES,
    "FLUXER_API_ADMIN_SESSION_TOKENS"
  );
  validateAdminApiKeyLimits(config);
  if (config.instance.tag_style !== null) {
    assertOneOf(config.instance.tag_style, TAG_STYLE_NAMES, "FLUXER_TAG_STYLE");
  }
  if (config.instance.account_identity !== null) {
    assertOneOf(config.instance.account_identity, ACCOUNT_IDENTITY_MODE_NAMES, "FLUXER_ACCOUNT_IDENTITY");
  }
  validatePostgresConfig(config);
  validateKVConfig(config);
  validateStorageConfig(config);
  validateApiWorkerConfig(config);
  validateStorageChangeFeedConfig(config);
  validateCassandraWriteCaptureConfig(config);
  validateReportRetentionConfig(config);
  validateCachePurgeConfig(config);
  validateSingleEmail(config.integrations.email.reply_to_email, "FLUXER_EMAIL_REPLY_TO_EMAIL");
  validateSingleEmail(config.integrations.email.support_alert_email ?? "", "FLUXER_EMAIL_SUPPORT_ALERT_EMAIL");
  normalizeEmailFallbackConfig(config);
  normalizeEmailOutboxConfig(config);
  normalizeAppOriginAliases(config);
  normalizeAgePolicyConfig(config);
  validateApiMetricsPort(config);
  assertIntegerInRange(config.services.api.max_inflight_requests, "FLUXER_API_MAX_INFLIGHT_REQUESTS", 1, 1e5);
  assertIntegerInRange(
    config.services.api.max_concurrent_form_uploads,
    "FLUXER_API_MAX_CONCURRENT_FORM_UPLOADS",
    1,
    1e4
  );
  assertIntegerInRange(
    config.services.api.automated_message_deletion_delay_days,
    "FLUXER_API_AUTOMATED_MESSAGE_DELETION_DELAY_DAYS",
    1,
    365
  );
  assertIntegerInRange(config.services.api.headers_timeout_ms, "FLUXER_API_HEADERS_TIMEOUT_MS", 1e3, 36e5);
  assertIntegerInRange(config.services.api.request_timeout_ms, "FLUXER_API_REQUEST_TIMEOUT_MS", 1e3, 36e5);
  assertIntegerInRange(config.domain.public_port, "FLUXER_PUBLIC_PORT", 1, 65535);
  requireString(config.domain.base_domain, "FLUXER_BASE_DOMAIN");
  for (const key of ["base_domain", "static_cdn_domain", "invite_domain", "gift_domain"]) {
    validateDomain(config.domain[key], `FLUXER_${key.toUpperCase()}`);
  }
  requireString(config.auth.sudo_mode_secret, "FLUXER_SUDO_MODE_SECRET");
  requireString(config.auth.connection_initiation_secret, "FLUXER_CONNECTION_INITIATION_SECRET");
  applyProfilePseudonymSecret(config);
  applyAddressHashSecret(config);
  validateVapidConfig(config);
  requireString(config.services.media_proxy.secret_key, "FLUXER_MEDIA_PROXY_SECRET_KEY");
  validateUploadRelaySecret(config.services.media_proxy.upload_relay.secret_base64);
  validateAttachmentUrlSecrets(config.services.media_proxy.attachment_urls.secrets_base64);
  requireString(config.services.admin.secret_key_base, "FLUXER_ADMIN_SECRET_KEY_BASE");
  requireString(config.services.admin.oauth_client_secret, "FLUXER_ADMIN_OAUTH_CLIENT_SECRET");
  assertIntegerInRange(config.services.admin.session_ttl_hours, "FLUXER_ADMIN_SESSION_TTL_HOURS", 1, 168);
  requireString(config.services.gateway.rpc_auth_token, "FLUXER_GATEWAY_RPC_AUTH_TOKEN");
  return config;
}
function applySelfHostedEnvDefault(config, explicitEnv) {
  if (explicitEnv !== void 0 || !config.instance.self_hosted) {
    return config;
  }
  return { ...config, env: "production" };
}
function applyPublicOrigin(config) {
  const raw = config.domain.public_origin;
  if (raw.trim().length === 0 && !new RegExp("\\p{Cc}", "u").test(raw)) {
    return config;
  }
  const origin = parsePublicOrigin(raw);
  if (!origin) {
    throw new Error(
      "FLUXER_PUBLIC_ORIGIN must be a scheme, host and optional port such as https://chat.example.com:8443"
    );
  }
  return {
    ...config,
    domain: {
      ...config.domain,
      base_domain: origin.base_domain,
      public_scheme: origin.public_scheme,
      public_port: origin.public_port
    }
  };
}
function applyPublicPort(config, endpoints) {
  const { base_domain, public_port } = config.domain;
  const comparisonHost = new URL(buildUrl("http", base_domain)).hostname;
  const normalize = (url) => normalizePublicEndpoint(url, comparisonHost, public_port);
  const normalizeOptional = (url) => url === void 0 ? void 0 : normalize(url);
  const normalizedEndpoints = { ...endpoints };
  for (const key of Object.keys(normalizedEndpoints)) {
    normalizedEndpoints[key] = normalize(normalizedEndpoints[key]);
  }
  const { bluesky, passkeys } = config.auth;
  const { branding } = config.instance;
  const { email, voice } = config.integrations;
  return {
    ...config,
    domain: {
      ...config.domain,
      public_origin: buildUrl(config.domain.public_scheme, base_domain, public_port)
    },
    endpoints: normalizedEndpoints,
    s3: config.s3 && {
      ...config.s3,
      presigned_url_base: normalizeOptional(config.s3.presigned_url_base),
      fallback: config.s3.fallback && {
        ...config.s3.fallback,
        presigned_url_base: normalizeOptional(config.s3.fallback.presigned_url_base)
      }
    },
    services: {
      ...config.services,
      media_proxy: {
        ...config.services.media_proxy,
        upload_relay: {
          ...config.services.media_proxy.upload_relay,
          endpoint: normalize(config.services.media_proxy.upload_relay.endpoint)
        }
      }
    },
    auth: {
      ...config.auth,
      passkeys: {
        ...passkeys,
        additional_allowed_origins: passkeys.additional_allowed_origins.map(normalize)
      },
      bluesky: {
        ...bluesky,
        client_uri: normalize(bluesky.client_uri),
        logo_uri: normalize(bluesky.logo_uri),
        tos_uri: normalize(bluesky.tos_uri),
        policy_uri: normalize(bluesky.policy_uri)
      }
    },
    integrations: {
      ...config.integrations,
      email: { ...email, app_base_url: normalize(email.app_base_url) },
      voice: { ...voice, url: normalize(voice.url) }
    },
    instance: {
      ...config.instance,
      branding: {
        ...branding,
        icon_url: normalizeOptional(branding.icon_url),
        symbol_url: normalizeOptional(branding.symbol_url),
        logo_url: normalizeOptional(branding.logo_url),
        wordmark_url: normalizeOptional(branding.wordmark_url),
        favicon_url: normalizeOptional(branding.favicon_url),
        favicon_dark_url: normalizeOptional(branding.favicon_dark_url),
        sign_in_backdrop_url: normalizeOptional(branding.sign_in_backdrop_url),
        status_page_url: normalizeOptional(branding.status_page_url),
        status_page_incident_history_url: normalizeOptional(branding.status_page_incident_history_url)
      }
    }
  };
}
function normalizePasskeyOrigin(origin, index) {
  const webOrigin = parseWebOrigin(origin);
  if (webOrigin) {
    return webOrigin.origin;
  }
  const fingerprint = /^android:apk-key-hash:([A-Za-z0-9_-]{43})$/.exec(origin)?.[1];
  if (fingerprint) {
    const bytes = Buffer.from(fingerprint, "base64url");
    if (bytes.length === 32 && bytes.toString("base64url") === fingerprint) {
      return origin;
    }
  }
  throw new Error(
    `FLUXER_PASSKEY_ADDITIONAL_ALLOWED_ORIGINS entry ${index + 1} must be an HTTP(S) origin or a canonical Android signing-certificate origin`
  );
}
function normalizePasskeys(config, useDefaultOrigins) {
  const passkeys = config.auth.passkeys;
  passkeys.additional_allowed_origins = passkeys.additional_allowed_origins.map(normalizePasskeyOrigin);
  if (passkeys.rp_id.trim().length === 0) {
    passkeys.rp_id = config.domain.base_domain;
  }
  if (useDefaultOrigins || passkeys.additional_allowed_origins.length === 0) {
    passkeys.additional_allowed_origins = [
      .../* @__PURE__ */ new Set([...passkeys.additional_allowed_origins, new URL(config.endpoints.app).origin])
    ];
  }
  passkeys.additional_allowed_origins = [
    .../* @__PURE__ */ new Set([...passkeys.additional_allowed_origins, ...OFFICIAL_ANDROID_PASSKEY_ORIGINS])
  ];
}
async function loadConfig() {
  if (cachedConfig) {
    return cachedConfig;
  }
  const overrides = buildNamedFluxerEnvOverrides(process.env);
  const merged = applySelfHostedEnvDefault(
    applyPublicOrigin(mergeConfig(defaultConfig(), overrides)),
    readEnvValue(process.env, "FLUXER_ENV")
  );
  const normalized = normalizeConfig(merged);
  const derived = deriveEndpointsFromDomain(normalized.domain);
  const endpoints = { ...derived, ...normalized.endpoint_overrides ?? {} };
  validatePublicEndpoints(endpoints);
  const withPublicPort = applyPublicPort(normalized, endpoints);
  normalizePasskeys(
    withPublicPort,
    readEnvValue(process.env, "FLUXER_PASSKEY_ADDITIONAL_ALLOWED_ORIGINS") === void 0
  );
  cachedConfig = withPublicPort;
  return cachedConfig;
}

// ../packages/constants/src/RegionalMinimumAge.ts
var DEFAULT_MINIMUM_AGE = 13;
var MAXIMUM_PLAUSIBLE_AGE = 120;
var MINIMUM_PLAUSIBLE_AGE = 5;
function dateKey({ year, month, day }) {
  return year * 1e4 + month * 100 + day;
}
function isRealCalendarDate({ year, month, day }) {
  const probe = new Date(Date.UTC(year, month - 1, day));
  probe.setUTCFullYear(year);
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}
function isPlausibleDateOfBirth(birth, today) {
  if (!isRealCalendarDate(birth)) return false;
  const key = dateKey(birth);
  return key < dateKey(today) && key >= dateKey({ ...today, year: today.year - MAXIMUM_PLAUSIBLE_AGE });
}
function isClearlyImpossibleDateOfBirth(birth, today) {
  return isRealCalendarDate(birth) && dateKey(birth) > dateKey({ ...today, year: today.year - MINIMUM_PLAUSIBLE_AGE });
}
var REGIONAL_MINIMUM_AGE = {
  AT: 14,
  AW: 16,
  BG: 14,
  BQ: 16,
  CL: 14,
  CO: 14,
  CW: 16,
  CY: 14,
  CZ: 15,
  DE: 16,
  ES: 14,
  FR: 15,
  GR: 15,
  HR: 16,
  HU: 16,
  IE: 16,
  IT: 14,
  KR: 14,
  LT: 14,
  LU: 16,
  NL: 16,
  PE: 14,
  PL: 16,
  RO: 16,
  RS: 15,
  SI: 15,
  SK: 16,
  SM: 16,
  SX: 16,
  VE: 14,
  VN: 15
};
function getRegionalMinimumAge(countryCode) {
  const normalized = countryCode?.trim().toUpperCase();
  return normalized && REGIONAL_MINIMUM_AGE[normalized] || DEFAULT_MINIMUM_AGE;
}

// ../packages/constants/src/AccountConfigConstants.ts
var HOUR_MS = 60 * 60 * 1e3;
var InteractionTierModes = {
  LEGACY: "legacy",
  ENFORCED: "enforced"
};
var GuildJoinGates = {
  OFF: "off",
  VISITS_CAPABLE: "visits_capable",
  ALWAYS: "always"
};
var DateOfBirthPolicies = {
  OFF: "off",
  ASK: "ask",
  REQUIRE_NEW_ACCOUNTS: "require_new_accounts",
  REQUIRE_ALL: "require_all"
};
var LegacyDateOfBirthEnforcements = {
  OFF: "off",
  NEW_ACCOUNTS: "new_accounts",
  ALL: "all"
};
function dateOfBirthPolicyFromLegacy(params) {
  if (!params.collect) return DateOfBirthPolicies.OFF;
  switch (params.enforcement) {
    case LegacyDateOfBirthEnforcements.OFF:
      return DateOfBirthPolicies.ASK;
    case LegacyDateOfBirthEnforcements.NEW_ACCOUNTS:
      return DateOfBirthPolicies.REQUIRE_NEW_ACCOUNTS;
    case LegacyDateOfBirthEnforcements.ALL:
      return DateOfBirthPolicies.REQUIRE_ALL;
  }
}
function collectsDateOfBirth(policy) {
  return policy !== DateOfBirthPolicies.OFF;
}
var IdentifierFirstModes = {
  AUTO: "auto",
  ON: "on",
  OFF: "off"
};
var VerificationBases = {
  AUTO: "auto",
  CONFIRMED_EMAIL: "confirmed_email",
  LOCAL_CREDENTIAL: "local_credential"
};
var EmailDeliveryModes = {
  OFF: "off",
  SMTP: "smtp"
};
function emailDeliveryFromLegacy(params) {
  return params.enabled && params.provider === "smtp" ? EmailDeliveryModes.SMTP : EmailDeliveryModes.OFF;
}
var EmailDeliveryStates = {
  ON: "on",
  OFF_USERNAME_MODE: "off_username_mode",
  OFF_DISABLED: "off_disabled",
  OFF_INCOMPLETE: "off_incomplete"
};
var EmailCodeAvailability = {
  AVAILABLE: "available",
  IDENTITY_MODE_USERNAME: "identity_mode_username",
  DELIVERY_OFF: "delivery_off",
  NO_OWNED_EMAIL: "no_owned_email"
};
var InstantAccountAvailability = {
  AVAILABLE: "available",
  DISABLED: "disabled",
  CAPTCHA_OFF: "captcha_off",
  REGISTRATION_CLOSED: "registration_closed",
  APPROVAL_REQUIRED: "approval_required",
  EMAIL_DOMAINS_RESTRICTED: "email_domains_restricted"
};
var RegistrationModes = {
  OPEN: "open",
  APPROVAL: "approval",
  CLOSED: "closed"
};
var CleanupModes = {
  OFF: "off",
  AFTER_INACTIVITY: "after_inactivity"
};
var LastSessionCleanupModes = {
  OFF: "off",
  AFTER_GRACE: "after_grace"
};
var ClaimAccountNextSteps = {
  NONE: "none",
  CONFIRM_EMAIL: "confirm_email"
};
var AccountCleanupDefaults = {
  SCHEDULED_DELETION_GRACE_MS: 24 * HOUR_MS,
  MIN_ACCOUNT_AGE_MS: 24 * HOUR_MS,
  UNCLAIMED_INACTIVE_DAYS: 90,
  DOB_MISSING_INACTIVE_DAYS: 7,
  INACTIVITY_DAYS: 730,
  INACTIVITY_WARNING_LEAD_DAYS: 30,
  MIN_INACTIVE_DAYS: 1,
  MAX_INACTIVE_DAYS: 3650
};
var InstanceMinimumAgeLimits = {
  MIN: DEFAULT_MINIMUM_AGE,
  MAX: 99
};
var InstantAccountLimits = {
  MIN_POW_ESCALATION_PER_HOUR: 10,
  MAX_POW_ESCALATION_PER_HOUR: 1e6,
  DEFAULT_POW_ESCALATION_PER_HOUR: 2e3
};

// ../packages/constants/src/SmtpConstants.ts
var SmtpTlsModes = {
  IMPLICIT: "implicit",
  STARTTLS: "starttls",
  OPPORTUNISTIC: "opportunistic",
  NONE: "none"
};
var SMTP_IMPLICIT_TLS_PORT = 465;
function resolveSmtpTlsMode(mode, port) {
  if (mode) return mode;
  return port === SMTP_IMPLICIT_TLS_PORT ? SmtpTlsModes.IMPLICIT : SmtpTlsModes.STARTTLS;
}
function smtpTlsModeFromSecure(secure, port) {
  if (secure == null) return null;
  if (!secure) return SmtpTlsModes.OPPORTUNISTIC;
  return port === SMTP_IMPLICIT_TLS_PORT ? SmtpTlsModes.IMPLICIT : SmtpTlsModes.STARTTLS;
}

// ../packages/constants/src/AccountIdentityConstants.ts
var AccountIdentityModes = {
  EMAIL: "email",
  USERNAME: "username"
};
var DEFAULT_ACCOUNT_IDENTITY_MODE = AccountIdentityModes.EMAIL;
var TagStyles = {
  NONE: "none",
  RANDOM: "random"
};
var AccountIdentityLockReasons = {
  SETUP_CONFIGURED: "setup_configured",
  EXISTING_INSTANCE: "existing_instance",
  ADMIN_EXISTS: "admin_exists",
  ACCOUNTS_EXIST: "accounts_exist"
};
var AccountIdentityDecisionSources = {
  NEW_INSTANCE: "new_instance",
  EXISTING_INSTANCE: "existing_instance",
  SETUP: "setup"
};
function normalizeAccountIdentity(mode, tagStyle) {
  return { mode, tagStyle: mode === AccountIdentityModes.USERNAME ? TagStyles.NONE : tagStyle };
}

// ../packages/constants/src/BadgeConstants.ts
var CustomBadgeTypes = {
  USER: "user",
  GUILD: "guild"
};
var CUSTOM_BADGES_PER_USER_CEILING = 1e3;
var CUSTOM_BADGES_PER_GUILD_CEILING = 200;
var DEFAULT_CUSTOM_BADGES_PER_USER = 100;
var DEFAULT_CUSTOM_BADGES_PER_GUILD = 50;
var DISCOVERY_GUILD_BADGE_LIMIT = 100;
var CUSTOM_BADGE_LOOKUP_IDS_MAX = 100;
var CUSTOM_BADGE_PAGE_LIMIT_MAX = 200;
var CUSTOM_BADGE_PAGE_LIMIT_DEFAULT = 100;
var CUSTOM_BADGE_REORDER_IDS_MAX = 1e3;
var CUSTOM_BADGE_NAME_MAX_LENGTH = 64;
var CUSTOM_BADGE_DESCRIPTION_MAX_LENGTH = 256;
var PROFILE_BADGE_KINDS = [
  "staff",
  "partner",
  "bug_hunter",
  "operator_pass",
  "visionary",
  "visionary_number",
  "plutonium",
  "premium"
];
var MAX_HIDDEN_PROFILE_BADGES = PROFILE_BADGE_KINDS.length + CUSTOM_BADGES_PER_USER_CEILING;
var BUILT_IN_GUILD_BADGE_KINDS = ["verified", "partnered", "discoverable"];
var REPLACEABLE_PROFILE_BADGE_KINDS = ["staff", "premium"];
var BUILT_IN_BADGE_KINDS = [
  ...REPLACEABLE_PROFILE_BADGE_KINDS,
  "guild_verified",
  "guild_partnered",
  "guild_discoverable"
];
var HIDEABLE_BUILT_IN_BADGE_KINDS = [
  "guild_verified",
  "guild_partnered",
  "guild_discoverable"
];
function isHideableBuiltInBadgeKind(kind) {
  return HIDEABLE_BUILT_IN_BADGE_KINDS.includes(kind);
}
function isReplaceableProfileBadgeKind(kind) {
  return REPLACEABLE_PROFILE_BADGE_KINDS.includes(kind);
}
var PREMIUM_PROFILE_BADGE_KINDS = ["plutonium", "visionary", "premium"];
var CUSTOM_PROFILE_BADGE_KEY_PREFIX = "custom:";
function customProfileBadgeKey(badgeId) {
  return `${CUSTOM_PROFILE_BADGE_KEY_PREFIX}${badgeId}`;
}
function customBadgeIdFromProfileBadgeKey(key) {
  if (!key.startsWith(CUSTOM_PROFILE_BADGE_KEY_PREFIX)) return null;
  const id = key.slice(CUSTOM_PROFILE_BADGE_KEY_PREFIX.length);
  return /^[0-9]{1,20}$/.test(id) ? id : null;
}
function isProfileBadgeKey(key) {
  return PROFILE_BADGE_KINDS.includes(key) || customBadgeIdFromProfileBadgeKey(key) !== null;
}

// ../packages/constants/src/ApiErrorCodes.ts
var APIErrorCodes = {
  ACCESS_DENIED: "ACCESS_DENIED",
  ANNOUNCEMENT_CHANNEL_REQUIRED: "ANNOUNCEMENT_CHANNEL_REQUIRED",
  BAD_GATEWAY: "BAD_GATEWAY",
  BAD_REQUEST: "BAD_REQUEST",
  BLUESKY_OAUTH_AUTHORIZATION_FAILED: "BLUESKY_OAUTH_AUTHORIZATION_FAILED",
  BLUESKY_OAUTH_NOT_ENABLED: "BLUESKY_OAUTH_NOT_ENABLED",
  ACCOUNT_LIMITED: "ACCOUNT_LIMITED",
  ACCOUNT_IDENTITY_LOCKED: "ACCOUNT_IDENTITY_LOCKED",
  ACCOUNT_SUSPENDED_PERMANENTLY: "ACCOUNT_SUSPENDED_PERMANENTLY",
  ACCOUNT_SUSPENDED_TEMPORARILY: "ACCOUNT_SUSPENDED_TEMPORARILY",
  ACCOUNT_TOO_NEW_FOR_GUILD: "ACCOUNT_TOO_NEW_FOR_GUILD",
  ACLS_MUST_BE_NON_EMPTY: "ACLS_MUST_BE_NON_EMPTY",
  ADMIN_API_KEY_NOT_FOUND: "ADMIN_API_KEY_NOT_FOUND",
  ALREADY_FRIENDS: "ALREADY_FRIENDS",
  PLAY_INTEGRITY_APP_NOT_RECOGNIZED: "PLAY_INTEGRITY_APP_NOT_RECOGNIZED",
  BOTS_CANNOT_CREATE_GUILDS: "BOTS_CANNOT_CREATE_GUILDS",
  BOTS_CANNOT_SEND_FRIEND_REQUESTS: "BOTS_CANNOT_SEND_FRIEND_REQUESTS",
  BOTS_CANNOT_VOTE: "BOTS_CANNOT_VOTE",
  BOT_ALREADY_IN_GUILD: "BOT_ALREADY_IN_GUILD",
  BOT_IS_PRIVATE: "BOT_IS_PRIVATE",
  BOT_USER_AUTH_ENDPOINT_ACCESS_DENIED: "BOT_USER_AUTH_ENDPOINT_ACCESS_DENIED",
  BOT_USER_AUTH_SESSION_CREATION_DENIED: "BOT_USER_AUTH_SESSION_CREATION_DENIED",
  BOT_USER_GENERATION_FAILED: "BOT_USER_GENERATION_FAILED",
  BOT_USER_NOT_FOUND: "BOT_USER_NOT_FOUND",
  CALL_ALREADY_EXISTS: "CALL_ALREADY_EXISTS",
  CANNOT_EDIT_OTHER_USER_MESSAGE: "CANNOT_EDIT_OTHER_USER_MESSAGE",
  CANNOT_EDIT_POLL_MESSAGE: "CANNOT_EDIT_POLL_MESSAGE",
  CANNOT_END_OTHER_USERS_POLL: "CANNOT_END_OTHER_USERS_POLL",
  CANNOT_EXECUTE_ON_DM: "CANNOT_EXECUTE_ON_DM",
  CANNOT_BLOCK_SYSTEM_USER: "CANNOT_BLOCK_SYSTEM_USER",
  CANNOT_FORWARD_POLL: "CANNOT_FORWARD_POLL",
  CANNOT_MODIFY_SYSTEM_WEBHOOK: "CANNOT_MODIFY_SYSTEM_WEBHOOK",
  CANNOT_REDEEM_PLUTONIUM_WITH_VISIONARY: "CANNOT_REDEEM_PLUTONIUM_WITH_VISIONARY",
  CANNOT_REPORT_GUILD: "CANNOT_REPORT_GUILD",
  CANNOT_REPORT_OWN_GUILD: "CANNOT_REPORT_OWN_GUILD",
  CANNOT_REPORT_OWN_MESSAGE: "CANNOT_REPORT_OWN_MESSAGE",
  CANNOT_REPORT_YOURSELF: "CANNOT_REPORT_YOURSELF",
  CANNOT_SELECT_MULTIPLE_ANSWERS: "CANNOT_SELECT_MULTIPLE_ANSWERS",
  CANNOT_SEND_EMPTY_MESSAGE: "CANNOT_SEND_EMPTY_MESSAGE",
  CANNOT_SEND_FRIEND_REQUEST_TO_BLOCKED_USER: "CANNOT_SEND_FRIEND_REQUEST_TO_BLOCKED_USER",
  CANNOT_SEND_FRIEND_REQUEST_TO_SELF: "CANNOT_SEND_FRIEND_REQUEST_TO_SELF",
  CANNOT_SEND_MESSAGES_IN_NON_TEXT_CHANNEL: "CANNOT_SEND_MESSAGES_IN_NON_TEXT_CHANNEL",
  CANNOT_SEND_MESSAGES_TO_USER: "CANNOT_SEND_MESSAGES_TO_USER",
  CANNOT_SEND_POLL_IN_CHANNEL: "CANNOT_SEND_POLL_IN_CHANNEL",
  CANNOT_SEND_POLL_IN_PERSONAL_NOTES: "CANNOT_SEND_POLL_IN_PERSONAL_NOTES",
  CANNOT_TRANSFER_OWNERSHIP_TO_BOT: "CANNOT_TRANSFER_OWNERSHIP_TO_BOT",
  CAPTCHA_REQUIRED: "CAPTCHA_REQUIRED",
  CHANNEL_ALREADY_FOLLOWED: "CHANNEL_ALREADY_FOLLOWED",
  CHANNEL_HAS_FOLLOWED_CHANNELS: "CHANNEL_HAS_FOLLOWED_CHANNELS",
  CHANNEL_HAS_THREADS: "CHANNEL_HAS_THREADS",
  CHANNEL_TYPE_CONVERSION_NOT_SUPPORTED: "CHANNEL_TYPE_CONVERSION_NOT_SUPPORTED",
  CLIENT_UPDATE_REQUIRED: "CLIENT_UPDATE_REQUIRED",
  COMMUNICATION_DISABLED: "COMMUNICATION_DISABLED",
  COMMUNITY_MEMBER_DMS_DISABLED: "COMMUNITY_MEMBER_DMS_DISABLED",
  CONNECTION_ALREADY_EXISTS: "CONNECTION_ALREADY_EXISTS",
  CONNECTION_INITIATION_TOKEN_INVALID: "CONNECTION_INITIATION_TOKEN_INVALID",
  CONNECTION_INVALID_TYPE: "CONNECTION_INVALID_TYPE",
  CONNECTION_LIMIT_REACHED: "CONNECTION_LIMIT_REACHED",
  CONNECTION_NOT_FOUND: "CONNECTION_NOT_FOUND",
  CONNECTION_VERIFICATION_FAILED: "CONNECTION_VERIFICATION_FAILED",
  CONFLICT: "CONFLICT",
  CONTENT_BLOCKED: "CONTENT_BLOCKED",
  DELETION_FAILED: "DELETION_FAILED",
  DISCOVERY_ALREADY_APPLIED: "DISCOVERY_ALREADY_APPLIED",
  DISCOVERY_APPLICATION_ALREADY_REVIEWED: "DISCOVERY_APPLICATION_ALREADY_REVIEWED",
  DISCOVERY_APPLICATION_NOT_FOUND: "DISCOVERY_APPLICATION_NOT_FOUND",
  DISCOVERY_DISABLED: "DISCOVERY_DISABLED",
  DISCOVERY_INSUFFICIENT_MEMBERS: "DISCOVERY_INSUFFICIENT_MEMBERS",
  DISCOVERY_NOT_DISCOVERABLE: "DISCOVERY_NOT_DISCOVERABLE",
  DISCRIMINATOR_REQUIRED: "DISCRIMINATOR_REQUIRED",
  EMAIL_DELIVERY_OFF: "EMAIL_DELIVERY_OFF",
  EMAIL_SERVICE_NOT_TESTABLE: "EMAIL_SERVICE_NOT_TESTABLE",
  EMAIL_UNAVAILABLE_ON_INSTANCE: "EMAIL_UNAVAILABLE_ON_INSTANCE",
  EMAIL_VERIFICATION_REQUIRED: "EMAIL_VERIFICATION_REQUIRED",
  DIRECT_MESSAGE_EMAIL_VERIFICATION_REQUIRED: "DIRECT_MESSAGE_EMAIL_VERIFICATION_REQUIRED",
  ENFORCEMENT_ACCOUNT_CLOSED: "ENFORCEMENT_ACCOUNT_CLOSED",
  ENFORCEMENT_DECISION_ENDED: "ENFORCEMENT_DECISION_ENDED",
  ENFORCEMENT_DECISION_OWNS_STATE: "ENFORCEMENT_DECISION_OWNS_STATE",
  ENFORCEMENT_DECISION_REPLACED: "ENFORCEMENT_DECISION_REPLACED",
  ENFORCEMENT_DELETION_STARTED: "ENFORCEMENT_DELETION_STARTED",
  FOLLOW_TARGET_CONTENT_WARNING_REQUIRED: "FOLLOW_TARGET_CONTENT_WARNING_REQUIRED",
  FOLLOW_TARGET_NOT_AGE_RESTRICTED: "FOLLOW_TARGET_NOT_AGE_RESTRICTED",
  FRIEND_REQUEST_EMAIL_VERIFICATION_REQUIRED: "FRIEND_REQUEST_EMAIL_VERIFICATION_REQUIRED",
  GUILD_CREATION_EMAIL_VERIFICATION_REQUIRED: "GUILD_CREATION_EMAIL_VERIFICATION_REQUIRED",
  GUILD_CREATION_PERMISSION_REQUIRED: "GUILD_CREATION_PERMISSION_REQUIRED",
  GUILD_EMAIL_VERIFICATION_REQUIRED: "GUILD_EMAIL_VERIFICATION_REQUIRED",
  INVALID_FOLLOW_TARGET_CHANNEL: "INVALID_FOLLOW_TARGET_CHANNEL",
  MESSAGE_ALREADY_CROSSPOSTED: "MESSAGE_ALREADY_CROSSPOSTED",
  MESSAGE_CROSSPOST_RATE_LIMITED: "MESSAGE_CROSSPOST_RATE_LIMITED",
  MESSAGE_NOT_CROSSPOSTABLE: "MESSAGE_NOT_CROSSPOSTABLE",
  MFA_EMAIL_VERIFICATION_REQUIRED: "MFA_EMAIL_VERIFICATION_REQUIRED",
  PROFILE_EMAIL_VERIFICATION_REQUIRED: "PROFILE_EMAIL_VERIFICATION_REQUIRED",
  PUBLISHED_MESSAGE_EDIT_RATE_LIMITED: "PUBLISHED_MESSAGE_EDIT_RATE_LIMITED",
  PURCHASE_EMAIL_VERIFICATION_REQUIRED: "PURCHASE_EMAIL_VERIFICATION_REQUIRED",
  POLL_VOTE_EMAIL_VERIFICATION_REQUIRED: "POLL_VOTE_EMAIL_VERIFICATION_REQUIRED",
  REACTION_EMAIL_VERIFICATION_REQUIRED: "REACTION_EMAIL_VERIFICATION_REQUIRED",
  REPORT_EMAIL_VERIFICATION_REQUIRED: "REPORT_EMAIL_VERIFICATION_REQUIRED",
  REGISTRATION_CLOSED: "REGISTRATION_CLOSED",
  REGISTRATION_CREDENTIAL_REQUIRED: "REGISTRATION_CREDENTIAL_REQUIRED",
  REGISTRATION_CREDENTIALS_REQUIRED: "REGISTRATION_CREDENTIALS_REQUIRED",
  REGISTRATION_PENDING_APPROVAL: "REGISTRATION_PENDING_APPROVAL",
  REGISTRATION_REJECTED: "REGISTRATION_REJECTED",
  REGISTRATION_URL_INVALID: "REGISTRATION_URL_INVALID",
  EXPLICIT_CONTENT_CANNOT_BE_SENT: "EXPLICIT_CONTENT_CANNOT_BE_SENT",
  FEATURE_NOT_AVAILABLE_SELF_HOSTED: "FEATURE_NOT_AVAILABLE_SELF_HOSTED",
  FEATURE_TEMPORARILY_DISABLED: "FEATURE_TEMPORARILY_DISABLED",
  FILE_SIZE_TOO_LARGE: "FILE_SIZE_TOO_LARGE",
  FORBIDDEN: "FORBIDDEN",
  FORUM_TAG_NAMES_MUST_BE_UNIQUE: "FORUM_TAG_NAMES_MUST_BE_UNIQUE",
  FORUM_TAG_REQUIRED: "FORUM_TAG_REQUIRED",
  FRIEND_REQUEST_BLOCKED: "FRIEND_REQUEST_BLOCKED",
  GATEWAY_TIMEOUT: "GATEWAY_TIMEOUT",
  GENERAL_ERROR: "GENERAL_ERROR",
  GONE: "GONE",
  GIFT_CODE_ALREADY_REDEEMED: "GIFT_CODE_ALREADY_REDEEMED",
  GIFT_CODE_COMMUNITY_MEMBERS_ONLY: "GIFT_CODE_COMMUNITY_MEMBERS_ONLY",
  GIFT_CODE_NON_PREMIUM_ONLY: "GIFT_CODE_NON_PREMIUM_ONLY",
  GIFT_CODE_RECIPIENT_ONLY: "GIFT_CODE_RECIPIENT_ONLY",
  GIFT_LINK_EXPIRED: "GIFT_LINK_EXPIRED",
  GUILD_TEMPLATE_INVALID: "GUILD_TEMPLATE_INVALID",
  GUILD_VERIFICATION_REQUIRED: "GUILD_VERIFICATION_REQUIRED",
  HANDOFF_ATTEMPTS_EXCEEDED: "HANDOFF_ATTEMPTS_EXCEEDED",
  HANDOFF_CODE_ALREADY_USED: "HANDOFF_CODE_ALREADY_USED",
  HANDOFF_CODE_EXPIRED: "HANDOFF_CODE_EXPIRED",
  HARVEST_EXPIRED: "HARVEST_EXPIRED",
  HARVEST_FAILED: "HARVEST_FAILED",
  HARVEST_NOT_READY: "HARVEST_NOT_READY",
  HIDE_MEDIA_DOWNLOAD_OPTION_MEDIA_ONLY: "HIDE_MEDIA_DOWNLOAD_OPTION_MEDIA_ONLY",
  INTERNAL_SERVER_ERROR: "INTERNAL_SERVER_ERROR",
  INVALID_ACLS_FORMAT: "INVALID_ACLS_FORMAT",
  INVALID_API_ORIGIN: "INVALID_API_ORIGIN",
  INVALID_AUTH_TOKEN: "INVALID_AUTH_TOKEN",
  INVALID_BOT_FLAG: "INVALID_BOT_FLAG",
  INVALID_CAPTCHA: "INVALID_CAPTCHA",
  INVALID_CHANNEL_TYPE_FOR_CALL: "INVALID_CHANNEL_TYPE_FOR_CALL",
  INVALID_CHANNEL_TYPE: "INVALID_CHANNEL_TYPE",
  INVALID_DSA_REPORT_TARGET: "INVALID_DSA_REPORT_TARGET",
  INVALID_DSA_TICKET: "INVALID_DSA_TICKET",
  INVALID_DSA_VERIFICATION_CODE: "INVALID_DSA_VERIFICATION_CODE",
  INVALID_FLAGS_FORMAT: "INVALID_FLAGS_FORMAT",
  INVALID_FORM_BODY: "INVALID_FORM_BODY",
  INVALID_HANDOFF_CODE: "INVALID_HANDOFF_CODE",
  INVALID_ORIGIN_HANDOFF_NONCE: "INVALID_ORIGIN_HANDOFF_NONCE",
  INVALID_PASSKEY_BRIDGE_NONCE: "INVALID_PASSKEY_BRIDGE_NONCE",
  INVALID_PERMISSIONS_INTEGER: "INVALID_PERMISSIONS_INTEGER",
  INVALID_PERMISSIONS_NEGATIVE: "INVALID_PERMISSIONS_NEGATIVE",
  INVALID_REPORT_FLOW_ANSWERS: "INVALID_REPORT_FLOW_ANSWERS",
  INVALID_REQUEST: "INVALID_REQUEST",
  INVALID_STREAM_KEY_FORMAT: "INVALID_STREAM_KEY_FORMAT",
  INVALID_STREAM_THUMBNAIL_PAYLOAD: "INVALID_STREAM_THUMBNAIL_PAYLOAD",
  INVALID_SYSTEM_FLAG: "INVALID_SYSTEM_FLAG",
  INVALID_TIMESTAMP: "INVALID_TIMESTAMP",
  INVALID_TOKEN: "INVALID_TOKEN",
  INVALID_THREAD_NOTIFICATION_SETTINGS: "INVALID_THREAD_NOTIFICATION_SETTINGS",
  INVALID_WEBAUTHN_AUTHENTICATION_COUNTER: "INVALID_WEBAUTHN_AUTHENTICATION_COUNTER",
  INVALID_WEBAUTHN_CREDENTIAL_COUNTER: "INVALID_WEBAUTHN_CREDENTIAL_COUNTER",
  INVALID_WEBAUTHN_CREDENTIAL: "INVALID_WEBAUTHN_CREDENTIAL",
  INVALID_WEBAUTHN_PUBLIC_KEY_FORMAT: "INVALID_WEBAUTHN_PUBLIC_KEY_FORMAT",
  INVITES_DISABLED: "INVITES_DISABLED",
  IP_AUTHORIZATION_REQUIRED: "IP_AUTHORIZATION_REQUIRED",
  IP_AUTHORIZATION_RESEND_COOLDOWN: "IP_AUTHORIZATION_RESEND_COOLDOWN",
  IP_AUTHORIZATION_RESEND_LIMIT_EXCEEDED: "IP_AUTHORIZATION_RESEND_LIMIT_EXCEEDED",
  GLOBAL_IP_BANNED: "GLOBAL_IP_BANNED",
  GLOBAL_IP_TEMPORARILY_BANNED: "GLOBAL_IP_TEMPORARILY_BANNED",
  GLOBAL_NETWORK_NOT_ALLOWED: "GLOBAL_NETWORK_NOT_ALLOWED",
  IP_BAN_DECLINED: "IP_BAN_DECLINED",
  IP_BAN_LINKED_TO_DECISION: "IP_BAN_LINKED_TO_DECISION",
  MAX_APPLICATIONS: "MAX_APPLICATIONS",
  MAX_BADGES: "MAX_BADGES",
  MAX_BOOKMARKS: "MAX_BOOKMARKS",
  MAX_ACTIVE_THREADS: "MAX_ACTIVE_THREADS",
  MAX_CATEGORY_CHANNELS: "MAX_CATEGORY_CHANNELS",
  MAX_EMOJIS: "MAX_EMOJIS",
  MAX_FAVORITE_MEMES: "MAX_FAVORITE_MEMES",
  MAX_FRIENDS: "MAX_FRIENDS",
  MAX_FORUM_TAGS: "MAX_FORUM_TAGS",
  MAX_GROUP_DM_RECIPIENTS: "MAX_GROUP_DM_RECIPIENTS",
  MAX_GROUP_DMS: "MAX_GROUP_DMS",
  GROUP_DM_RECIPIENTS_NOT_ADDABLE: "GROUP_DM_RECIPIENTS_NOT_ADDABLE",
  GROUP_DM_MATURE_CONTENT_INELIGIBLE: "GROUP_DM_MATURE_CONTENT_INELIGIBLE",
  MAX_GUILD_CHANNELS: "MAX_GUILD_CHANNELS",
  MAX_GUILD_MEMBERS: "MAX_GUILD_MEMBERS",
  MAX_GUILD_ROLES: "MAX_GUILD_ROLES",
  MAX_GUILDS: "MAX_GUILDS",
  MAX_PINNED_THREADS_IN_FORUM: "MAX_PINNED_THREADS_IN_FORUM",
  MAX_INVITES: "MAX_INVITES",
  MAX_POLL_VOTES: "MAX_POLL_VOTES",
  MAX_REACTIONS: "MAX_REACTIONS",
  MAX_SELF_ASSIGNED_ROLES: "MAX_SELF_ASSIGNED_ROLES",
  MAX_STICKERS: "MAX_STICKERS",
  MAX_THREAD_MEMBERS: "MAX_THREAD_MEMBERS",
  MAX_WEBHOOKS_PER_CHANNEL: "MAX_WEBHOOKS_PER_CHANNEL",
  MAX_WEBHOOKS_PER_GUILD: "MAX_WEBHOOKS_PER_GUILD",
  MEDIA_METADATA_ERROR: "MEDIA_METADATA_ERROR",
  METHOD_NOT_ALLOWED: "METHOD_NOT_ALLOWED",
  MISSING_ACCESS: "MISSING_ACCESS",
  MISSING_ACL: "MISSING_ACL",
  MISSING_AUTHORIZATION: "MISSING_AUTHORIZATION",
  MISSING_OAUTH_SCOPE: "MISSING_OAUTH_SCOPE",
  MISSING_PERMISSIONS: "MISSING_PERMISSIONS",
  NO_ACTIVE_CALL: "NO_ACTIVE_CALL",
  NO_ACTIVE_SUBSCRIPTION: "NO_ACTIVE_SUBSCRIPTION",
  NO_TAGS_AVAILABLE_TO_NON_MODERATORS: "NO_TAGS_AVAILABLE_TO_NON_MODERATORS",
  NOT_FOUND: "NOT_FOUND",
  NOT_IMPLEMENTED: "NOT_IMPLEMENTED",
  NO_PASSKEYS_REGISTERED: "NO_PASSKEYS_REGISTERED",
  NO_PENDING_DELETION: "NO_PENDING_DELETION",
  NO_USERS_WITH_FLUXERTAG_EXIST: "NO_USERS_WITH_FLUXERTAG_EXIST",
  NOT_A_BOT_APPLICATION: "NOT_A_BOT_APPLICATION",
  NOT_A_POLL_MESSAGE: "NOT_A_POLL_MESSAGE",
  NOT_FRIENDS_WITH_USER: "NOT_FRIENDS_WITH_USER",
  NSFW_CONTENT_AGE_RESTRICTED: "NSFW_CONTENT_AGE_RESTRICTED",
  PASSKEY_AUTHENTICATION_FAILED: "PASSKEY_AUTHENTICATION_FAILED",
  PASSKEY_CONFIRMATION_REQUIRED: "PASSKEY_CONFIRMATION_REQUIRED",
  POLL_EXPIRED: "POLL_EXPIRED",
  POLLS_UNAVAILABLE: "POLLS_UNAVAILABLE",
  PREMIUM_PURCHASE_BLOCKED: "PREMIUM_PURCHASE_BLOCKED",
  PREVIEW_MUST_BE_JPEG: "PREVIEW_MUST_BE_JPEG",
  PROCESSING_FAILED: "PROCESSING_FAILED",
  RATE_LIMITED: "RATE_LIMITED",
  REPORT_ALREADY_RESOLVED: "REPORT_ALREADY_RESOLVED",
  REPORT_BANNED: "REPORT_BANNED",
  REPORT_FLOW_OUTDATED: "REPORT_FLOW_OUTDATED",
  REPORT_UNDER_LEGAL_HOLD: "REPORT_UNDER_LEGAL_HOLD",
  RESPONSE_VALIDATION_ERROR: "RESPONSE_VALIDATION_ERROR",
  RESOURCE_LOCKED: "RESOURCE_LOCKED",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  SESSION_TOKEN_MISMATCH: "SESSION_TOKEN_MISMATCH",
  SINGLE_COMMUNITY_CANNOT_CREATE_GUILDS: "SINGLE_COMMUNITY_CANNOT_CREATE_GUILDS",
  SINGLE_COMMUNITY_CANNOT_DELETE: "SINGLE_COMMUNITY_CANNOT_DELETE",
  SINGLE_COMMUNITY_CANNOT_LEAVE: "SINGLE_COMMUNITY_CANNOT_LEAVE",
  INSTANCE_POLICY_TRANSITION_NOT_ALLOWED: "INSTANCE_POLICY_TRANSITION_NOT_ALLOWED",
  SLOWMODE_RATE_LIMITED: "SLOWMODE_RATE_LIMITED",
  SEARCH_INDEX_NOT_READY: "SEARCH_INDEX_NOT_READY",
  SSO_PROVIDER_UNAVAILABLE: "SSO_PROVIDER_UNAVAILABLE",
  SSO_REQUIRED: "SSO_REQUIRED",
  LOCAL_SIGN_IN_METHOD_REQUIRED: "LOCAL_SIGN_IN_METHOD_REQUIRED",
  STREAM_KEY_CHANNEL_MISMATCH: "STREAM_KEY_CHANNEL_MISMATCH",
  STREAM_KEY_SCOPE_MISMATCH: "STREAM_KEY_SCOPE_MISMATCH",
  STRIPE_BILLING_CYCLE_CHANGE_NEEDS_RESUBSCRIBE: "STRIPE_BILLING_CYCLE_CHANGE_NEEDS_RESUBSCRIBE",
  STRIPE_ERROR: "STRIPE_ERROR",
  STRIPE_GIFT_REDEMPTION_IN_PROGRESS: "STRIPE_GIFT_REDEMPTION_IN_PROGRESS",
  STRIPE_INVALID_PRODUCT: "STRIPE_INVALID_PRODUCT",
  STRIPE_INVALID_PRODUCT_CONFIGURATION: "STRIPE_INVALID_PRODUCT_CONFIGURATION",
  STRIPE_NO_ACTIVE_SUBSCRIPTION: "STRIPE_NO_ACTIVE_SUBSCRIPTION",
  STRIPE_NO_PURCHASE_HISTORY: "STRIPE_NO_PURCHASE_HISTORY",
  STRIPE_REFUND_OUTSIDE_WINDOW: "STRIPE_REFUND_OUTSIDE_WINDOW",
  STRIPE_REFUND_COOLDOWN_ACTIVE: "STRIPE_REFUND_COOLDOWN_ACTIVE",
  STRIPE_NO_SUBSCRIPTION: "STRIPE_NO_SUBSCRIPTION",
  STRIPE_PAYMENT_NOT_AVAILABLE: "STRIPE_PAYMENT_NOT_AVAILABLE",
  STRIPE_SUBSCRIPTION_ALREADY_CANCELING: "STRIPE_SUBSCRIPTION_ALREADY_CANCELING",
  STRIPE_SUBSCRIPTION_NOT_CANCELING: "STRIPE_SUBSCRIPTION_NOT_CANCELING",
  STRIPE_WEBHOOK_NOT_AVAILABLE: "STRIPE_WEBHOOK_NOT_AVAILABLE",
  STRIPE_WEBHOOK_SIGNATURE_INVALID: "STRIPE_WEBHOOK_SIGNATURE_INVALID",
  STRIPE_WEBHOOK_SIGNATURE_MISSING: "STRIPE_WEBHOOK_SIGNATURE_MISSING",
  DIRECT_MESSAGES_DISABLED: "DIRECT_MESSAGES_DISABLED",
  FRIENDS_DISABLED: "FRIENDS_DISABLED",
  PERSONAL_NOTES_DISABLED: "PERSONAL_NOTES_DISABLED",
  NEW_CONVERSATIONS_LIMITED: "NEW_CONVERSATIONS_LIMITED",
  OPERATOR_PASS_DELIVERY_CONSENT_REQUIRED: "OPERATOR_PASS_DELIVERY_CONSENT_REQUIRED",
  OPERATOR_PASS_CERTIFICATE_NAME_REJECTED: "OPERATOR_PASS_CERTIFICATE_NAME_REJECTED",
  OPERATOR_PASS_AGE_CONFIRMATION_REQUIRED: "OPERATOR_PASS_AGE_CONFIRMATION_REQUIRED",
  OPERATOR_PASS_OFFER_UNAVAILABLE: "OPERATOR_PASS_OFFER_UNAVAILABLE",
  OPERATOR_PASS_OFFER_BUSY: "OPERATOR_PASS_OFFER_BUSY",
  OPERATOR_PASS_RECIPIENT_NOT_FRIEND: "OPERATOR_PASS_RECIPIENT_NOT_FRIEND",
  OPERATOR_PASS_NOT_TRANSFERABLE: "OPERATOR_PASS_NOT_TRANSFERABLE",
  OPERATOR_PASS_LAST_PASS_CONFIRMATION_REQUIRED: "OPERATOR_PASS_LAST_PASS_CONFIRMATION_REQUIRED",
  UNKNOWN_OPERATOR_PASS_OFFER: "UNKNOWN_OPERATOR_PASS_OFFER",
  UNKNOWN_OPERATOR_PASS_UNIT: "UNKNOWN_OPERATOR_PASS_UNIT",
  OPERATOR_PASS_WALL_NAME_REQUIRED: "OPERATOR_PASS_WALL_NAME_REQUIRED",
  OPERATOR_PASS_WALL_NAME_REJECTED: "OPERATOR_PASS_WALL_NAME_REJECTED",
  OPERATOR_PASS_WALL_QUOTE_INVALID: "OPERATOR_PASS_WALL_QUOTE_INVALID",
  OPERATOR_PASS_WALL_QUOTE_REJECTED: "OPERATOR_PASS_WALL_QUOTE_REJECTED",
  OPERATOR_PASS_NOT_HELD: "OPERATOR_PASS_NOT_HELD",
  UNKNOWN_OPERATOR_PASS_WALL_ENTRY: "UNKNOWN_OPERATOR_PASS_WALL_ENTRY",
  OPERATOR_PASS_RELEASE_ALREADY_PUBLISHED: "OPERATOR_PASS_RELEASE_ALREADY_PUBLISHED",
  OPERATOR_PASS_RELEASE_NOT_READY: "OPERATOR_PASS_RELEASE_NOT_READY",
  UNKNOWN_OPERATOR_PASS_RELEASE_ENTRY: "UNKNOWN_OPERATOR_PASS_RELEASE_ENTRY",
  OPERATOR_PASS_PRICE_CHANGED: "OPERATOR_PASS_PRICE_CHANGED",
  OPERATOR_PASS_REMOVAL_LIMITED_FIRST: "OPERATOR_PASS_REMOVAL_LIMITED_FIRST",
  OPERATOR_PASS_REMOVAL_NOTICE_REQUIRED: "OPERATOR_PASS_REMOVAL_NOTICE_REQUIRED",
  OPERATOR_PASS_EMAIL_UNDELIVERABLE: "OPERATOR_PASS_EMAIL_UNDELIVERABLE",
  OPERATOR_PASS_REMOVED: "OPERATOR_PASS_REMOVED",
  OPERATOR_PASS_TERMS_NOT_ACCEPTED: "OPERATOR_PASS_TERMS_NOT_ACCEPTED",
  OPERATOR_PASS_VISIONARY_UNAVAILABLE: "OPERATOR_PASS_VISIONARY_UNAVAILABLE",
  OPERATOR_PASS_WITHDRAWAL_UNAVAILABLE: "OPERATOR_PASS_WITHDRAWAL_UNAVAILABLE",
  PAYMENT_DISPUTE_EXEMPT: "PAYMENT_DISPUTE_EXEMPT",
  PAYMENT_DISPUTE_REVIEW_CLOSED: "PAYMENT_DISPUTE_REVIEW_CLOSED",
  PAYMENT_DISPUTE_WARNING_TOO_LATE: "PAYMENT_DISPUTE_WARNING_TOO_LATE",
  UNKNOWN_PAYMENT_DISPUTE_REVIEW: "UNKNOWN_PAYMENT_DISPUTE_REVIEW",
  UNKNOWN_OPERATOR_PASS_PURCHASE: "UNKNOWN_OPERATOR_PASS_PURCHASE",
  SUDO_MODE_REQUIRED: "SUDO_MODE_REQUIRED",
  SYNCED_PREFERENCES_CONFLICT: "SYNCED_PREFERENCES_CONFLICT",
  TAG_ALREADY_TAKEN: "TAG_ALREADY_TAKEN",
  TEMPORARY_INVITE_REQUIRES_PRESENCE: "TEMPORARY_INVITE_REQUIRES_PRESENCE",
  TEST_HARNESS_DISABLED: "TEST_HARNESS_DISABLED",
  TEST_HARNESS_FORBIDDEN: "TEST_HARNESS_FORBIDDEN",
  THREAD_ALREADY_CREATED_FOR_MESSAGE: "THREAD_ALREADY_CREATED_FOR_MESSAGE",
  THREAD_ARCHIVED: "THREAD_ARCHIVED",
  THREAD_LOCKED: "THREAD_LOCKED",
  TWO_FA_ALREADY_ENABLED: "TWO_FA_ALREADY_ENABLED",
  TWO_FACTOR_REQUIRED: "TWO_FACTOR_REQUIRED",
  UNAUTHORIZED: "UNAUTHORIZED",
  UNCLAIMED_ACCOUNT_CANNOT_ACCEPT_FRIEND_REQUESTS: "UNCLAIMED_ACCOUNT_CANNOT_ACCEPT_FRIEND_REQUESTS",
  UNCLAIMED_ACCOUNT_CANNOT_ADD_REACTIONS: "UNCLAIMED_ACCOUNT_CANNOT_ADD_REACTIONS",
  UNCLAIMED_ACCOUNT_CANNOT_VOTE: "UNCLAIMED_ACCOUNT_CANNOT_VOTE",
  UNCLAIMED_ACCOUNT_CANNOT_CREATE_APPLICATIONS: "UNCLAIMED_ACCOUNT_CANNOT_CREATE_APPLICATIONS",
  UNCLAIMED_ACCOUNT_CANNOT_CREATE_GUILDS: "UNCLAIMED_ACCOUNT_CANNOT_CREATE_GUILDS",
  UNCLAIMED_ACCOUNT_CANNOT_JOIN_GROUP_DMS: "UNCLAIMED_ACCOUNT_CANNOT_JOIN_GROUP_DMS",
  UNCLAIMED_ACCOUNT_CANNOT_JOIN_ONE_ON_ONE_VOICE_CALLS: "UNCLAIMED_ACCOUNT_CANNOT_JOIN_ONE_ON_ONE_VOICE_CALLS",
  UNCLAIMED_ACCOUNT_CANNOT_JOIN_VOICE_CHANNELS: "UNCLAIMED_ACCOUNT_CANNOT_JOIN_VOICE_CHANNELS",
  UNCLAIMED_ACCOUNT_CANNOT_MAKE_PURCHASES: "UNCLAIMED_ACCOUNT_CANNOT_MAKE_PURCHASES",
  UNCLAIMED_ACCOUNT_CANNOT_SEND_DIRECT_MESSAGES: "UNCLAIMED_ACCOUNT_CANNOT_SEND_DIRECT_MESSAGES",
  UNCLAIMED_ACCOUNT_CANNOT_SEND_FRIEND_REQUESTS: "UNCLAIMED_ACCOUNT_CANNOT_SEND_FRIEND_REQUESTS",
  UNCLAIMED_ACCOUNT_CANNOT_SEND_MESSAGES: "UNCLAIMED_ACCOUNT_CANNOT_SEND_MESSAGES",
  UNCLAIMED_ACCOUNT_CANNOT_SUBMIT_REPORTS: "UNCLAIMED_ACCOUNT_CANNOT_SUBMIT_REPORTS",
  UNKNOWN_BADGE: "UNKNOWN_BADGE",
  UNKNOWN_BAN: "UNKNOWN_BAN",
  UNKNOWN_CHANNEL: "UNKNOWN_CHANNEL",
  UNKNOWN_CONNECTION_PROVIDER: "UNKNOWN_CONNECTION_PROVIDER",
  UNKNOWN_EMOJI: "UNKNOWN_EMOJI",
  UNKNOWN_ENFORCEMENT_DECISION: "UNKNOWN_ENFORCEMENT_DECISION",
  UNKNOWN_FAVORITE_MEME: "UNKNOWN_FAVORITE_MEME",
  UNKNOWN_FORUM_TAG: "UNKNOWN_FORUM_TAG",
  UNKNOWN_GIFT_CODE: "UNKNOWN_GIFT_CODE",
  UNKNOWN_GUILD: "UNKNOWN_GUILD",
  UNKNOWN_HARVEST: "UNKNOWN_HARVEST",
  UNKNOWN_INVITE: "UNKNOWN_INVITE",
  UNKNOWN_MEMBER: "UNKNOWN_MEMBER",
  UNKNOWN_MESSAGE: "UNKNOWN_MESSAGE",
  UNKNOWN_POLL_ANSWER: "UNKNOWN_POLL_ANSWER",
  UNKNOWN_ORIGIN_HANDOFF: "UNKNOWN_ORIGIN_HANDOFF",
  UNKNOWN_PASSKEY_BRIDGE: "UNKNOWN_PASSKEY_BRIDGE",
  UNKNOWN_PASSKEY_MIGRATION: "UNKNOWN_PASSKEY_MIGRATION",
  UNKNOWN_REPORT: "UNKNOWN_REPORT",
  UNKNOWN_ROLE: "UNKNOWN_ROLE",
  UNKNOWN_STICKER: "UNKNOWN_STICKER",
  UNKNOWN_THREAD_MEMBER: "UNKNOWN_THREAD_MEMBER",
  UNKNOWN_USER_FLAG: "UNKNOWN_USER_FLAG",
  UNKNOWN_USER: "UNKNOWN_USER",
  UNKNOWN_VOICE_REGION: "UNKNOWN_VOICE_REGION",
  UNKNOWN_VOICE_SERVER: "UNKNOWN_VOICE_SERVER",
  UNKNOWN_WEBAUTHN_CREDENTIAL: "UNKNOWN_WEBAUTHN_CREDENTIAL",
  UNKNOWN_APPLICATION: "UNKNOWN_APPLICATION",
  UNKNOWN_WEBHOOK: "UNKNOWN_WEBHOOK",
  WEBHOOK_FORUM_TARGET_CONFLICT: "WEBHOOK_FORUM_TARGET_CONFLICT",
  WEBHOOK_FORUM_TARGET_REQUIRED: "WEBHOOK_FORUM_TARGET_REQUIRED",
  WEBHOOK_SERVICE_FORUM_UNSUPPORTED: "WEBHOOK_SERVICE_FORUM_UNSUPPORTED",
  WEBHOOK_THREAD_NAME_REQUIRES_FORUM: "WEBHOOK_THREAD_NAME_REQUIRES_FORUM",
  USERNAME_NOT_AVAILABLE: "USERNAME_NOT_AVAILABLE",
  USERNAME_SIGN_IN_ONLY: "USERNAME_SIGN_IN_ONLY",
  UPDATE_FAILED: "UPDATE_FAILED",
  USER_BANNED_FROM_GUILD: "USER_BANNED_FROM_GUILD",
  USER_IP_BANNED_FROM_GUILD: "USER_IP_BANNED_FROM_GUILD",
  USER_NOT_IN_VOICE: "USER_NOT_IN_VOICE",
  USER_OWNS_GUILDS: "USER_OWNS_GUILDS",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  VOICE_CHANNEL_FULL: "VOICE_CHANNEL_FULL",
  VOICE_JOIN_ENDPOINT_INVALID: "VOICE_JOIN_ENDPOINT_INVALID",
  VOICE_JOIN_ENDPOINT_UNREACHABLE: "VOICE_JOIN_ENDPOINT_UNREACHABLE",
  VOICE_JOIN_KEY_MISMATCH: "VOICE_JOIN_KEY_MISMATCH",
  VOICE_JOIN_TOKEN_BUSY: "VOICE_JOIN_TOKEN_BUSY",
  VOICE_JOIN_TOKEN_INVALID: "VOICE_JOIN_TOKEN_INVALID",
  VOICE_NODE_SIGNATURE_INVALID: "VOICE_NODE_SIGNATURE_INVALID",
  VOICE_NODE_TOKEN_EXPIRED: "VOICE_NODE_TOKEN_EXPIRED",
  VOICE_NODE_UNKNOWN: "VOICE_NODE_UNKNOWN",
  VOICE_SERVER_API_KEY_IN_USE: "VOICE_SERVER_API_KEY_IN_USE",
  VOICE_SERVER_ID_IN_USE: "VOICE_SERVER_ID_IN_USE",
  WEBAUTHN_CREDENTIAL_LIMIT_REACHED: "WEBAUTHN_CREDENTIAL_LIMIT_REACHED",
  ACCOUNT_VERIFICATION_REQUIRED: "ACCOUNT_VERIFICATION_REQUIRED",
  DATE_OF_BIRTH_REQUIRED: "DATE_OF_BIRTH_REQUIRED",
  DATE_OF_BIRTH_ALREADY_SET: "DATE_OF_BIRTH_ALREADY_SET",
  ACCOUNT_BELOW_MINIMUM_AGE: "ACCOUNT_BELOW_MINIMUM_AGE",
  UNKNOWN_SIGN_IN_TICKET: "UNKNOWN_SIGN_IN_TICKET",
  INVALID_SIGN_IN_CODE: "INVALID_SIGN_IN_CODE",
  SIGN_IN_CODE_EXPIRED: "SIGN_IN_CODE_EXPIRED",
  EMAIL_CODE_RESEND_COOLDOWN: "EMAIL_CODE_RESEND_COOLDOWN",
  EMAIL_CODES_UNAVAILABLE: "EMAIL_CODES_UNAVAILABLE",
  PASSWORD_SIGN_IN_REQUIRED: "PASSWORD_SIGN_IN_REQUIRED",
  SUDO_SECOND_FACTOR_REQUIRED: "SUDO_SECOND_FACTOR_REQUIRED",
  INSTANT_ACCOUNTS_DISABLED: "INSTANT_ACCOUNTS_DISABLED",
  UNKNOWN_ACCOUNT_HANDOFF: "UNKNOWN_ACCOUNT_HANDOFF",
  INVALID_ACCOUNT_HANDOFF_NONCE: "INVALID_ACCOUNT_HANDOFF_NONCE",
  ACCOUNT_ALREADY_CLAIMED: "ACCOUNT_ALREADY_CLAIMED",
  USE_CLAIM_ROUTE: "USE_CLAIM_ROUTE",
  PASSWORD_REQUIRED_TO_CLAIM: "PASSWORD_REQUIRED_TO_CLAIM",
  GUILD_VISITS_DISABLED: "GUILD_VISITS_DISABLED",
  GUILD_VISIT_AGE_RESTRICTED: "GUILD_VISIT_AGE_RESTRICTED",
  GUILD_VISIT_NOT_FOUND: "GUILD_VISIT_NOT_FOUND",
  CHANNEL_MUST_BE_STAGE: "CHANNEL_MUST_BE_STAGE",
  STAGE_ALREADY_OPEN: "STAGE_ALREADY_OPEN",
  UNKNOWN_STAGE_INSTANCE: "UNKNOWN_STAGE_INSTANCE",
  UNKNOWN_VOICE_STATE: "UNKNOWN_VOICE_STATE",
  USER_NOT_IN_STAGE: "USER_NOT_IN_STAGE",
  STAGE_SPEAKERS_FULL: "STAGE_SPEAKERS_FULL",
  STAGE_REQUEST_QUEUE_FULL: "STAGE_REQUEST_QUEUE_FULL",
  STAGE_FULL: "STAGE_FULL",
  STAGE_PRIVACY_LEVEL_UNSUPPORTED: "STAGE_PRIVACY_LEVEL_UNSUPPORTED",
  UNKNOWN_GUILD_SCHEDULED_EVENT: "UNKNOWN_GUILD_SCHEDULED_EVENT",
  REQUEST_TO_SPEAK_TIMESTAMP_INVALID: "REQUEST_TO_SPEAK_TIMESTAMP_INVALID",
  CANNOT_CHANGE_CHANNEL_TYPE: "CANNOT_CHANGE_CHANNEL_TYPE",
  STAGE_CHANNELS_UNAVAILABLE: "STAGE_CHANNELS_UNAVAILABLE",
  SELF_ASSIGNABLE_ROLES_UNAVAILABLE: "SELF_ASSIGNABLE_ROLES_UNAVAILABLE",
  STAGE_CLIENT_UNSUPPORTED: "STAGE_CLIENT_UNSUPPORTED",
  STAGE_UNAVAILABLE: "STAGE_UNAVAILABLE"
};

// ../packages/constants/src/ValidationErrorCodes.ts
var ValidationErrorCodes = {
  ACCENT_COLOR_CHANGED_TOO_MANY_TIMES: "ACCENT_COLOR_CHANGED_TOO_MANY_TIMES",
  AFK_CHANNEL_MUST_BE_IN_GUILD: "AFK_CHANNEL_MUST_BE_IN_GUILD",
  AFK_CHANNEL_MUST_BE_VOICE: "AFK_CHANNEL_MUST_BE_VOICE",
  STAGE_CHANNEL_CANNOT_BE_PEER_TO_PEER: "STAGE_CHANNEL_CANNOT_BE_PEER_TO_PEER",
  AGE_RESTRICTED: "AGE_RESTRICTED",
  ALL_CHANNELS_MUST_BELONG_TO_GUILD: "ALL_CHANNELS_MUST_BELONG_TO_GUILD",
  ANIMATED_AVATARS_REQUIRE_PREMIUM: "ANIMATED_AVATARS_REQUIRE_PREMIUM",
  ANIMATED_GUILD_BANNER_REQUIRES_FEATURE: "ANIMATED_GUILD_BANNER_REQUIRES_FEATURE",
  ATTACHMENT_ID_NOT_FOUND_IN_MESSAGE: "ATTACHMENT_ID_NOT_FOUND_IN_MESSAGE",
  ATTACHMENT_MUST_BE_IMAGE: "ATTACHMENT_MUST_BE_IMAGE",
  ATTACHMENTS_NOT_ALLOWED_FOR_MESSAGE: "ATTACHMENTS_NOT_ALLOWED_FOR_MESSAGE",
  AVATAR_CHANGED_TOO_MANY_TIMES: "AVATAR_CHANGED_TOO_MANY_TIMES",
  BANNER_CHANGED_TOO_MANY_TIMES: "BANNER_CHANGED_TOO_MANY_TIMES",
  BANNERS_REQUIRE_PREMIUM: "BANNERS_REQUIRE_PREMIUM",
  BASE64_LENGTH_INVALID: "BASE64_LENGTH_INVALID",
  BIO_CHANGED_TOO_MANY_TIMES: "BIO_CHANGED_TOO_MANY_TIMES",
  CANNOT_ADD_YOURSELF_TO_GROUP_DM: "CANNOT_ADD_YOURSELF_TO_GROUP_DM",
  CANNOT_DELETE_MORE_THAN_100_MESSAGES: "CANNOT_DELETE_MORE_THAN_100_MESSAGES",
  CANNOT_DM_YOURSELF: "CANNOT_DM_YOURSELF",
  CANNOT_EDIT_ATTACHMENT_METADATA: "CANNOT_EDIT_ATTACHMENT_METADATA",
  CANNOT_LEAVE_GUILD_AS_OWNER: "CANNOT_LEAVE_GUILD_AS_OWNER",
  CANNOT_POSITION_CHANNEL_RELATIVE_TO_ITSELF: "CANNOT_POSITION_CHANNEL_RELATIVE_TO_ITSELF",
  CANNOT_PRELOAD_MORE_THAN_100_CHANNELS: "CANNOT_PRELOAD_MORE_THAN_100_CHANNELS",
  CANNOT_REFERENCE_ATTACHMENTS_WITHOUT_ATTACHMENTS: "CANNOT_REFERENCE_ATTACHMENTS_WITHOUT_ATTACHMENTS",
  CANNOT_REORDER_EVERYONE_ROLE: "CANNOT_REORDER_EVERYONE_ROLE",
  CANNOT_REPLY_TO_SYSTEM_MESSAGE: "CANNOT_REPLY_TO_SYSTEM_MESSAGE",
  CANNOT_SET_HOIST_FOR_EVERYONE_ROLE: "CANNOT_SET_HOIST_FOR_EVERYONE_ROLE",
  CANNOT_SET_ICON_ON_EVERYONE_ROLE: "CANNOT_SET_ICON_ON_EVERYONE_ROLE",
  CANNOT_SPECIFY_BOTH_BEFORE_AND_AFTER: "CANNOT_SPECIFY_BOTH_BEFORE_AND_AFTER",
  CATEGORIES_CANNOT_HAVE_PARENT_CHANNEL: "CATEGORIES_CANNOT_HAVE_PARENT_CHANNEL",
  CATEGORIES_CANNOT_HAVE_PARENTS: "CATEGORIES_CANNOT_HAVE_PARENTS",
  CHANGING_DISCRIMINATOR_REQUIRES_PREMIUM: "CHANGING_DISCRIMINATOR_REQUIRES_PREMIUM",
  CHANNEL_DOES_NOT_EXIST: "CHANNEL_DOES_NOT_EXIST",
  CHANNEL_ID_IS_REQUIRED: "CHANNEL_ID_IS_REQUIRED",
  CHANNEL_MUST_BE_DM_OR_GROUP_DM: "CHANNEL_MUST_BE_DM_OR_GROUP_DM",
  CHANNEL_MUST_BE_VOICE: "CHANNEL_MUST_BE_VOICE",
  CHANNEL_NOT_FOUND: "CHANNEL_NOT_FOUND",
  COLOR_VALUE_TOO_HIGH: "COLOR_VALUE_TOO_HIGH",
  COLOR_VALUE_TOO_LOW: "COLOR_VALUE_TOO_LOW",
  CONTENT_EXCEEDS_MAX_LENGTH: "CONTENT_EXCEEDS_MAX_LENGTH",
  CONTEXT_CHANNEL_OR_GUILD_ID_REQUIRED: "CONTEXT_CHANNEL_OR_GUILD_ID_REQUIRED",
  CUSTOM_EMOJI_NOT_FOUND: "CUSTOM_EMOJI_NOT_FOUND",
  CUSTOM_EMOJIS_REQUIRE_PREMIUM_OUTSIDE_SOURCE: "CUSTOM_EMOJIS_REQUIRE_PREMIUM_OUTSIDE_SOURCE",
  CUSTOM_STICKER_NOT_FOUND: "CUSTOM_STICKER_NOT_FOUND",
  CUSTOM_STICKERS_IN_DMS_REQUIRE_PREMIUM: "CUSTOM_STICKERS_IN_DMS_REQUIRE_PREMIUM",
  CUSTOM_STICKERS_REQUIRE_PREMIUM_OUTSIDE_SOURCE: "CUSTOM_STICKERS_REQUIRE_PREMIUM_OUTSIDE_SOURCE",
  DISCRIMINATOR_INVALID_FORMAT: "DISCRIMINATOR_INVALID_FORMAT",
  DISCRIMINATOR_NOT_SUPPORTED_ON_INSTANCE: "DISCRIMINATOR_NOT_SUPPORTED_ON_INSTANCE",
  DISCRIMINATOR_OUT_OF_RANGE: "DISCRIMINATOR_OUT_OF_RANGE",
  DUPLICATE_ATTACHMENT_IDS_NOT_ALLOWED: "DUPLICATE_ATTACHMENT_IDS_NOT_ALLOWED",
  DUPLICATE_FILE_INDEX: "DUPLICATE_FILE_INDEX",
  DUPLICATE_RECIPIENTS_NOT_ALLOWED: "DUPLICATE_RECIPIENTS_NOT_ALLOWED",
  DUPLICATE_SELF_ASSIGNABLE_ROLE: "DUPLICATE_SELF_ASSIGNABLE_ROLE",
  SELF_ASSIGNABLE_ROLE_HAS_ELEVATED_PERMISSIONS: "SELF_ASSIGNABLE_ROLE_HAS_ELEVATED_PERMISSIONS",
  SELF_ASSIGNABLE_ROLE_ABOVE_MODERATOR_ROLES: "SELF_ASSIGNABLE_ROLE_ABOVE_MODERATOR_ROLES",
  VOICE_MESSAGES_ATTACHMENT_MUST_BE_AUDIO: "VOICE_MESSAGES_ATTACHMENT_MUST_BE_AUDIO",
  VOICE_MESSAGES_ATTACHMENT_WAVEFORM_REQUIRED: "VOICE_MESSAGES_ATTACHMENT_WAVEFORM_REQUIRED",
  VOICE_MESSAGES_ATTACHMENT_DURATION_REQUIRED: "VOICE_MESSAGES_ATTACHMENT_DURATION_REQUIRED",
  VOICE_MESSAGES_CANNOT_HAVE_CONTENT: "VOICE_MESSAGES_CANNOT_HAVE_CONTENT",
  VOICE_MESSAGES_CANNOT_HAVE_EMBEDS: "VOICE_MESSAGES_CANNOT_HAVE_EMBEDS",
  VOICE_MESSAGES_CANNOT_HAVE_A_POLL: "VOICE_MESSAGES_CANNOT_HAVE_A_POLL",
  VOICE_MESSAGES_CANNOT_HAVE_FAVORITE_MEMES: "VOICE_MESSAGES_CANNOT_HAVE_FAVORITE_MEMES",
  VOICE_MESSAGES_CANNOT_HAVE_STICKERS: "VOICE_MESSAGES_CANNOT_HAVE_STICKERS",
  VOICE_MESSAGES_DURATION_EXCEEDS_LIMIT: "VOICE_MESSAGES_DURATION_EXCEEDS_LIMIT",
  VOICE_MESSAGES_REQUIRE_SINGLE_ATTACHMENT: "VOICE_MESSAGES_REQUIRE_SINGLE_ATTACHMENT",
  EMAIL_ALREADY_IN_USE: "EMAIL_ALREADY_IN_USE",
  EMAIL_IS_REQUIRED: "EMAIL_IS_REQUIRED",
  EMAIL_LENGTH_INVALID: "EMAIL_LENGTH_INVALID",
  EMAIL_MUST_BE_CHANGED_VIA_TOKEN: "EMAIL_MUST_BE_CHANGED_VIA_TOKEN",
  TAG_STYLE_REQUIRES_EMAIL_SIGN_IN: "TAG_STYLE_REQUIRES_EMAIL_SIGN_IN",
  INSTANT_ACCOUNTS_REQUIRE_CAPTCHA: "INSTANT_ACCOUNTS_REQUIRE_CAPTCHA",
  CAPTCHA_REQUIRED_BY_INSTANT_ACCOUNTS: "CAPTCHA_REQUIRED_BY_INSTANT_ACCOUNTS",
  IDENTIFIER_FIRST_REQUIRES_EMAIL_IDENTITY: "IDENTIFIER_FIRST_REQUIRES_EMAIL_IDENTITY",
  EMAIL_DELIVERY_REQUIRES_EMAIL_IDENTITY: "EMAIL_DELIVERY_REQUIRES_EMAIL_IDENTITY",
  VERIFICATION_BASIS_REQUIRES_EMAIL_DELIVERY: "VERIFICATION_BASIS_REQUIRES_EMAIL_DELIVERY",
  EMAIL_TOKEN_EXPIRED: "EMAIL_TOKEN_EXPIRED",
  EMAIL_DOMAIN_CANNOT_RECEIVE_MAIL: "EMAIL_DOMAIN_CANNOT_RECEIVE_MAIL",
  EMAIL_DOMAIN_NOT_ALLOWED: "EMAIL_DOMAIN_NOT_ALLOWED",
  EMAIL_DOMAIN_NOT_ALLOWED_FOR_SSO: "EMAIL_DOMAIN_NOT_ALLOWED_FOR_SSO",
  ENFORCEMENT_AUTOMATION_NOT_ALLOWED: "ENFORCEMENT_AUTOMATION_NOT_ALLOWED",
  ENFORCEMENT_CONFIRMATIONS_REQUIRED: "ENFORCEMENT_CONFIRMATIONS_REQUIRED",
  ENFORCEMENT_EVIDENCE_DM_UNREPORTED: "ENFORCEMENT_EVIDENCE_DM_UNREPORTED",
  ENFORCEMENT_EVIDENCE_NOT_ALLOWED: "ENFORCEMENT_EVIDENCE_NOT_ALLOWED",
  ENFORCEMENT_EVIDENCE_NOT_FOUND: "ENFORCEMENT_EVIDENCE_NOT_FOUND",
  ENFORCEMENT_EVIDENCE_NOT_SUBJECT: "ENFORCEMENT_EVIDENCE_NOT_SUBJECT",
  ENFORCEMENT_EVIDENCE_REQUIRED: "ENFORCEMENT_EVIDENCE_REQUIRED",
  ENFORCEMENT_FACTS_REQUIRED: "ENFORCEMENT_FACTS_REQUIRED",
  ENFORCEMENT_INTERNAL_NOTE_REQUIRED: "ENFORCEMENT_INTERNAL_NOTE_REQUIRED",
  ENFORCEMENT_KIND_NOT_ALLOWED: "ENFORCEMENT_KIND_NOT_ALLOWED",
  ENFORCEMENT_LIMIT_END_INVALID: "ENFORCEMENT_LIMIT_END_INVALID",
  ENFORCEMENT_LIMIT_NOT_ALLOWED: "ENFORCEMENT_LIMIT_NOT_ALLOWED",
  ENFORCEMENT_NETWORK_BLOCK_NOT_ALLOWED: "ENFORCEMENT_NETWORK_BLOCK_NOT_ALLOWED",
  ENFORCEMENT_NETWORK_SHARED: "ENFORCEMENT_NETWORK_SHARED",
  ENFORCEMENT_NETWORK_UNKNOWN: "ENFORCEMENT_NETWORK_UNKNOWN",
  ENFORCEMENT_OUTCOME_NOT_ALLOWED: "ENFORCEMENT_OUTCOME_NOT_ALLOWED",
  ENFORCEMENT_PERMANENT_REQUIRED: "ENFORCEMENT_PERMANENT_REQUIRED",
  ENFORCEMENT_REPORT_MISMATCH: "ENFORCEMENT_REPORT_MISMATCH",
  ENFORCEMENT_REPORT_REQUIRED: "ENFORCEMENT_REPORT_REQUIRED",
  ENFORCEMENT_RIGHTS_HOLDER_NOT_ALLOWED: "ENFORCEMENT_RIGHTS_HOLDER_NOT_ALLOWED",
  ENFORCEMENT_RIGHTS_HOLDER_REQUIRED: "ENFORCEMENT_RIGHTS_HOLDER_REQUIRED",
  ENFORCEMENT_STATEMENT_NOT_ALLOWED: "ENFORCEMENT_STATEMENT_NOT_ALLOWED",
  EMBED_INDEX_OUT_OF_BOUNDS: "EMBED_INDEX_OUT_OF_BOUNDS",
  EMBED_SPLASH_REQUIRES_FEATURE: "EMBED_SPLASH_REQUIRES_FEATURE",
  EMBEDS_EXCEED_MAX_CHARACTERS: "EMBEDS_EXCEED_MAX_CHARACTERS",
  FAILED_TO_PARSE_MULTIPART_FORM_DATA: "FAILED_TO_PARSE_MULTIPART_FORM_DATA",
  FAILED_TO_FETCH_SSO_USER_INFO: "FAILED_TO_FETCH_SSO_USER_INFO",
  FAILED_TO_PARSE_SSO_USER_INFO: "FAILED_TO_PARSE_SSO_USER_INFO",
  FAILED_TO_UPLOAD_IMAGE: "FAILED_TO_UPLOAD_IMAGE",
  FAVORITE_MEME_NAME_REQUIRED: "FAVORITE_MEME_NAME_REQUIRED",
  FAVORITE_MEME_NOT_FOUND: "FAVORITE_MEME_NOT_FOUND",
  FILE_INDEX_EXCEEDS_MAXIMUM: "FILE_INDEX_EXCEEDS_MAXIMUM",
  FILE_NOT_FOUND: "FILE_NOT_FOUND",
  FLAG_REQUIRES_ENFORCEMENT_ROUTE: "FLAG_REQUIRES_ENFORCEMENT_ROUTE",
  FILENAME_LENGTH_INVALID: "FILENAME_LENGTH_INVALID",
  FORWARD_MESSAGES_CANNOT_CONTAIN_CONTENT: "FORWARD_MESSAGES_CANNOT_CONTAIN_CONTENT",
  FORWARD_REFERENCE_REQUIRES_CHANNEL_AND_MESSAGE: "FORWARD_REFERENCE_REQUIRES_CHANNEL_AND_MESSAGE",
  GIFT_QUANTITY_NOT_ALLOWED: "GIFT_QUANTITY_NOT_ALLOWED",
  GIFT_RECIPIENT_AND_COMMUNITY_EXCLUSIVE: "GIFT_RECIPIENT_AND_COMMUNITY_EXCLUSIVE",
  GIFT_RECIPIENT_IS_SELF: "GIFT_RECIPIENT_IS_SELF",
  GLOBAL_NAME_CANNOT_CONTAIN_RESERVED_TERMS: "GLOBAL_NAME_CANNOT_CONTAIN_RESERVED_TERMS",
  GLOBAL_NAME_LENGTH_INVALID: "GLOBAL_NAME_LENGTH_INVALID",
  GLOBAL_NAME_RESERVED_VALUE: "GLOBAL_NAME_RESERVED_VALUE",
  GUILD_BANNER_REQUIRES_FEATURE: "GUILD_BANNER_REQUIRES_FEATURE",
  GUILD_FEATURE_NOT_TOGGLEABLE: "GUILD_FEATURE_NOT_TOGGLEABLE",
  DISCOVERABLE_GUILD_VERIFICATION_LEVEL_TOO_LOW: "DISCOVERABLE_GUILD_VERIFICATION_LEVEL_TOO_LOW",
  GUILD_ID_REQUIRED_FOR_SEARCH_INDEX: "GUILD_ID_REQUIRED_FOR_SEARCH_INDEX",
  GUILD_ID_MUST_MATCH_REFERENCED_MESSAGE: "GUILD_ID_MUST_MATCH_REFERENCED_MESSAGE",
  IMAGE_DIMENSIONS_OUT_OF_RANGE: "IMAGE_DIMENSIONS_OUT_OF_RANGE",
  IMAGE_SIZE_EXCEEDS_LIMIT: "IMAGE_SIZE_EXCEEDS_LIMIT",
  INTEGER_OUT_OF_INT64_RANGE: "INTEGER_OUT_OF_INT64_RANGE",
  SNOWFLAKE_OUT_OF_RANGE: "SNOWFLAKE_OUT_OF_RANGE",
  IMPLAUSIBLE_DATE_OF_BIRTH: "IMPLAUSIBLE_DATE_OF_BIRTH",
  INVALID_ALLOWED_DOMAIN: "INVALID_ALLOWED_DOMAIN",
  INVALID_AUDIT_LOG_REASON: "INVALID_AUDIT_LOG_REASON",
  INVALID_BASE64_FORMAT: "INVALID_BASE64_FORMAT",
  INVALID_CHANNEL_ID: "INVALID_CHANNEL_ID",
  INVALID_CODE: "INVALID_CODE",
  INVALID_DATE_OF_BIRTH_FORMAT: "INVALID_DATE_OF_BIRTH_FORMAT",
  INVALID_EMAIL_ADDRESS: "INVALID_EMAIL_ADDRESS",
  INVALID_EMAIL_FORMAT: "INVALID_EMAIL_FORMAT",
  INVALID_EMAIL_LOCAL_PART: "INVALID_EMAIL_LOCAL_PART",
  INVALID_EMAIL_OR_PASSWORD: "INVALID_EMAIL_OR_PASSWORD",
  INVALID_EMAIL_TOKEN: "INVALID_EMAIL_TOKEN",
  INVALID_LOGIN_OR_PASSWORD: "INVALID_LOGIN_OR_PASSWORD",
  INSTANCE_ADDRESS_REQUIRED: "INSTANCE_ADDRESS_REQUIRED",
  INVALID_FILE_FIELD_NAME: "INVALID_FILE_FIELD_NAME",
  INVALID_FORMAT: "INVALID_FORMAT",
  INVALID_IMAGE_FORMAT: "INVALID_IMAGE_FORMAT",
  INVALID_INTEGER_FORMAT: "INVALID_INTEGER_FORMAT",
  INVALID_SNOWFLAKE_FORMAT: "INVALID_SNOWFLAKE_FORMAT",
  INVALID_ISO_TIMESTAMP: "INVALID_ISO_TIMESTAMP",
  INVALID_JSON_IN_PAYLOAD_JSON: "INVALID_JSON_IN_PAYLOAD_JSON",
  INVALID_MESSAGE_DATA: "INVALID_MESSAGE_DATA",
  INVALID_MFA_CODE: "INVALID_MFA_CODE",
  INVALID_OR_EXPIRED_AUTHORIZATION_TICKET: "INVALID_OR_EXPIRED_AUTHORIZATION_TICKET",
  INVALID_OR_EXPIRED_AUTHORIZATION_TOKEN: "INVALID_OR_EXPIRED_AUTHORIZATION_TOKEN",
  INVALID_OR_EXPIRED_RESET_TOKEN: "INVALID_OR_EXPIRED_RESET_TOKEN",
  INVALID_OR_EXPIRED_REVERT_TOKEN: "INVALID_OR_EXPIRED_REVERT_TOKEN",
  INVALID_OR_EXPIRED_SSO_STATE: "INVALID_OR_EXPIRED_SSO_STATE",
  INVALID_OR_EXPIRED_TICKET: "INVALID_OR_EXPIRED_TICKET",
  INVALID_OR_EXPIRED_VERIFICATION_TOKEN: "INVALID_OR_EXPIRED_VERIFICATION_TOKEN",
  INVALID_OR_RESTRICTED_RTC_REGION: "INVALID_OR_RESTRICTED_RTC_REGION",
  INVALID_PARENT_CHANNEL: "INVALID_PARENT_CHANNEL",
  INVALID_PASSWORD: "INVALID_PASSWORD",
  INVALID_PROOF_TOKEN: "INVALID_PROOF_TOKEN",
  INVALID_RECOVERY_KEY: "INVALID_RECOVERY_KEY",
  INVALID_ROLE_ID: "INVALID_ROLE_ID",
  INVALID_RTC_REGION: "INVALID_RTC_REGION",
  INVALID_SNOWFLAKE: "INVALID_SNOWFLAKE",
  INVALID_SSO_AUTHORIZATION_CODE: "INVALID_SSO_AUTHORIZATION_CODE",
  INVALID_SSO_TOKEN: "INVALID_SSO_TOKEN",
  INVALID_TIMEOUT_VALUE: "INVALID_TIMEOUT_VALUE",
  INVALID_TIMEZONE_IDENTIFIER: "INVALID_TIMEZONE_IDENTIFIER",
  INVALID_TRUSTED_DOMAINS: "INVALID_TRUSTED_DOMAINS",
  INVALID_URL_FORMAT: "INVALID_URL_FORMAT",
  INVALID_URL_OR_ATTACHMENT_FORMAT: "INVALID_URL_OR_ATTACHMENT_FORMAT",
  INVALID_VERIFICATION_CODE: "INVALID_VERIFICATION_CODE",
  INVITE_SPLASH_REQUIRES_FEATURE: "INVITE_SPLASH_REQUIRES_FEATURE",
  MEDIA_ALREADY_IN_FAVORITE_MEMES: "MEDIA_ALREADY_IN_FAVORITE_MEMES",
  MAX_FAVORITE_MEME_TAGS_EXCEEDED: "MAX_FAVORITE_MEME_TAGS_EXCEEDED",
  MESSAGE_HISTORY_CUTOFF_BEFORE_GUILD_CREATION: "MESSAGE_HISTORY_CUTOFF_BEFORE_GUILD_CREATION",
  MESSAGE_HISTORY_CUTOFF_IN_FUTURE: "MESSAGE_HISTORY_CUTOFF_IN_FUTURE",
  MESSAGE_IDS_CANNOT_BE_EMPTY: "MESSAGE_IDS_CANNOT_BE_EMPTY",
  MESSAGE_SHRED_PREVIEW_CHANGED: "MESSAGE_SHRED_PREVIEW_CHANGED",
  MESSAGES_ARRAY_REQUIRED_AND_NOT_EMPTY: "MESSAGES_ARRAY_REQUIRED_AND_NOT_EMPTY",
  MESSAGES_WITH_SNAPSHOTS_CANNOT_BE_EDITED: "MESSAGES_WITH_SNAPSHOTS_CANNOT_BE_EDITED",
  MODERATION_BASIS_REQUIRED: "MODERATION_BASIS_REQUIRED",
  MULTIPLE_FILES_FOR_INDEX_NOT_ALLOWED: "MULTIPLE_FILES_FOR_INDEX_NOT_ALLOWED",
  SEARCH_FILTER_NEEDS_MEMBERSHIP: "SEARCH_FILTER_NEEDS_MEMBERSHIP",
  MUST_AGREE_TO_TOS_AND_PRIVACY_POLICY: "MUST_AGREE_TO_TOS_AND_PRIVACY_POLICY",
  MUST_BE_MINIMUM_AGE: "MUST_BE_MINIMUM_AGE",
  MUST_ENABLE_2FA_BEFORE_REQUIRING_FOR_MODS: "MUST_ENABLE_2FA_BEFORE_REQUIRING_FOR_MODS",
  MUST_HAVE_EMAIL_TO_CHANGE_IT: "MUST_HAVE_EMAIL_TO_CHANGE_IT",
  MUST_START_SESSION_BEFORE_SENDING: "MUST_START_SESSION_BEFORE_SENDING",
  NAME_EMPTY_AFTER_NORMALIZATION: "NAME_EMPTY_AFTER_NORMALIZATION",
  NEW_EMAIL_MUST_BE_DIFFERENT: "NEW_EMAIL_MUST_BE_DIFFERENT",
  NO_FILE_FOR_ATTACHMENT_METADATA: "NO_FILE_FOR_ATTACHMENT_METADATA",
  NO_FILE_FOR_ATTACHMENT: "NO_FILE_FOR_ATTACHMENT",
  NO_NEW_EMAIL_REQUESTED: "NO_NEW_EMAIL_REQUESTED",
  NO_ORIGINAL_EMAIL_ON_RECORD: "NO_ORIGINAL_EMAIL_ON_RECORD",
  NO_UPLOADED_PARTS_TO_FINALIZE: "NO_UPLOADED_PARTS_TO_FINALIZE",
  NO_VALID_MEDIA_IN_MESSAGE: "NO_VALID_MEDIA_IN_MESSAGE",
  NOT_A_VALID_UNICODE_EMOJI: "NOT_A_VALID_UNICODE_EMOJI",
  ORIGINAL_EMAIL_ALREADY_VERIFIED: "ORIGINAL_EMAIL_ALREADY_VERIFIED",
  ORIGINAL_EMAIL_MUST_BE_VERIFIED_FIRST: "ORIGINAL_EMAIL_MUST_BE_VERIFIED_FIRST",
  ORIGINAL_VERIFICATION_NOT_REQUIRED: "ORIGINAL_VERIFICATION_NOT_REQUIRED",
  PARENT_CHANNEL_NOT_IN_GUILD: "PARENT_CHANNEL_NOT_IN_GUILD",
  PARENT_MUST_BE_CATEGORY: "PARENT_MUST_BE_CATEGORY",
  PARSE_AND_USERS_OR_ROLES_CANNOT_BE_USED_TOGETHER: "PARSE_AND_USERS_OR_ROLES_CANNOT_BE_USED_TOGETHER",
  PASSWORD_IS_TOO_COMMON: "PASSWORD_IS_TOO_COMMON",
  PASSWORD_LENGTH_INVALID: "PASSWORD_LENGTH_INVALID",
  PASSWORD_NOT_SET: "PASSWORD_NOT_SET",
  PRECEDING_CHANNEL_MUST_SHARE_PARENT: "PRECEDING_CHANNEL_MUST_SHARE_PARENT",
  PRECEDING_CHANNEL_NOT_IN_GUILD: "PRECEDING_CHANNEL_NOT_IN_GUILD",
  PRONOUNS_CHANGED_TOO_MANY_TIMES: "PRONOUNS_CHANGED_TOO_MANY_TIMES",
  RECIPIENT_IDS_CANNOT_BE_EMPTY: "RECIPIENT_IDS_CANNOT_BE_EMPTY",
  REFERENCED_ATTACHMENT_NOT_FOUND: "REFERENCED_ATTACHMENT_NOT_FOUND",
  REPORT_OUTCOME_INVALID: "REPORT_OUTCOME_INVALID",
  ROLE_ICON_AND_EMOJI_EXCLUSIVE: "ROLE_ICON_AND_EMOJI_EXCLUSIVE",
  ROLE_ICON_SOURCE_AND_ICON_EXCLUSIVE: "ROLE_ICON_SOURCE_AND_ICON_EXCLUSIVE",
  SESSION_TIMEOUT: "SESSION_TIMEOUT",
  SETUP_TOKEN_INVALID: "SETUP_TOKEN_INVALID",
  SETUP_TOKEN_REQUIRED: "SETUP_TOKEN_REQUIRED",
  SMTP_HOST_REQUIRED: "SMTP_HOST_REQUIRED",
  SSO_ACCOUNT_LINKED_TO_ANOTHER_IDENTITY: "SSO_ACCOUNT_LINKED_TO_ANOTHER_IDENTITY",
  SSO_ACCOUNT_LINK_REQUIRES_SIGN_IN: "SSO_ACCOUNT_LINK_REQUIRES_SIGN_IN",
  SSO_DISCOVERY_FAILED: "SSO_DISCOVERY_FAILED",
  SSO_EMAIL_NOT_VERIFIED: "SSO_EMAIL_NOT_VERIFIED",
  SSO_IDENTITY_LINKED_TO_ANOTHER_ACCOUNT: "SSO_IDENTITY_LINKED_TO_ANOTHER_ACCOUNT",
  SSO_IDENTITY_MISMATCH: "SSO_IDENTITY_MISMATCH",
  SSO_ISSUER_CHANGE_HAS_IDENTITIES: "SSO_ISSUER_CHANGE_HAS_IDENTITIES",
  SSO_ISSUER_REQUIRED: "SSO_ISSUER_REQUIRED",
  SSO_MISCONFIGURED: "SSO_MISCONFIGURED",
  SSO_PROVIDER_DID_NOT_RETURN_EMAIL: "SSO_PROVIDER_DID_NOT_RETURN_EMAIL",
  SSO_TEST_CODE_MISSING_EMAIL: "SSO_TEST_CODE_MISSING_EMAIL",
  SSO_UNABLE_TO_ALLOCATE_DISCRIMINATOR: "SSO_UNABLE_TO_ALLOCATE_DISCRIMINATOR",
  SSO_USER_INFO_SIGNED_RESPONSE_UNSUPPORTED: "SSO_USER_INFO_SIGNED_RESPONSE_UNSUPPORTED",
  STRING_LENGTH_EXACT: "STRING_LENGTH_EXACT",
  STRING_LENGTH_INVALID: "STRING_LENGTH_INVALID",
  SYSTEM_CHANNEL_MUST_BE_IN_GUILD: "SYSTEM_CHANNEL_MUST_BE_IN_GUILD",
  SYSTEM_CHANNEL_MUST_BE_TEXT: "SYSTEM_CHANNEL_MUST_BE_TEXT",
  TAG_ALREADY_TAKEN: "TAG_ALREADY_TAKEN",
  THIS_VANITY_URL_IS_ALREADY_TAKEN: "THIS_VANITY_URL_IS_ALREADY_TAKEN",
  TICKET_ALREADY_COMPLETED: "TICKET_ALREADY_COMPLETED",
  TIMEOUT_CANNOT_EXCEED_365_DAYS: "TIMEOUT_CANNOT_EXCEED_365_DAYS",
  TOTP_NOT_ENABLED: "TOTP_NOT_ENABLED",
  TOO_LARGE: "TOO_LARGE",
  TOO_MANY_EMBEDS: "TOO_MANY_EMBEDS",
  POLL_ANSWERS_REQUIRED: "POLL_ANSWERS_REQUIRED",
  DUPLICATE_POLL_ANSWER_IDS_NOT_ALLOWED: "DUPLICATE_POLL_ANSWER_IDS_NOT_ALLOWED",
  TOO_MANY_POLL_ANSWERS: "TOO_MANY_POLL_ANSWERS",
  POLL_DURATION_OUT_OF_RANGE: "POLL_DURATION_OUT_OF_RANGE",
  POLL_LAYOUT_TYPE_INVALID: "POLL_LAYOUT_TYPE_INVALID",
  POLL_QUESTION_TOO_LONG: "POLL_QUESTION_TOO_LONG",
  POLL_ANSWER_TOO_LONG: "POLL_ANSWER_TOO_LONG",
  TOO_MANY_FILES: "TOO_MANY_FILES",
  TOO_MANY_USERS_WITH_THIS_USERNAME: "TOO_MANY_USERS_WITH_THIS_USERNAME",
  TOO_MANY_USERS_WITH_USERNAME_TRY_DIFFERENT: "TOO_MANY_USERS_WITH_USERNAME_TRY_DIFFERENT",
  UNCLAIMED_ACCOUNTS_CAN_ONLY_SET_EMAIL_VIA_TOKEN: "UNCLAIMED_ACCOUNTS_CAN_ONLY_SET_EMAIL_VIA_TOKEN",
  UNRESOLVED_ATTACHMENT_URL: "UNRESOLVED_ATTACHMENT_URL",
  UPLOADED_ATTACHMENT_NOT_FOUND: "UPLOADED_ATTACHMENT_NOT_FOUND",
  UPLOADED_PARTS_MISSING: "UPLOADED_PARTS_MISSING",
  URL_HOSTNAME_NOT_RESOLVABLE: "URL_HOSTNAME_NOT_RESOLVABLE",
  URL_LENGTH_INVALID: "URL_LENGTH_INVALID",
  URL_MUST_USE_HTTPS: "URL_MUST_USE_HTTPS",
  URL_NOT_PUBLICLY_ROUTABLE: "URL_NOT_PUBLICLY_ROUTABLE",
  USER_DOES_NOT_HAVE_AN_EMAIL_ADDRESS: "USER_DOES_NOT_HAVE_AN_EMAIL_ADDRESS",
  USER_IS_NOT_BANNED: "USER_IS_NOT_BANNED",
  USER_MUST_BE_A_BOT_TO_BE_MARKED_AS_A_SYSTEM_USER: "USER_MUST_BE_A_BOT_TO_BE_MARKED_AS_A_SYSTEM_USER",
  USER_NOT_IN_CHANNEL: "USER_NOT_IN_CHANNEL",
  USERNAME_ALREADY_TAKEN: "USERNAME_ALREADY_TAKEN",
  USERNAME_CANNOT_CONTAIN_RESERVED_TERMS: "USERNAME_CANNOT_CONTAIN_RESERVED_TERMS",
  USERNAME_CHANGED_TOO_MANY_TIMES: "USERNAME_CHANGED_TOO_MANY_TIMES",
  USERNAME_INVALID_CHARACTERS: "USERNAME_INVALID_CHARACTERS",
  USERNAME_LENGTH_INVALID: "USERNAME_LENGTH_INVALID",
  USERNAME_RESERVED_VALUE: "USERNAME_RESERVED_VALUE",
  VALUE_MUST_BE_INTEGER_IN_RANGE: "VALUE_MUST_BE_INTEGER_IN_RANGE",
  VOICE_ACTIVITY_SHARING_ON_COOLDOWN: "VOICE_ACTIVITY_SHARING_ON_COOLDOWN",
  VANITY_URL_CODE_ALREADY_TAKEN: "VANITY_URL_CODE_ALREADY_TAKEN",
  VANITY_URL_CODE_CANNOT_CONTAIN_FLUXER: "VANITY_URL_CODE_CANNOT_CONTAIN_FLUXER",
  VANITY_URL_CODE_LENGTH_INVALID: "VANITY_URL_CODE_LENGTH_INVALID",
  VANITY_URL_INVALID_CHARACTERS: "VANITY_URL_INVALID_CHARACTERS",
  VANITY_URL_REQUIRES_FEATURE: "VANITY_URL_REQUIRES_FEATURE",
  VERIFICATION_CODE_EXPIRED: "VERIFICATION_CODE_EXPIRED",
  VERIFICATION_CODE_NOT_ISSUED: "VERIFICATION_CODE_NOT_ISSUED",
  VISIONARY_REQUIRED_FOR_DISCRIMINATOR: "VISIONARY_REQUIRED_FOR_DISCRIMINATOR",
  BOT_DISCRIMINATOR_CANNOT_BE_CHANGED: "BOT_DISCRIMINATOR_CANNOT_BE_CHANGED",
  BOT_SEARCH_SCOPE_UNAVAILABLE: "BOT_SEARCH_SCOPE_UNAVAILABLE",
  VOICE_CHANNELS_CANNOT_BE_ABOVE_TEXT_CHANNELS: "VOICE_CHANNELS_CANNOT_BE_ABOVE_TEXT_CHANNELS",
  WEBHOOK_NAME_LENGTH_INVALID: "WEBHOOK_NAME_LENGTH_INVALID",
  ENTRANCE_SOUND_INVALID_FORMAT: "ENTRANCE_SOUND_INVALID_FORMAT",
  ENTRANCE_SOUND_DURATION_EXCEEDS_LIMIT: "ENTRANCE_SOUND_DURATION_EXCEEDS_LIMIT",
  ENTRANCE_SOUND_SIZE_EXCEEDS_LIMIT: "ENTRANCE_SOUND_SIZE_EXCEEDS_LIMIT",
  ENTRANCE_SOUND_QUOTA_REACHED: "ENTRANCE_SOUND_QUOTA_REACHED",
  ENTRANCE_SOUND_NAME_LENGTH_INVALID: "ENTRANCE_SOUND_NAME_LENGTH_INVALID",
  ENTRANCE_SOUND_NOT_FOUND: "ENTRANCE_SOUND_NOT_FOUND",
  ENTRANCE_SOUND_INVALID_SCOPE: "ENTRANCE_SOUND_INVALID_SCOPE"
};
var validationErrorCodeSet = new Set(Object.values(ValidationErrorCodes));
function isValidationErrorCode(value) {
  return validationErrorCodeSet.has(value);
}

// ../packages/constants/src/AccountTierConstants.ts
var AccountTiers = {
  UNCLAIMED: "unclaimed",
  UNVERIFIED: "unverified",
  VERIFIED: "verified"
};
var AccountVerificationNeeds = {
  ADD_EMAIL: "add_email",
  CONFIRM_EMAIL: "confirm_email",
  SET_PASSWORD: "password"
};
var TierGatedActions = {
  MESSAGE: "message",
  TYPING: "typing",
  REACTION: "reaction",
  POLL_VOTE: "poll_vote",
  DIRECT_MESSAGE: "direct_message",
  DIRECT_MESSAGE_OPEN: "direct_message_open",
  GROUP_DM: "group_dm",
  FRIEND_REQUEST: "friend_request",
  FRIEND_ACCEPT: "friend_accept",
  INVITE_CREATE: "invite_create",
  GUILD_JOIN: "guild_join",
  GUILD_CREATE: "guild_create",
  VOICE: "voice",
  CALL: "call",
  GROUP_CALL: "group_call",
  THREAD_JOIN: "thread_join",
  CHANNEL_FOLLOW: "channel_follow",
  OWNERSHIP_TRANSFER: "ownership_transfer",
  APPLICATION_CREATE: "application_create",
  GIFT_REDEEM: "gift_redeem",
  PROFILE_CUSTOMIZE: "profile_customize",
  REPORT: "report",
  MFA: "mfa",
  GUILD_VERIFICATION: "guild_verification"
};
var TierExemptions = {
  GUILD_OWNER: "guild_owner"
};
var LocalCredentialKinds = {
  NONE: "none",
  PASSWORD: "password",
  PASSKEY: "passkey",
  PASSWORD_AND_PASSKEY: "password_and_passkey"
};
function localCredentialKindOf(params) {
  if (params.hasPassword && params.hasPasskey) return LocalCredentialKinds.PASSWORD_AND_PASSKEY;
  if (params.hasPassword) return LocalCredentialKinds.PASSWORD;
  if (params.hasPasskey) return LocalCredentialKinds.PASSKEY;
  return LocalCredentialKinds.NONE;
}
var TierDenialErrors = {
  ACCOUNT_VERIFICATION_REQUIRED: APIErrorCodes.ACCOUNT_VERIFICATION_REQUIRED,
  EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.EMAIL_VERIFICATION_REQUIRED,
  DIRECT_MESSAGE_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.DIRECT_MESSAGE_EMAIL_VERIFICATION_REQUIRED,
  FRIEND_REQUEST_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.FRIEND_REQUEST_EMAIL_VERIFICATION_REQUIRED,
  GUILD_CREATION_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.GUILD_CREATION_EMAIL_VERIFICATION_REQUIRED,
  GUILD_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.GUILD_EMAIL_VERIFICATION_REQUIRED,
  GUILD_VERIFICATION_REQUIRED: APIErrorCodes.GUILD_VERIFICATION_REQUIRED,
  MFA_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.MFA_EMAIL_VERIFICATION_REQUIRED,
  POLL_VOTE_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.POLL_VOTE_EMAIL_VERIFICATION_REQUIRED,
  PROFILE_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.PROFILE_EMAIL_VERIFICATION_REQUIRED,
  REACTION_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.REACTION_EMAIL_VERIFICATION_REQUIRED,
  REPORT_EMAIL_VERIFICATION_REQUIRED: APIErrorCodes.REPORT_EMAIL_VERIFICATION_REQUIRED,
  UNCLAIMED_ACCOUNT_CANNOT_ACCEPT_FRIEND_REQUESTS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_ACCEPT_FRIEND_REQUESTS,
  UNCLAIMED_ACCOUNT_CANNOT_ADD_REACTIONS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_ADD_REACTIONS,
  UNCLAIMED_ACCOUNT_CANNOT_CREATE_APPLICATIONS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_CREATE_APPLICATIONS,
  UNCLAIMED_ACCOUNT_CANNOT_CREATE_GUILDS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_CREATE_GUILDS,
  UNCLAIMED_ACCOUNT_CANNOT_JOIN_GROUP_DMS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_JOIN_GROUP_DMS,
  UNCLAIMED_ACCOUNT_CANNOT_JOIN_ONE_ON_ONE_VOICE_CALLS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_JOIN_ONE_ON_ONE_VOICE_CALLS,
  UNCLAIMED_ACCOUNT_CANNOT_JOIN_VOICE_CHANNELS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_JOIN_VOICE_CHANNELS,
  UNCLAIMED_ACCOUNT_CANNOT_SEND_DIRECT_MESSAGES: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_SEND_DIRECT_MESSAGES,
  UNCLAIMED_ACCOUNT_CANNOT_SEND_FRIEND_REQUESTS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_SEND_FRIEND_REQUESTS,
  UNCLAIMED_ACCOUNT_CANNOT_SEND_MESSAGES: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_SEND_MESSAGES,
  UNCLAIMED_ACCOUNT_CANNOT_SUBMIT_REPORTS: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_SUBMIT_REPORTS,
  UNCLAIMED_ACCOUNT_CANNOT_VOTE: APIErrorCodes.UNCLAIMED_ACCOUNT_CANNOT_VOTE,
  UNCLAIMED_ACCOUNTS_CAN_ONLY_SET_EMAIL_VIA_TOKEN: ValidationErrorCodes.UNCLAIMED_ACCOUNTS_CAN_ONLY_SET_EMAIL_VIA_TOKEN
};
var PurchaseBlockedReasons = {
  UNCLAIMED: "unclaimed",
  EMAIL_UNVERIFIED: "email_unverified"
};

// ../packages/constants/src/CaptchaConstants.ts
var CaptchaProviders = {
  NONE: "none",
  ALTCHA: "altcha"
};

// ../packages/schema/src/SchemaMetadata.ts
import { z } from "zod";
var schemaMetadata = z.registry();
function withSchemaMetadata(schema, metadata) {
  const registeredSchema = schema;
  schemaMetadata.add(registeredSchema, metadata);
  return schema;
}

// ../packages/schema/src/primitives/SchemaPrimitives.ts
import { z as z2 } from "zod";
function withOpenApiType(schema, typeName) {
  return withSchemaMetadata(schema, { ...schemaMetadata.get(schema), name: typeName });
}
function withFieldDescription(schema, fieldDescription) {
  return withSchemaMetadata(schema.describe(fieldDescription), schemaMetadata.get(schema) ?? {});
}
var MESSAGE_REMOVED_FORMAT_REGEX = /\u202E/g;
var MESSAGE_REMOVED_CONTROL_REGEX = new RegExp("\\u000C", "g");
var MAX_STRING_PROCESSING_LENGTH = 1e4;
function normalizeString(value) {
  return value.replace(MESSAGE_REMOVED_CONTROL_REGEX, "").replace(MESSAGE_REMOVED_FORMAT_REGEX, "").trim();
}
var MIN_INT64_VALUE = -9223372036854775808n;
var MAX_INT64_VALUE = 9223372036854775807n;
var INTEGER_STRING_REGEX = /^[+-]?\d+$/;
var SNOWFLAKE_REGEX = /^(0|[1-9][0-9]*)$/;
var UNSIGNED_INT64_STRING_REGEX = /^\d+$/;
var MAX_UINT64_VALUE = 18446744073709551615n;
function createBigIntType({ minimum, maximum, pattern, invalidFormatCode, outOfRangeCode }) {
  return z2.union([z2.string(), z2.number().int()]).transform((value, ctx) => {
    const normalized = String(value).trim();
    if (!pattern.test(normalized)) {
      ctx.addIssue({ code: "custom", message: invalidFormatCode });
      return z2.NEVER;
    }
    const parsed = BigInt(normalized);
    if (parsed < minimum || parsed > maximum) {
      ctx.addIssue({ code: "custom", message: outOfRangeCode });
      return z2.NEVER;
    }
    return parsed;
  });
}
var Int64Type = createBigIntType({
  minimum: MIN_INT64_VALUE,
  maximum: MAX_INT64_VALUE,
  pattern: INTEGER_STRING_REGEX,
  invalidFormatCode: ValidationErrorCodes.INVALID_INTEGER_FORMAT,
  outOfRangeCode: ValidationErrorCodes.INTEGER_OUT_OF_INT64_RANGE
}).register(schemaMetadata, { name: "Int64Type", format: "int64" });
var UnsignedInt64Type = createBigIntType({
  minimum: 0n,
  maximum: MAX_INT64_VALUE,
  pattern: UNSIGNED_INT64_STRING_REGEX,
  invalidFormatCode: ValidationErrorCodes.INVALID_INTEGER_FORMAT,
  outOfRangeCode: ValidationErrorCodes.INTEGER_OUT_OF_INT64_RANGE
}).register(schemaMetadata, { name: "UnsignedInt64Type", format: "int64" });
var Int64StringType = z2.string().regex(/^-?\d+$/).register(schemaMetadata, { name: "Int64StringType", format: "int64" });
var UnsignedInt64StringType = z2.string().regex(UNSIGNED_INT64_STRING_REGEX).superRefine((value, ctx) => {
  try {
    if (BigInt(value) > MAX_UINT64_VALUE) {
      ctx.addIssue({
        code: "custom",
        message: ValidationErrorCodes.INTEGER_OUT_OF_INT64_RANGE
      });
    }
  } catch {
    ctx.addIssue({
      code: "custom",
      message: ValidationErrorCodes.INVALID_INTEGER_FORMAT
    });
  }
}).register(schemaMetadata, { name: "UnsignedInt64StringType", format: "int64" });
var SnowflakeStringType = z2.string().regex(SNOWFLAKE_REGEX).refine((value) => !SNOWFLAKE_REGEX.test(value) || BigInt(value) <= MAX_INT64_VALUE, {
  message: ValidationErrorCodes.SNOWFLAKE_OUT_OF_RANGE
}).register(schemaMetadata, { name: "SnowflakeStringType", format: "snowflake" });
var BitflagStringType = z2.string().regex(UNSIGNED_INT64_STRING_REGEX).register(schemaMetadata, { name: "BitflagStringType" });
var HEX_STRING_16_REGEX = /^[a-f0-9]{16}$/;
var HexString16Type = z2.string().regex(HEX_STRING_16_REGEX).register(schemaMetadata, { name: "HexString16Type" });
var HEX_STRING_32_REGEX = /^[a-f0-9]{32}$/;
var HexString32Type = z2.string().regex(HEX_STRING_32_REGEX).register(schemaMetadata, { name: "HexString32Type" });
var SnowflakeType = createBigIntType({
  minimum: 0n,
  maximum: MAX_INT64_VALUE,
  pattern: SNOWFLAKE_REGEX,
  invalidFormatCode: ValidationErrorCodes.INVALID_SNOWFLAKE_FORMAT,
  outOfRangeCode: ValidationErrorCodes.SNOWFLAKE_OUT_OF_RANGE
}).register(schemaMetadata, { name: "SnowflakeType", format: "snowflake" });
var ColorType = z2.number().int().min(0, ValidationErrorCodes.COLOR_VALUE_TOO_LOW).max(16777215, ValidationErrorCodes.COLOR_VALUE_TOO_HIGH).register(schemaMetadata, { name: "ColorType" });
var Int32Type = z2.number().int().min(0).max(2147483647).register(schemaMetadata, { name: "Int32Type", format: "int32" });
var SignedInt32Type = z2.number().int().min(-2147483648).max(2147483647).register(schemaMetadata, { name: "SignedInt32Type", format: "int32" });
var NonNegativeSafeIntegerType = z2.number().int().min(0).max(Number.MAX_SAFE_INTEGER).register(schemaMetadata, { name: "NonNegativeSafeIntegerType" });
function coerceNumericStringToNumber(value) {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || !INTEGER_STRING_REGEX.test(trimmed)) {
    return value;
  }
  return Number(trimmed);
}
function coerceNumberFromString(schema) {
  return z2.preprocess(coerceNumericStringToNumber, schema);
}
function withStringLengthRangeValidation(schema, minLength, maxLength, errorCode) {
  return schema.superRefine((value, ctx) => {
    if (value.length < minLength || value.length > maxLength) {
      const params = { min: minLength, max: maxLength };
      if (minLength === maxLength) {
        params.length = minLength;
      }
      ctx.addIssue({ code: "custom", message: errorCode, params });
    }
  }).meta({ ...minLength > 0 ? { minLength } : {}, maxLength });
}
function createStringType(minLength = 1, maxLength = 256) {
  const errorMessage = minLength === maxLength ? ValidationErrorCodes.STRING_LENGTH_EXACT : ValidationErrorCodes.STRING_LENGTH_INVALID;
  return z2.string().overwrite(normalizeString).pipe(withStringLengthRangeValidation(z2.string(), minLength, maxLength, errorMessage));
}
function createUnboundedStringType() {
  return z2.string().overwrite(normalizeString);
}
var C0_C1_CTRL_REGEX = new RegExp("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F\\u0080-\\u009F]", "g");
var JOIN_CONTROLS_REGEX = /(?:\u200C|\u200D)/g;
var STRAY_JOIN_CONTROLS_REGEX = /(?<![^\s\u200C\u200D])[\u200C\u200D]|[\u200C\u200D](?![^\s\u200C\u200D])/gu;
var WJ_BOM_REGEX = /(?:\u2060|\uFEFF)/g;
var BIDI_CTRL_REGEX = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
var MISC_INVISIBLES_REGEX = /[\u00AD\u180E\uFFFE\uFFFF]/g;
var TAG_CHARS_REGEX = /[\u{E0000}-\u{E007F}]/gu;
var VARIATION_SELECTORS_BASIC = /[\uFE00-\uFE0F]/g;
var VARIATION_SELECTORS_IDEOGRAPHIC = /[\u{E0100}-\u{E01EF}]/gu;
var UNICODE_SPACES_REGEX = /[\s\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g;
function removeStandaloneSurrogates(value) {
  return Array.from(value).filter((char) => {
    if (char.length > 1) {
      return true;
    }
    const codePoint = char.codePointAt(0);
    if (codePoint === void 0) {
      return false;
    }
    return codePoint < 55296 || codePoint > 57343;
  }).join("");
}
function normalizeWhitespace(s) {
  if (s.length > MAX_STRING_PROCESSING_LENGTH) {
    throw new Error(ValidationErrorCodes.STRING_LENGTH_INVALID);
  }
  return s.replace(UNICODE_SPACES_REGEX, " ").replace(/\s+/g, " ").trim();
}
function stripInvisibles(s, { keepInnerJoinControls = false } = {}) {
  if (s.length > MAX_STRING_PROCESSING_LENGTH) {
    throw new Error(ValidationErrorCodes.STRING_LENGTH_INVALID);
  }
  return s.replace(C0_C1_CTRL_REGEX, "").replace(WJ_BOM_REGEX, "").replace(BIDI_CTRL_REGEX, "").replace(MISC_INVISIBLES_REGEX, "").replace(TAG_CHARS_REGEX, "").replace(keepInnerJoinControls ? STRAY_JOIN_CONTROLS_REGEX : JOIN_CONTROLS_REGEX, "");
}
function stripVariationSelectors(s) {
  if (s.length > MAX_STRING_PROCESSING_LENGTH) {
    throw new Error(ValidationErrorCodes.STRING_LENGTH_INVALID);
  }
  return s.replace(VARIATION_SELECTORS_BASIC, "").replace(VARIATION_SELECTORS_IDEOGRAPHIC, "");
}
function getEnumEntries(pairs) {
  return pairs.map(([value, name, description]) => ({ name, value, ...description ? { description } : {} }));
}
function createNamedLiteral(value, name, description) {
  return withSchemaMetadata(z2.literal(value), { enumEntries: [{ name, value, ...description ? { description } : {} }] });
}
function createNamedUnion(pairs, description) {
  if (pairs.length < 2) {
    throw new Error("Named literal unions require at least two values");
  }
  const union = z2.union(pairs.map(([value]) => z2.literal(value)));
  return withSchemaMetadata(description ? union.describe(description) : union, {
    enumEntries: getEnumEntries(pairs)
  });
}
function createNamedLiteralUnion(pairs, description) {
  return createNamedUnion(pairs, description);
}
function createNamedStringLiteralUnion(pairs, description) {
  return createNamedUnion(pairs, description);
}
function createNamedObject(typeName, shape, description) {
  return z2.object(shape).describe(description ?? "").register(schemaMetadata, { name: typeName });
}
function createFlexibleStringLiteralUnion(pairs, description) {
  if (pairs.length < 2) {
    throw new Error("Flexible string literal unions require at least two values");
  }
  return withSchemaMetadata(
    z2.union([...pairs.map(([value]) => z2.literal(value)), z2.string()]).describe(description ?? ""),
    {
      enumEntries: getEnumEntries(pairs),
      openEnum: true
    }
  );
}
function createInt32EnumType(pairs, description, typeName) {
  const values = pairs.map(([value]) => value);
  const allowed = new Set(values);
  return Int32Type.refine((value) => allowed.has(value), {
    error: `Expected one of [${[...allowed].join(", ")}]`
  }).pipe(z2.literal(values)).describe(description ?? "").register(schemaMetadata, {
    name: typeName,
    enumEntries: getEnumEntries(pairs),
    format: "int32"
  });
}
function createBitflagType(schema, constants, descriptionOrDescriptions, description, typeName) {
  const descriptions = typeof descriptionOrDescriptions === "object" ? descriptionOrDescriptions : void 0;
  const overallDescription = typeof descriptionOrDescriptions === "string" ? descriptionOrDescriptions : description;
  const bitflagValues = Object.entries(constants).map(([name, value]) => ({
    name,
    value: value.toString(),
    ...descriptions?.[name] ? { description: descriptions[name] } : {}
  }));
  return withSchemaMetadata(schema.describe(overallDescription ?? ""), {
    name: typeName,
    bitflagValues,
    format: schema instanceof z2.ZodNumber ? "int32" : "int64"
  });
}
function createBitflagStringType(constants, descriptionOrDescriptions, description, typeName) {
  return createBitflagType(BitflagStringType, constants, descriptionOrDescriptions, description, typeName);
}
function createBitflagInt32Type(constants, descriptionOrDescriptions, description, typeName) {
  return createBitflagType(Int32Type, constants, descriptionOrDescriptions, description, typeName);
}
function createPermissionStringType(constants, descriptionOrDescriptions, description, typeName) {
  return createBitflagType(BitflagStringType, constants, descriptionOrDescriptions, description, typeName);
}

// ../packages/schema/src/domains/account/AccountTierSchemas.ts
var AccountTierSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [AccountTiers.UNCLAIMED, "UNCLAIMED", "The account has no way to sign in from another device yet"],
      [AccountTiers.UNVERIFIED, "UNVERIFIED", "The account has an email address that is not confirmed yet"],
      [AccountTiers.VERIFIED, "VERIFIED", "The account has finished setting up and can use everything"]
    ],
    "How far the account has got with setting up a way to sign in"
  ),
  "AccountTier"
);
var AccountVerificationNeedSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [AccountVerificationNeeds.ADD_EMAIL, "ADD_EMAIL", "Add an email address to the account"],
      [AccountVerificationNeeds.CONFIRM_EMAIL, "CONFIRM_EMAIL", "Confirm the email address on the account"],
      [AccountVerificationNeeds.SET_PASSWORD, "SET_PASSWORD", "Set a password, or add a passkey, on the account"]
    ],
    "What the account still has to do before it can use everything"
  ),
  "AccountVerificationNeed"
);
var CaptchaProviderSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [CaptchaProviders.NONE, "NONE", "No captcha is asked for"],
      [CaptchaProviders.ALTCHA, "ALTCHA", "An ALTCHA proof of work is asked for"]
    ],
    "Captcha the instance asks for"
  ),
  "CaptchaProvider"
);
var InstantAccountAvailabilitySchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [InstantAccountAvailability.AVAILABLE, "AVAILABLE", "Accounts can be created from a display name"],
      [InstantAccountAvailability.DISABLED, "DISABLED", "Instant accounts are turned off"],
      [InstantAccountAvailability.CAPTCHA_OFF, "CAPTCHA_OFF", "Instant accounts need the captcha, which is off"],
      [InstantAccountAvailability.REGISTRATION_CLOSED, "REGISTRATION_CLOSED", "Public registration is closed"],
      [
        InstantAccountAvailability.APPROVAL_REQUIRED,
        "APPROVAL_REQUIRED",
        "New accounts need approval, so they need credentials to sign in once approved"
      ],
      [
        InstantAccountAvailability.EMAIL_DOMAINS_RESTRICTED,
        "EMAIL_DOMAINS_RESTRICTED",
        "Public sign-ups must use an email address on an allowed domain"
      ]
    ],
    "Whether accounts can be created from just a display name, and why not"
  ),
  "InstantAccountAvailability"
);
var EmailDeliveryStateSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [EmailDeliveryStates.ON, "ON", "The instance sends email"],
      [
        EmailDeliveryStates.OFF_USERNAME_MODE,
        "OFF_USERNAME_MODE",
        "People sign in with a username, so no email is sent"
      ],
      [EmailDeliveryStates.OFF_DISABLED, "OFF_DISABLED", "Email delivery is turned off"],
      [EmailDeliveryStates.OFF_INCOMPLETE, "OFF_INCOMPLETE", "Email delivery is on but its settings are incomplete"]
    ],
    "Whether the instance sends email, and why not"
  ),
  "EmailDeliveryState"
);
var InteractionTierModeSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [InteractionTierModes.LEGACY, "LEGACY", "Accounts that have not finished setting up keep the older limits"],
      [
        InteractionTierModes.ENFORCED,
        "ENFORCED",
        "Accounts that have not finished setting up may only do things that do not reach other people"
      ]
    ],
    "Which limits apply to accounts that have not finished setting up"
  ),
  "InteractionTierMode"
);
var GuildJoinGateSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [GuildJoinGates.OFF, "OFF", "Joining a community never needs a finished account"],
      [
        GuildJoinGates.VISITS_CAPABLE,
        "VISITS_CAPABLE",
        "Joining needs a finished account only in clients that can preview communities"
      ],
      [GuildJoinGates.ALWAYS, "ALWAYS", "Joining needs a finished account in every client"]
    ],
    "When joining a community needs a finished account, which only applies while the interaction tier is enforced and the person can preview communities"
  ),
  "GuildJoinGate"
);
var DateOfBirthPolicySchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [DateOfBirthPolicies.OFF, "OFF", "The date of birth is never asked for"],
      [DateOfBirthPolicies.ASK, "ASK", "The date of birth is asked for, but nothing waits on it"],
      [
        DateOfBirthPolicies.REQUIRE_NEW_ACCOUNTS,
        "REQUIRE_NEW_ACCOUNTS",
        "Accounts created without a date of birth must enter one before using the app"
      ],
      [DateOfBirthPolicies.REQUIRE_ALL, "REQUIRE_ALL", "Every account without a date of birth must enter one"]
    ],
    "Whether the instance asks for a date of birth, and who must enter one"
  ),
  "DateOfBirthPolicy"
);
var IdentifierFirstModeSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [IdentifierFirstModes.AUTO, "AUTO", "On while people sign in with an email and the instance sends email"],
      [IdentifierFirstModes.ON, "ON", "On while people sign in with an email"],
      [IdentifierFirstModes.OFF, "OFF", "Off"]
    ],
    "Whether clients show the single sign-in entry that starts with an email"
  ),
  "IdentifierFirstMode"
);
var VerificationBasisSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [
        VerificationBases.AUTO,
        "AUTO",
        "A confirmed email while the instance sends email, otherwise a password or passkey"
      ],
      [VerificationBases.CONFIRMED_EMAIL, "CONFIRMED_EMAIL", "Accounts finish setting up by confirming an email"],
      [
        VerificationBases.LOCAL_CREDENTIAL,
        "LOCAL_CREDENTIAL",
        "Accounts finish setting up by adding a password or passkey"
      ]
    ],
    "What an account needs to finish setting up"
  ),
  "VerificationBasis"
);
var EffectiveVerificationBasisSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [VerificationBases.CONFIRMED_EMAIL, "CONFIRMED_EMAIL", "Accounts finish setting up by confirming an email"],
      [
        VerificationBases.LOCAL_CREDENTIAL,
        "LOCAL_CREDENTIAL",
        "Accounts finish setting up by adding a password or passkey"
      ]
    ],
    "What an account needs to finish setting up on this instance right now"
  ),
  "EffectiveVerificationBasis"
);
var EmailDeliveryModeSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [EmailDeliveryModes.OFF, "OFF", "The instance does not send email"],
      [EmailDeliveryModes.SMTP, "SMTP", "The instance sends email through SMTP"]
    ],
    "How the instance sends email"
  ),
  "EmailDeliveryMode"
);
var CleanupModeSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [CleanupModes.OFF, "OFF", "Accounts are never deleted by this policy"],
      [
        CleanupModes.AFTER_INACTIVITY,
        "AFTER_INACTIVITY",
        "Accounts are deleted after the set number of days without use"
      ]
    ],
    "Whether a cleanup policy deletes accounts"
  ),
  "CleanupMode"
);
var LastSessionCleanupModeSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [LastSessionCleanupModes.OFF, "OFF", "Signing out of the last session deletes nothing"],
      [
        LastSessionCleanupModes.AFTER_GRACE,
        "AFTER_GRACE",
        "Signing out of the last session schedules the account for deletion after a grace period"
      ]
    ],
    "What happens when an account with no way back in signs out of its last session"
  ),
  "LastSessionCleanupMode"
);

// ../packages/schema/src/primitives/Base64BinaryFields.ts
function withBase64Binary(schema) {
  return withSchemaMetadata(schema, { ...schemaMetadata.get(schema), base64Binary: true });
}
function childBodyFieldPath(parent, key) {
  return parent === "" ? key : `${parent}.${key}`;
}
function arrayItemBodyFieldPath(parent) {
  return `${parent}[]`;
}
function collectBodyFieldPaths(schema) {
  const paths = { binary: /* @__PURE__ */ new Set(), other: /* @__PURE__ */ new Set() };
  visitBodyField(schema, "", paths, /* @__PURE__ */ new Set());
  return paths;
}
function visitBodyField(schema, path3, paths, visiting) {
  if (schemaMetadata.get(schema)?.base64Binary) {
    paths.binary.add(path3);
    return;
  }
  if (visiting.has(schema)) return;
  visiting.add(schema);
  const def = schema._zod.def;
  switch (def.type) {
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "nonoptional":
    case "readonly":
    case "catch":
      visitBodyField(def.innerType, path3, paths, visiting);
      break;
    case "pipe":
      visitBodyField(def.in._zod.def.type === "transform" ? def.out : def.in, path3, paths, visiting);
      break;
    case "lazy":
      visitBodyField(def.getter(), path3, paths, visiting);
      break;
    case "union":
      for (const option of def.options) visitBodyField(option, path3, paths, visiting);
      break;
    case "intersection":
      visitBodyField(def.left, path3, paths, visiting);
      visitBodyField(def.right, path3, paths, visiting);
      break;
    case "object":
      if (path3 !== "") paths.other.add(path3);
      for (const [key, field] of Object.entries(def.shape)) {
        visitBodyField(field, childBodyFieldPath(path3, key), paths, visiting);
      }
      break;
    case "array":
      if (path3 !== "") paths.other.add(path3);
      visitBodyField(def.element, arrayItemBodyFieldPath(path3), paths, visiting);
      break;
    default:
      if (path3 !== "") paths.other.add(path3);
  }
  visiting.delete(schema);
}

// ../packages/schema/src/primitives/DateValidators.ts
import { z as z3 } from "zod";
var ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/;
var CalendarDateType = z3.iso.date();
var IsoTimestampStringType = z3.string().regex(ISO_TIMESTAMP_REGEX, ValidationErrorCodes.INVALID_ISO_TIMESTAMP).refine(
  (value) => CalendarDateType.safeParse(value.slice(0, 10)).success && !Number.isNaN(Date.parse(value)),
  ValidationErrorCodes.INVALID_ISO_TIMESTAMP
);

// ../packages/schema/src/primitives/QueryValidators.ts
import { z as z4 } from "zod";
var TRUE_VALUES = ["true", "True", "1"];
var INTEGER_STRING_REGEX2 = /^[+-]?\d+$/;
var QueryBooleanType = z4.string().trim().optional().default("false").transform((value) => TRUE_VALUES.includes(value));
function createQueryIntegerType({ defaultValue = 0, minValue = 0, maxValue = 2147483647 } = {}) {
  return z4.string().trim().optional().default(defaultValue.toString()).transform((value, ctx) => {
    const num = Number(value);
    if (!INTEGER_STRING_REGEX2.test(value) || !Number.isSafeInteger(num) || num < minValue || num > maxValue) {
      ctx.addIssue({
        code: "custom",
        message: ValidationErrorCodes.VALUE_MUST_BE_INTEGER_IN_RANGE,
        params: { minValue, maxValue }
      });
      return z4.NEVER;
    }
    return num;
  });
}
var DateTimeType = z4.union([
  IsoTimestampStringType.transform((value) => new Date(value)),
  z4.number().int().min(0).max(864e13).transform((value) => new Date(value))
]);

// ../packages/schema/src/primitives/UrlValidators.ts
import validator from "validator";
import { z as z5 } from "zod";
var PROTOCOLS = ["http", "https"];
var FILENAME_SAFE_REGEX = /^[\p{L}\p{N}\p{M}_.-]+$/u;
var HOSTNAME_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
var URL_VALIDATOR_OPTIONS = {
  require_protocol: true,
  require_host: true,
  disallow_auth: true,
  allow_trailing_dot: false,
  allow_protocol_relative_urls: false,
  allow_fragments: true,
  validate_length: true,
  protocols: PROTOCOLS
};
var isDevelopment = false;
function setIsDevelopment(value) {
  isDevelopment = value;
}
var UrlStringType = z5.string().overwrite(normalizeString).pipe(withStringLengthRangeValidation(z5.string(), 1, 2048, ValidationErrorCodes.URL_LENGTH_INVALID));
function isHttpUrl(value) {
  if (!value.startsWith("http://") && !value.startsWith("https://")) {
    return false;
  }
  try {
    const url = new URL(value);
    return PROTOCOLS.includes(url.protocol.slice(0, -1));
  } catch {
    return false;
  }
}
function isAllowedHttpUrl(value) {
  return validator.isURL(value, {
    ...URL_VALIDATOR_OPTIONS,
    require_tld: !isDevelopment
  });
}
function isFqdnHostname(hostname) {
  if (!hostname || hostname.length > 253 || !hostname.includes(".")) {
    return false;
  }
  const labels = hostname.split(".");
  for (const label of labels) {
    if (!label || label.length > 63 || !HOSTNAME_LABEL_REGEX.test(label)) {
      return false;
    }
  }
  return !/^\d+$/.test(labels[labels.length - 1]);
}
function isSingleLabelHostname(hostname) {
  return HOSTNAME_LABEL_REGEX.test(hostname) && !/^\d+$/.test(hostname);
}
var HostnameType = z5.string().overwrite((value) => {
  const trimmed = value.trim().toLowerCase();
  return trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
}).refine(isFqdnHostname, ValidationErrorCodes.INVALID_FORMAT);
var URLType = UrlStringType.refine(isHttpUrl, ValidationErrorCodes.INVALID_URL_FORMAT).refine(
  isAllowedHttpUrl,
  ValidationErrorCodes.INVALID_URL_FORMAT
);
var AttachmentURLType = UrlStringType.refine((value) => {
  if (value.startsWith("attachment://")) {
    const filename = value.slice(13);
    if (filename.length === 0) {
      return false;
    }
    return FILENAME_SAFE_REGEX.test(filename);
  }
  return isHttpUrl(value);
}, ValidationErrorCodes.INVALID_URL_OR_ATTACHMENT_FORMAT).refine((value) => {
  if (value.startsWith("attachment://")) {
    return true;
  }
  return isAllowedHttpUrl(value);
}, ValidationErrorCodes.INVALID_URL_FORMAT);

// ../packages/schema/src/domains/admin/AdminBadgeSchemas.ts
import { z as z6 } from "zod";
var CustomBadgeTypeSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [CustomBadgeTypes.USER, "User", "Shown on the profiles of the users it is assigned to"],
      [CustomBadgeTypes.GUILD, "Guild", "Shown next to the names of the communities it is assigned to"]
    ],
    "Where the badge is shown"
  ),
  "CustomBadgeType"
);
var CustomBadgeHrefType = URLType.refine(
  (value) => value.startsWith("https://"),
  ValidationErrorCodes.INVALID_URL_FORMAT
).describe("Absolute https URL opened when the badge is clicked");
var CustomBadgeImageType = withBase64Binary(z6.string().max(16e6)).describe(
  "The badge image as a base64 data URL. PNG, JPEG, GIF, WebP and SVG images are accepted"
);
var CustomBadgePositionType = z6.string().regex(/^-?[0-9]{1,19}$/).describe("Display position of the badge. Badges are shown in ascending order of this value");
var CustomBadgeCursorType = z6.string().regex(/^[gu]-?[0-9]{1,19}$/).describe("Opaque cursor from the next field of a previous page");
var AdminCustomBadgeResponse = z6.object({
  id: SnowflakeStringType.describe("The ID of the badge"),
  type: CustomBadgeTypeSchema,
  position: CustomBadgePositionType,
  name: z6.string().describe("The name of the badge"),
  description: z6.string().nullable().describe("Text shown under the name when hovering over the badge, or null"),
  asset_url: z6.string().describe("URL of the badge image, served as WebP by the media proxy"),
  href: z6.string().nullable().describe("URL opened when the badge is clicked, or null")
});
var BuiltInBadgeKindSchema = withOpenApiType(
  z6.enum(BUILT_IN_BADGE_KINDS).describe(
    "A built-in badge whose image can be replaced: the staff or premium profile badge, or a community badge starting with guild_"
  ),
  "BuiltInBadgeKind"
);
var HideableBuiltInBadgeKindSchema = withOpenApiType(
  z6.enum(HIDEABLE_BUILT_IN_BADGE_KINDS).describe(
    "A built-in community badge that this instance can stop showing: guild_verified, guild_partnered or guild_discoverable"
  ),
  "HideableBuiltInBadgeKind"
);
var AdminBuiltInBadgeImageResponse = z6.object({
  kind: BuiltInBadgeKindSchema,
  asset_url: z6.string().nullable().describe("URL of the image shown in place of the built-in artwork, or null when the built-in artwork is used"),
  built_in_asset: z6.string().nullable().describe(
    "Hash of the built-in artwork at {static_cdn}/badges/{hash}.webp, or null for a guild badge, which clients draw themselves"
  ),
  hidden: z6.boolean().describe(
    "True when clients do not show this badge. Only community badges can be hidden, so profile badges are always false"
  )
});
var AdminCustomBadgeSettingsResponse = z6.object({
  max_per_user: z6.number().int().min(1).max(CUSTOM_BADGES_PER_USER_CEILING).describe("Most custom badges one user can be given"),
  max_per_guild: z6.number().int().min(1).max(CUSTOM_BADGES_PER_GUILD_CEILING).describe("Most custom badges one community can be given")
});
var UpdateCustomBadgeSettingsRequest = AdminCustomBadgeSettingsResponse.partial();
var AdminCustomBadgeListQuery = z6.object({
  type: CustomBadgeTypeSchema.optional().describe(
    "Only list badges of this type. Without it the list holds every user badge, then every guild badge"
  ),
  query: createStringType(1, 64).optional().describe("Only list badges with this ID, or with this text anywhere in the name, ignoring case"),
  ids: z6.string().regex(new RegExp(`^[0-9]{1,20}(?:,[0-9]{1,20}){0,${CUSTOM_BADGE_LOOKUP_IDS_MAX - 1}}$`)).optional().describe(
    `Up to ${CUSTOM_BADGE_LOOKUP_IDS_MAX} badge IDs separated by commas. Only these badges are listed, and the page has no next. Cannot be sent with query or after`
  ),
  after: CustomBadgeCursorType.optional(),
  limit: createQueryIntegerType({
    defaultValue: CUSTOM_BADGE_PAGE_LIMIT_DEFAULT,
    minValue: 1,
    maxValue: CUSTOM_BADGE_PAGE_LIMIT_MAX
  }).describe(`Most badges to return, from 1 to ${CUSTOM_BADGE_PAGE_LIMIT_MAX}`)
});
var AdminCustomBadgeListResponse = z6.object({
  badges: z6.array(AdminCustomBadgeResponse).describe("One page of badges, in display order"),
  next: CustomBadgeCursorType.nullable().describe(
    "Pass this as after to get the next page, or null when there are no more badges to look at. A search page can hold fewer badges than the limit and still have a next page"
  ),
  version: z6.string().describe("Version of the badge catalog. It changes whenever a badge is created, edited, deleted or moved"),
  settings: AdminCustomBadgeSettingsResponse,
  built_in: z6.array(AdminBuiltInBadgeImageResponse).max(BUILT_IN_BADGE_KINDS.length).describe("Every built-in badge and the image this instance shows for it")
});
var CreateCustomBadgeRequest = z6.object({
  type: CustomBadgeTypeSchema,
  name: createStringType(1, CUSTOM_BADGE_NAME_MAX_LENGTH).describe("The name of the badge"),
  description: createStringType(1, CUSTOM_BADGE_DESCRIPTION_MAX_LENGTH).nullish().describe("Text shown when hovering over the badge"),
  href: CustomBadgeHrefType.nullish(),
  image: CustomBadgeImageType
});
var UpdateCustomBadgeRequest = z6.object({
  name: createStringType(1, CUSTOM_BADGE_NAME_MAX_LENGTH).describe("The name of the badge"),
  description: createStringType(1, CUSTOM_BADGE_DESCRIPTION_MAX_LENGTH).nullable().describe("Text shown under the name when hovering over the badge, or null"),
  href: CustomBadgeHrefType.nullable(),
  image: CustomBadgeImageType.optional().describe(
    "A new image as a base64 data URL. Leave it out to keep the current one"
  )
});
var CustomBadgeIdParam = z6.object({
  badge_id: SnowflakeType.describe("The ID of the badge")
});
var CustomBadgeIdsType = z6.array(SnowflakeType).max(CUSTOM_BADGES_PER_USER_CEILING).describe(
  "IDs of the badges to assign, replacing the current ones. The badge settings set how many a user or community can have"
);
var UpdateUserCustomBadgesRequest = z6.object({
  badge_ids: CustomBadgeIdsType
});
var ReorderCustomBadgesRequest = z6.object({
  badge_ids: z6.array(SnowflakeType).max(CUSTOM_BADGE_REORDER_IDS_MAX).describe(
    `IDs of every custom badge on this instance, user and guild, in the new display order. Instances with more than ${CUSTOM_BADGE_REORDER_IDS_MAX} badges move badges one at a time`
  )
});
var CustomBadgeMoveDirectionSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      ["up", "Up", "Swap places with the badge shown before it"],
      ["down", "Down", "Swap places with the badge shown after it"],
      ["first", "First", "Show it before every other badge of its type"],
      ["last", "Last", "Show it after every other badge of its type"]
    ],
    "Where to move the badge"
  ),
  "CustomBadgeMoveDirection"
);
var MoveCustomBadgeRequest = z6.object({
  badge_id: SnowflakeType.describe("The ID of the badge to move"),
  direction: CustomBadgeMoveDirectionSchema.optional(),
  after_id: SnowflakeType.nullable().optional().describe(
    "Show the badge right after this badge of the same type, or first when null. Send either this or direction"
  )
});
var CustomBadgeIdListResponse = z6.array(SnowflakeStringType).max(CUSTOM_BADGES_PER_USER_CEILING).describe("IDs of the custom badges assigned to it");
var BuiltInBadgeKindParam = z6.object({
  kind: BuiltInBadgeKindSchema
});
var ReplaceBuiltInBadgeImageRequest = z6.object({
  image: CustomBadgeImageType
});
var HideableBuiltInBadgeKindParam = z6.object({
  kind: HideableBuiltInBadgeKindSchema
});

// ../packages/schema/src/domains/experiment/ExperimentBucket.ts
import { z as z7 } from "zod";
var FNV_OFFSET_BASIS_32 = 2166136261;
var FNV_PRIME_32 = 16777619;
var EXPERIMENT_BUCKET_RESOLUTION = 1e4;
var EXPERIMENT_MAX_ROLLOUT_COUNTRY_CODES = 250;
var ExperimentRolloutCountryCodesSchema = z7.array(z7.string().regex(/^[A-Z]{2}$/u)).max(EXPERIMENT_MAX_ROLLOUT_COUNTRY_CODES).refine((countryCodes) => new Set(countryCodes).size === countryCodes.length, {
  message: "Country codes must be unique"
});
function experimentBucket(userId, salt) {
  let hash = FNV_OFFSET_BASIS_32;
  const input = `${salt}:${userId}`;
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index) & 255;
    hash = Math.imul(hash, FNV_PRIME_32) >>> 0;
  }
  return hash % EXPERIMENT_BUCKET_RESOLUTION;
}
function experimentAudienceIncludes(rules, targeting) {
  if (rules.include_premium_users && targeting.premium) return true;
  return rules.included_guild_ids.some((guildId) => targeting.memberGuildIds.has(guildId));
}
function experimentRolloutCountryIncludes(rules, targeting) {
  if (rules.rollout_country_codes.length === 0) return true;
  return targeting.countryCode !== null && rules.rollout_country_codes.includes(targeting.countryCode);
}
function experimentActiveForUserOrGuild(gate) {
  if (!gate.experimentEnabled) return false;
  if (gate.userAssigned) return true;
  return gate.guildFeatures != null && [...gate.guildFeatures].includes(gate.guildFeature);
}

// ../packages/schema/src/domains/admin/DomainMigrationSchemas.ts
import { z as z8 } from "zod";
var DOMAIN_MIGRATION_ROLLOUT_BASIS_POINTS_MAX = EXPERIMENT_BUCKET_RESOLUTION;
var DOMAIN_MIGRATION_MAX_TARGETED_USERS = 1e3;
var DEFAULT_DOMAIN_MIGRATION_SALT = "domain-migration-v1";
var DOMAIN_MIGRATION_SALT_PATTERN = /^[\x20-\x7e]+$/u;
var DomainMigrationTargetIdSchema = z8.string().regex(/^\d{1,20}$/u);
var DomainMigrationTargetedUserIdsSchema = z8.array(DomainMigrationTargetIdSchema).max(DOMAIN_MIGRATION_MAX_TARGETED_USERS);
var domainMigrationConfigFields = {
  enabled: z8.boolean().describe(
    "Whether people move from the old web app origins in FLUXER_LEGACY_WEB_ORIGINS to the new ones, which does nothing while that setting is empty"
  ),
  config_version: z8.number().int().min(0),
  rollout_basis_points: z8.number().int().min(0).max(DOMAIN_MIGRATION_ROLLOUT_BASIS_POINTS_MAX).describe("Share of signed-in accounts that move to the new domain, in basis points where 10000 is everyone"),
  rollout_country_codes: ExperimentRolloutCountryCodesSchema.describe(
    "Two-letter country codes that limit the rollout share to people in those countries, or empty for every country"
  ),
  rollout_salt: z8.string().trim().min(1).max(64).regex(DOMAIN_MIGRATION_SALT_PATTERN).describe("Text mixed into the rollout pick, where a new value picks a different set of accounts"),
  included_user_ids: DomainMigrationTargetedUserIdsSchema.describe("Accounts that always move to the new domain"),
  included_guild_ids: DomainMigrationTargetedUserIdsSchema.describe(
    "Communities whose members always move to the new domain"
  ),
  include_premium_users: z8.boolean().describe("Whether accounts with the paid tier always move to the new domain"),
  excluded_user_ids: DomainMigrationTargetedUserIdsSchema.describe(
    "Accounts that never move to the new domain, checked before every other rule"
  ),
  anonymous_rollout_basis_points: z8.number().int().min(0).max(DOMAIN_MIGRATION_ROLLOUT_BASIS_POINTS_MAX).describe("Share of signed-out devices that move to the new domain, in basis points where 10000 is everyone"),
  standalone_forwarding: z8.boolean().describe("Whether installed web apps forward to the new domain after moving their session")
};
var DomainMigrationConfigSchema = z8.object({
  enabled: domainMigrationConfigFields.enabled.default(false),
  config_version: domainMigrationConfigFields.config_version.default(0),
  rollout_basis_points: domainMigrationConfigFields.rollout_basis_points.default(0),
  rollout_country_codes: domainMigrationConfigFields.rollout_country_codes.default([]),
  rollout_salt: domainMigrationConfigFields.rollout_salt.default(DEFAULT_DOMAIN_MIGRATION_SALT),
  included_user_ids: domainMigrationConfigFields.included_user_ids.default([]),
  included_guild_ids: domainMigrationConfigFields.included_guild_ids.default([]),
  include_premium_users: domainMigrationConfigFields.include_premium_users.default(false),
  excluded_user_ids: domainMigrationConfigFields.excluded_user_ids.default([]),
  anonymous_rollout_basis_points: domainMigrationConfigFields.anonymous_rollout_basis_points.default(0),
  standalone_forwarding: domainMigrationConfigFields.standalone_forwarding.default(false)
});
var DEFAULT_DOMAIN_MIGRATION_CONFIG = DomainMigrationConfigSchema.parse({});
var DomainMigrationConfigUpdateRequest = z8.object(domainMigrationConfigFields).omit({ config_version: true }).partial();
var DomainMigrationConfigResponse = DomainMigrationConfigSchema;
var DomainMigrationAssignmentResponse = z8.object({
  enabled: domainMigrationConfigFields.enabled.describe("Whether this account moves to the new domain")
});
var INERT_DOMAIN_MIGRATION_ASSIGNMENT = {
  enabled: false
};
function resolveDomainMigrationAssignment(config, userId, targeting) {
  if (!config.enabled) return { ...INERT_DOMAIN_MIGRATION_ASSIGNMENT };
  if (config.excluded_user_ids.includes(userId)) return { ...INERT_DOMAIN_MIGRATION_ASSIGNMENT };
  if (config.included_user_ids.includes(userId)) return { enabled: true };
  if (experimentAudienceIncludes(config, targeting)) return { enabled: true };
  if (!experimentRolloutCountryIncludes(config, targeting)) return { ...INERT_DOMAIN_MIGRATION_ASSIGNMENT };
  return { enabled: experimentBucket(userId, config.rollout_salt) < config.rollout_basis_points };
}
var DomainMigrationMovedWebOrigin = z8.object({
  source: z8.string().describe("An old web app origin"),
  target: z8.string().describe("The new web app origin that replaces it")
});
var DomainMigrationDiscoveryResponse = z8.object({
  enabled: domainMigrationConfigFields.enabled.describe("Whether the domain migration is switched on"),
  anonymous_rollout_basis_points: domainMigrationConfigFields.anonymous_rollout_basis_points.describe(
    "Share of logged-out devices, in basis points, that move to the new domain"
  ),
  rollout_salt: domainMigrationConfigFields.rollout_salt.describe("Salt used to bucket devices and users"),
  standalone_forwarding: domainMigrationConfigFields.standalone_forwarding.describe(
    "Whether installed desktop web apps forward to the new domain after moving their session"
  ),
  moved_web_origins: z8.array(DomainMigrationMovedWebOrigin).describe("Old web app origins and the new origins they moved to, from FLUXER_LEGACY_WEB_ORIGINS"),
  passkey_migration_rp_id: z8.string().describe("The passkey relying party ID of the new origins, from FLUXER_PASSKEY_MIGRATION_RP_ID")
});
function toDomainMigrationDiscovery(config, movedWebOrigins, passkeyMigrationRpId) {
  return {
    enabled: config.enabled,
    anonymous_rollout_basis_points: config.anonymous_rollout_basis_points,
    rollout_salt: config.rollout_salt,
    standalone_forwarding: config.standalone_forwarding,
    moved_web_origins: movedWebOrigins,
    passkey_migration_rp_id: passkeyMigrationRpId
  };
}

// ../packages/constants/src/UserConstants.ts
var UNCATEGORIZED_FOLDER_ID = -1;
var GuildFolderFlags = {
  SHOW_ICON_WHEN_COLLAPSED: 1 << 0
};
var GuildFolderFlagsDescriptions = {
  SHOW_ICON_WHEN_COLLAPSED: "Show the selected icon instead of guild previews when the folder is collapsed"
};
var GuildFolderIcons = {
  FOLDER: "folder",
  STAR: "star",
  HEART: "heart",
  BOOKMARK: "bookmark",
  GAME_CONTROLLER: "game_controller",
  SHIELD: "shield",
  MUSIC_NOTE: "music_note"
};
var DEFAULT_GUILD_FOLDER_ICON = GuildFolderIcons.FOLDER;
var UserAuthenticatorTypes = {
  TOTP: 0,
  WEBAUTHN: 2
};
var UserAuthenticatorTypesDescriptions = {
  TOTP: "Time-based one-time password authenticator",
  WEBAUTHN: "WebAuthn authenticator"
};
var UserPremiumTypes = {
  NONE: 0,
  SUBSCRIPTION: 1,
  LIFETIME: 2
};
var PREMIUM_GRACE_PERIOD_DAYS = 3;
var PREMIUM_PAYMENT_RECOVERY_GRACE_DAYS = { monthly: 7, yearly: 14 };
var UserPremiumTypesDescriptions = {
  NONE: "No premium subscription",
  SUBSCRIPTION: "Active premium subscription",
  LIFETIME: "Lifetime premium subscription"
};
var UserFlags = {
  STAFF: 1n << 0n,
  PARTNER: 1n << 2n,
  BUG_HUNTER: 1n << 3n,
  HIGH_GLOBAL_RATE_LIMIT: 1n << 33n,
  FRIENDLY_BOT: 1n << 4n,
  FRIENDLY_BOT_MANUAL_APPROVAL: 1n << 5n,
  SPAMMER: 1n << 6n,
  PROFILE_HIDDEN: 1n << 7n,
  DELETED: 1n << 34n,
  SELF_DELETED: 1n << 36n,
  DISABLED: 1n << 38n,
  HAS_SESSION_STARTED: 1n << 39n,
  RATE_LIMIT_BYPASS: 1n << 47n,
  REPORT_BANNED: 1n << 48n,
  VERIFIED_NOT_UNDERAGE: 1n << 49n,
  ACCOUNT_LIMITED: 1n << 50n,
  HAS_DISMISSED_PREMIUM_ONBOARDING: 1n << 51n,
  APP_STORE_REVIEWER: 1n << 53n,
  SUPPRESS_UNPRIVILEGED_MENTIONS: 1n << 54n,
  MATURE_CONTENT_UNLOCKED: 1n << 60n,
  LEGAL_HOLD: 1n << 61n,
  LIMIT_EXEMPT: 1n << 62n
};
var UserFlagsDescriptions = {
  STAFF: "User is a staff member",
  PARTNER: "User is a partner",
  BUG_HUNTER: "User is a bug hunter",
  HIGH_GLOBAL_RATE_LIMIT: "User has elevated global rate limits",
  FRIENDLY_BOT: "Bot accepts friend requests from users",
  FRIENDLY_BOT_MANUAL_APPROVAL: "Bot requires manual approval for friend requests",
  SPAMMER: "User is flagged as a spammer",
  PROFILE_HIDDEN: "User profile details are hidden from other users",
  DELETED: "User account has been deleted",
  SELF_DELETED: "User account was self-deleted",
  DISABLED: "User account is disabled",
  HAS_SESSION_STARTED: "User has started a session",
  RATE_LIMIT_BYPASS: "User can bypass rate limits",
  REPORT_BANNED: "User is banned from reporting",
  VERIFIED_NOT_UNDERAGE: "Marks an account as not under the minimum age. Only staff can set it",
  ACCOUNT_LIMITED: "User account is limited",
  HAS_DISMISSED_PREMIUM_ONBOARDING: "User has dismissed premium onboarding",
  APP_STORE_REVIEWER: "User is an app store reviewer",
  SUPPRESS_UNPRIVILEGED_MENTIONS: "Direct mentions and reply mentions of the user from accounts that are not staff or bots do not notify them",
  MATURE_CONTENT_UNLOCKED: "User can see mature content in regions where a date of birth is not enough. Staff can set it, and accounts that already had mature content unlocked before keep it",
  LEGAL_HOLD: "Records about the account are kept past their normal retention periods while a legal hold is in place",
  LIMIT_EXEMPT: "User is permanently exempt from account limitation"
};
var PremiumFlags = {
  DISCRIMINATOR: 1 << 0,
  BADGE_MASKED: 1 << 2,
  BADGE_TIMESTAMP_HIDDEN: 1 << 3,
  PERKS_SANITIZED: 1 << 5,
  PURCHASE_DISABLED: 1 << 6,
  ENABLED_OVERRIDE: 1 << 7,
  PERKS_DISABLED: 1 << 8,
  OPERATOR_PASS_BADGE_TIMESTAMP_HIDDEN: 1 << 11,
  OPERATOR_PASS_BADGE_COUNT_HIDDEN: 1 << 12,
  OPERATORS_CHANNEL_HIDDEN: 1 << 13,
  PURCHASE_HELD: 1 << 14
};
var PremiumFlagsDescriptions = {
  DISCRIMINATOR: "User has a premium discriminator",
  BADGE_MASKED: "User has masked their premium badge",
  BADGE_TIMESTAMP_HIDDEN: "User has hidden their premium badge timestamp",
  PERKS_SANITIZED: "User premium perks are sanitized",
  PURCHASE_DISABLED: "Premium purchase is disabled for this user",
  ENABLED_OVERRIDE: "Premium status is enabled via override",
  PERKS_DISABLED: "User has temporarily disabled premium perks",
  OPERATOR_PASS_BADGE_TIMESTAMP_HIDDEN: "User has hidden when they first got the Operator Pass",
  OPERATOR_PASS_BADGE_COUNT_HIDDEN: "User has hidden how many Operator Passes they hold",
  OPERATORS_CHANNEL_HIDDEN: "User turned off the Zuno Labs roles that open #operators",
  PURCHASE_HELD: "Purchases are held while a payment of this user is disputed"
};
var PUBLIC_USER_FLAGS = UserFlags.STAFF | UserFlags.PARTNER | UserFlags.BUG_HUNTER | UserFlags.FRIENDLY_BOT | UserFlags.FRIENDLY_BOT_MANUAL_APPROVAL | UserFlags.SPAMMER;
var HIDEABLE_FLAG_BADGES = [
  ["staff", UserFlags.STAFF],
  ["partner", UserFlags.PARTNER],
  ["bug_hunter", UserFlags.BUG_HUNTER]
];
function stripHiddenProfileBadgeFlags(flags, hiddenProfileBadges) {
  let visible = flags;
  for (const [kind, flag] of HIDEABLE_FLAG_BADGES) {
    if (hiddenProfileBadges.has(kind)) visible &= ~flag;
  }
  return visible;
}
var DELETED_USER_USERNAME = "DeletedUser";
var DELETED_USER_GLOBAL_NAME = "Deleted User";
var DELETED_USER_DISCRIMINATOR = 0;
var DELETED_USER_ID = 1n;
var PublicUserFlags = {
  STAFF: Number(UserFlags.STAFF),
  PARTNER: Number(UserFlags.PARTNER),
  BUG_HUNTER: Number(UserFlags.BUG_HUNTER),
  FRIENDLY_BOT: Number(UserFlags.FRIENDLY_BOT),
  FRIENDLY_BOT_MANUAL_APPROVAL: Number(UserFlags.FRIENDLY_BOT_MANUAL_APPROVAL),
  SPAMMER: Number(UserFlags.SPAMMER)
};
var PublicUserFlagsDescriptions = {
  STAFF: "User is a staff member",
  PARTNER: "User is a partner",
  BUG_HUNTER: "User is a bug hunter",
  FRIENDLY_BOT: "Bot accepts friend requests from users",
  FRIENDLY_BOT_MANUAL_APPROVAL: "Bot requires manual approval for friend requests",
  SPAMMER: "User is flagged as a spammer"
};
var ThemeTypes = {
  DARK: "dark",
  DARK_LEGACY: "dark_legacy",
  COAL: "coal",
  LIGHT: "light",
  SYSTEM: "system"
};
var TimeFormatTypes = {
  AUTO: 0,
  TWELVE_HOUR: 1,
  TWENTY_FOUR_HOUR: 2
};
var TimeFormatTypesDescriptions = {
  AUTO: "Automatically detect time format based on locale",
  TWELVE_HOUR: "Use 12-hour time format (AM/PM)",
  TWENTY_FOUR_HOUR: "Use 24-hour time format"
};
var TimestampFormatTypes = {
  AUTO: 0,
  ISO_8601: 1,
  DAY_MONTH_YEAR: 2,
  MONTH_DAY_YEAR: 3
};
var TimestampFormatTypesDescriptions = {
  AUTO: "Write dates the way the regional format does",
  ISO_8601: "Write dates as year-month-day, such as 2026-11-06 21:23",
  DAY_MONTH_YEAR: "Write dates as day/month/year, such as 06/11/2026",
  MONTH_DAY_YEAR: "Write dates as month/day/year, such as 11/06/2026"
};
var StickerAnimationOptions = {
  ALWAYS_ANIMATE: 0,
  ANIMATE_ON_INTERACTION: 1,
  NEVER_ANIMATE: 2
};
var StickerAnimationOptionsDescriptions = {
  ALWAYS_ANIMATE: "Always animate stickers",
  ANIMATE_ON_INTERACTION: "Animate stickers on hover/interaction",
  NEVER_ANIMATE: "Never animate stickers"
};
var RenderSpoilers = {
  ALWAYS: 0,
  ON_CLICK: 1,
  IF_MODERATOR: 2
};
var RenderSpoilersDescriptions = {
  ALWAYS: "Always reveal spoiler content",
  ON_CLICK: "Reveal spoiler content on click",
  IF_MODERATOR: "Reveal spoiler content if moderator"
};
var UserExplicitContentFilterTypes = {
  DISABLED: 0,
  NON_FRIENDS: 1,
  FRIENDS_AND_NON_FRIENDS: 2
};
var SensitiveMediaFilterLevel = {
  SHOW: 0,
  BLUR: 1,
  BLOCK: 2
};
var SensitiveMediaFilterLevelDescriptions = {
  SHOW: "Show sensitive media without any filter",
  BLUR: "Blur sensitive media until manually revealed",
  BLOCK: "Completely hide sensitive media"
};
var FriendSourceFlags = {
  MUTUAL_FRIENDS: 1 << 0,
  MUTUAL_GUILDS: 1 << 1,
  NO_RELATION: 1 << 2
};
var FriendSourceFlagsDescriptions = {
  MUTUAL_FRIENDS: "Allow friend requests from users who share mutual friends",
  MUTUAL_GUILDS: "Allow friend requests from users in mutual guilds",
  NO_RELATION: "Allow friend requests from users with no existing relation"
};
var IncomingCallFlags = {
  FRIENDS_OF_FRIENDS: 1 << 0,
  GUILD_MEMBERS: 1 << 1,
  EVERYONE: 1 << 2,
  FRIENDS_ONLY: 1 << 3,
  NOBODY: 1 << 4,
  SILENT_EVERYONE: 1 << 5
};
var IncomingCallFlagsDescriptions = {
  FRIENDS_OF_FRIENDS: "Allow incoming calls from friends of friends",
  GUILD_MEMBERS: "Allow incoming calls from guild members",
  EVERYONE: "Allow incoming calls from everyone",
  FRIENDS_ONLY: "Allow incoming calls only from friends",
  NOBODY: "Block all incoming calls",
  SILENT_EVERYONE: "Allow calls from everyone but receive them silently"
};
var GroupDmAddPermissionFlags = {
  FRIENDS_OF_FRIENDS: 1 << 0,
  GUILD_MEMBERS: 1 << 1,
  EVERYONE: 1 << 2,
  FRIENDS_ONLY: 1 << 3,
  NOBODY: 1 << 4
};
var GroupDmAddPermissionFlagsDescriptions = {
  FRIENDS_OF_FRIENDS: "Allow friends of friends to add user to group DMs",
  GUILD_MEMBERS: "Allow guild members to add user to group DMs",
  EVERYONE: "Allow everyone to add user to group DMs",
  FRIENDS_ONLY: "Allow only friends to add user to group DMs",
  NOBODY: "Block everyone from adding user to group DMs"
};
var ProfilePrivacyLevels = {
  ALL_GUILDS: 0,
  SMALL_GUILDS_ONLY: 1,
  FRIENDS_ONLY: 2
};
var ProfilePrivacyLevelsDescriptions = {
  ALL_GUILDS: "Profile visible to friends and members of any shared guild",
  SMALL_GUILDS_ONLY: "Profile visible to friends and members of shared guilds with at most 200 members",
  FRIENDS_ONLY: "Profile visible only to friends"
};
var ProfileFieldPrivacyFlags = {
  EVERYONE: 1 << 0,
  FRIENDS: 1 << 1,
  MUTUAL_GUILDS: 1 << 2
};
var ProfileFieldPrivacyFlagsDescriptions = {
  EVERYONE: "Allow anyone who can view the full profile to see this profile field",
  FRIENDS: "Allow friends to see this profile field",
  MUTUAL_GUILDS: "Allow members from mutual guilds to see this profile field"
};
var SMALL_GUILD_MEMBER_THRESHOLD = 200;
var VOICE_ACTIVITY_SHARING_COOLDOWN_MS = 24 * 60 * 60 * 1e3;
var UserNotificationSettings = {
  ALL_MESSAGES: 0,
  ONLY_MENTIONS: 1,
  NO_MESSAGES: 2,
  INHERIT: 3
};
var UserNotificationSettingsDescriptions = {
  ALL_MESSAGES: "Receive notifications for all messages",
  ONLY_MENTIONS: "Only receive notifications for mentions",
  NO_MESSAGES: "Do not receive any notifications",
  INHERIT: "Inherit notification settings from parent"
};
var MentionReplyPreferences = {
  NO_PREFERENCE: 0,
  PREFER_MENTION: 1,
  PREFER_NO_MENTION: 2
};
var MentionReplyPreferencesDescriptions = {
  NO_PREFERENCE: "Respect the sender intent on each reply, with no warning when toggling the @ mention. On a guild member, inherits the value from the user-level preference.",
  PREFER_MENTION: "Default replies to @mention this user, and warn the sender when they disable the mention",
  PREFER_NO_MENTION: "Default replies to omit the @mention for this user, and warn the sender when they enable it"
};
var RelationshipTypes = {
  FRIEND: 1,
  BLOCKED: 2,
  INCOMING_REQUEST: 3,
  OUTGOING_REQUEST: 4
};
var RelationshipTypesDescriptions = {
  FRIEND: "User is a friend",
  BLOCKED: "User is blocked",
  INCOMING_REQUEST: "Pending incoming friend request",
  OUTGOING_REQUEST: "Pending outgoing friend request"
};

// ../packages/schema/src/domains/auth/WebAuthnSchemas.ts
import { z as z9 } from "zod";
var AuthenticatorTransportSchema = z9.enum(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
var WebAuthnCredentialBase = z9.looseObject({
  id: z9.string(),
  rawId: z9.string(),
  type: z9.literal("public-key"),
  authenticatorAttachment: z9.enum(["cross-platform", "platform"]).optional(),
  clientExtensionResults: z9.looseObject({
    appid: z9.boolean().optional(),
    credProps: z9.looseObject({ rk: z9.boolean().optional() }).optional(),
    hmacCreateSecret: z9.boolean().optional()
  })
});
var WebAuthnAuthenticationResponse = WebAuthnCredentialBase.extend({
  response: z9.looseObject({
    clientDataJSON: z9.string(),
    authenticatorData: z9.string(),
    signature: z9.string(),
    userHandle: z9.string().optional()
  })
}).register(schemaMetadata, { preserveEmptyValues: true });
var WebAuthnRegistrationResponse = WebAuthnCredentialBase.extend({
  response: z9.looseObject({
    clientDataJSON: z9.string(),
    attestationObject: z9.string(),
    authenticatorData: z9.string().optional(),
    transports: z9.array(AuthenticatorTransportSchema).max(16).optional(),
    publicKeyAlgorithm: z9.number().int().optional(),
    publicKey: z9.string().optional()
  })
}).register(schemaMetadata, { preserveEmptyValues: true });
var WebAuthnAuthenticationOptions = z9.looseObject({
  challenge: z9.string(),
  timeout: z9.number().optional(),
  rpId: z9.string().optional(),
  allowCredentials: z9.array(
    z9.looseObject({
      id: z9.string(),
      type: z9.literal("public-key"),
      transports: z9.array(AuthenticatorTransportSchema).max(16).optional()
    })
  ).optional(),
  userVerification: z9.enum(["discouraged", "preferred", "required"]).optional(),
  hints: z9.array(z9.enum(["hybrid", "security-key", "client-device"])).optional(),
  extensions: z9.looseObject({
    appid: z9.string().optional(),
    credProps: z9.boolean().optional(),
    hmacCreateSecret: z9.boolean().optional(),
    minPinLength: z9.boolean().optional()
  }).optional()
});
var WebAuthnRpIdQuery = z9.object({
  rp_id: z9.string().max(253).nullish().describe(
    "Relying party ID to use instead of the one picked from the Origin header. Only the instance relying party and the migration relying party are honoured, and only on the official instance. Any other value is ignored"
  )
});

// ../packages/constants/src/ConnectionConstants.ts
var ConnectionTypes = {
  BLUESKY: "bsky",
  DOMAIN: "domain",
  OAUTH: "oauth"
};
var ConnectionVisibilityFlags = {
  EVERYONE: 1 << 0,
  FRIENDS: 1 << 1,
  MUTUAL_GUILDS: 1 << 2
};
var ConnectionVisibilityFlagsDescriptions = {
  EVERYONE: "Allow anyone to see this connection",
  FRIENDS: "Allow friends to see this connection",
  MUTUAL_GUILDS: "Allow members from mutual guilds to see this connection"
};
var MAX_CONNECTIONS_PER_USER = 20;
var CONNECTION_VERIFICATION_TOKEN_LENGTH = 32;
var CONNECTION_INITIATION_TOKEN_EXPIRY_MS = 30 * 60 * 1e3;
var MAX_CONNECTION_PROVIDERS = 20;

// ../packages/schema/src/domains/connection/ConnectionSchemas.ts
import { z as z10 } from "zod";
var ConnectionTypeSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [ConnectionTypes.BLUESKY, "BLUESKY", "Bluesky social account connection"],
      [ConnectionTypes.DOMAIN, "DOMAIN", "Custom domain ownership connection"],
      [ConnectionTypes.OAUTH, "OAUTH", "Account at an OAuth or OpenID Connect provider set up by the instance"]
    ],
    "The type of external connection"
  ),
  "ConnectionType"
);
var ConnectionResponse = z10.object({
  id: z10.string().describe("The unique identifier for this connection"),
  type: ConnectionTypeSchema.describe("The type of connection"),
  name: z10.string().describe("The display name of the connection (handle or domain)"),
  verified: z10.boolean().describe("Whether the connection has been verified"),
  visibility_flags: createBitflagInt32Type(
    ConnectionVisibilityFlags,
    ConnectionVisibilityFlagsDescriptions,
    "Bitfield for connection visibility settings",
    "ConnectionVisibilityFlags"
  ).describe("Bitfield controlling who can see this connection"),
  sort_order: Int32Type.describe("The display order of this connection"),
  provider_id: z10.string().nullable().describe(
    "For oauth connections, the id of the instance connection provider, or null while that provider is removed, turned off or set to another identity provider. Null for other types"
  ),
  url: z10.string().nullable().describe("Link to the connected account or domain, when there is one")
});
var ConnectionListResponse = z10.array(ConnectionResponse);
var ConnectionVerificationResponse = z10.object({
  token: z10.string().describe("The verification token to place in DNS or profile"),
  type: ConnectionTypeSchema.describe("The type of connection being verified"),
  id: z10.string().describe("The connection identifier (handle or domain)"),
  instructions: z10.string().describe("Human-readable instructions for completing verification"),
  initiation_token: z10.string().describe("Signed token the client sends back at verify time")
});
var VerifyAndCreateConnectionRequest = z10.object({
  initiation_token: z10.string().describe("The signed initiation token returned from the create endpoint"),
  visibility_flags: Int32Type.optional().describe("Bitfield controlling who can see this connection")
});
var CreateConnectionRequest = z10.object({
  type: ConnectionTypeSchema.describe("The type of connection to create"),
  identifier: HostnameType.describe("The connection identifier (handle or domain)"),
  visibility_flags: Int32Type.optional().describe("Bitfield controlling who can see this connection")
});
var UpdateConnectionRequest = z10.object({
  visibility_flags: Int32Type.optional().describe("Bitfield controlling who can see this connection"),
  sort_order: Int32Type.optional().describe("The display order of this connection")
});
var ReorderConnectionsRequest = z10.object({
  connection_ids: z10.array(z10.string()).min(1).max(20).describe("Ordered list of connection IDs defining the new display order")
});
var ConnectionTypeParam = z10.object({
  type: ConnectionTypeSchema,
  connection_id: z10.string().describe("The unique identifier of the connection")
});

// ../packages/constants/src/AssetFormatPolicy.ts
var MIME_BY_EXTENSION = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  apng: "image/apng",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  jxl: "image/jxl",
  svg: "image/svg+xml"
};
var EXTENSION_DISPLAY = {
  png: "PNG",
  jpeg: "JPEG",
  webp: "WebP",
  gif: "GIF",
  apng: "APNG",
  avif: "AVIF",
  heic: "HEIC",
  heif: "HEIF",
  jxl: "JXL",
  svg: "SVG"
};
var RASTER_FULL = Object.freeze([
  "png",
  "jpeg",
  "webp",
  "gif",
  "apng",
  "avif",
  "heic",
  "heif",
  "jxl",
  "svg"
]);
var RASTER_STATIC_ONLY = Object.freeze([
  "png",
  "jpeg",
  "webp",
  "avif",
  "heic",
  "heif",
  "jxl",
  "svg"
]);
var BACKDROP_UPLOAD = Object.freeze(["png", "jpeg", "webp", "avif"]);
var ROLE_ICON_UPLOAD = BACKDROP_UPLOAD;
var STICKER_UPLOAD = Object.freeze(["png", "jpeg", "apng", "gif", "webp", "avif", "svg"]);
var STORE_ANIMATED = Object.freeze(["webp", "apng", "gif"]);
var STORE_STATIC = Object.freeze(["webp", "png", "jpeg"]);
var STORE_STICKER = Object.freeze(["webp", "apng", "gif", "png"]);
var EXTENSIONS_FILTERED_WHEN_ANIMATION_IS_UNAVAILABLE = /* @__PURE__ */ new Set(["gif", "apng"]);
var KNOWN_ANIMATED_EXTENSIONS = Object.freeze(["gif", "apng", "webp"]);
function pickMimes(exts) {
  const out = {};
  for (const ext of exts) {
    out[ext] = MIME_BY_EXTENSION[ext];
  }
  return Object.freeze(out);
}
var ASSET_FORMAT_POLICY = Object.freeze({
  avatar: {
    upload: RASTER_FULL,
    mimes: pickMimes(RASTER_FULL),
    storeAs: STORE_ANIMATED,
    animated: "premium",
    maxBytes: 10 * 1024 * 1024,
    dims: { min: 128, max: 1024 }
  },
  guild_icon: {
    upload: RASTER_FULL,
    mimes: pickMimes(RASTER_FULL),
    storeAs: STORE_ANIMATED,
    animated: "premium",
    maxBytes: 10 * 1024 * 1024,
    dims: { min: 128, max: 1024 }
  },
  banner: {
    upload: RASTER_FULL,
    mimes: pickMimes(RASTER_FULL),
    storeAs: STORE_ANIMATED,
    animated: "premium",
    maxBytes: 10 * 1024 * 1024,
    dims: { min: 480, max: 2400 }
  },
  splash: {
    upload: RASTER_STATIC_ONLY,
    mimes: pickMimes(RASTER_STATIC_ONLY),
    storeAs: STORE_STATIC,
    animated: "never",
    maxBytes: 10 * 1024 * 1024,
    dims: { min: 480, max: 2400 }
  },
  embed_splash: {
    upload: RASTER_STATIC_ONLY,
    mimes: pickMimes(RASTER_STATIC_ONLY),
    storeAs: STORE_STATIC,
    animated: "never",
    maxBytes: 10 * 1024 * 1024,
    dims: { min: 480, max: 2400 }
  },
  sign_in_backdrop: {
    upload: BACKDROP_UPLOAD,
    mimes: pickMimes(BACKDROP_UPLOAD),
    storeAs: STORE_STATIC,
    animated: "never",
    maxBytes: 4 * 1024 * 1024,
    dims: { min: 480, max: 2400 }
  },
  role_icon: {
    upload: ROLE_ICON_UPLOAD,
    mimes: pickMimes(ROLE_ICON_UPLOAD),
    storeAs: STORE_STATIC,
    animated: "never",
    maxBytes: 256 * 1024,
    dims: { min: 32, max: 1024 }
  },
  emoji: {
    upload: RASTER_FULL,
    mimes: pickMimes(RASTER_FULL),
    storeAs: STORE_ANIMATED,
    animated: "always",
    maxBytes: 512 * 1024,
    dims: { min: 32, max: 512 }
  },
  sticker: {
    upload: STICKER_UPLOAD,
    mimes: pickMimes(STICKER_UPLOAD),
    storeAs: STORE_STICKER,
    animated: "always",
    maxBytes: 512 * 1024,
    dims: { min: 128, max: 512 }
  },
  attachment: {
    upload: RASTER_FULL,
    mimes: pickMimes(RASTER_FULL),
    storeAs: STORE_ANIMATED,
    animated: "always",
    maxBytes: 500 * 1024 * 1024
  }
});
function getPolicy(kind) {
  return ASSET_FORMAT_POLICY[kind];
}
function getUploadExtensions(kind, options = {}) {
  const policy = ASSET_FORMAT_POLICY[kind];
  if (options.animatedAllowed !== false) return policy.upload;
  return policy.upload.filter((ext) => !EXTENSIONS_FILTERED_WHEN_ANIMATION_IS_UNAVAILABLE.has(ext));
}
function getExtensionWhitelist(kind) {
  return ASSET_FORMAT_POLICY[kind].upload;
}
function getExtensionDisplayName(ext, options = {}) {
  return options.labelStyle === "extension" ? ext : EXTENSION_DISPLAY[ext];
}
function formatAssetUploadExtensions(kind, options = {}) {
  return getUploadExtensions(kind, options).map((ext) => getExtensionDisplayName(ext, options)).join(", ");
}
function isExtensionAllowed(kind, ext) {
  const withoutDot = ext.toLowerCase().replace(/^\./, "");
  const normalized = withoutDot === "jpg" ? "jpeg" : withoutDot;
  return ASSET_FORMAT_POLICY[kind].upload.includes(normalized);
}

// ../packages/constants/src/LimitConstants.ts
var MAX_GUILDS_PREMIUM = 200;
var MAX_GUILD_CHANNELS = 500;
var MAX_CHANNEL_OVERRIDES = 1e4;
var MAX_PUSH_SUBSCRIPTIONS_PER_USER = 100;
var MAX_CHANNELS_PER_CATEGORY = 50;
var VOICE_CHANNEL_BITRATE_MIN = 8e3;
var VOICE_CHANNEL_BITRATE_DEFAULT = 64e3;
var VOICE_CHANNEL_BITRATE_MAX_STANDARD = 96e3;
var VOICE_CHANNEL_BITRATE_MAX_128_KBPS = 128e3;
var VOICE_CHANNEL_BITRATE_MAX_256_KBPS = 256e3;
var VOICE_CHANNEL_BITRATE_MAX_384_KBPS = 384e3;
var VOICE_CHANNEL_BITRATE_MAX = VOICE_CHANNEL_BITRATE_MAX_384_KBPS;
var VOICE_CHANNEL_USER_LIMIT_MIN = 0;
var VOICE_CHANNEL_USER_LIMIT_MAX = 99;
var VOICE_CHANNEL_CONNECTION_LIMIT_DEFAULT = 5;
var VOICE_CHANNEL_CONNECTION_LIMIT_MIN = 1;
var VOICE_CHANNEL_CONNECTION_LIMIT_MAX = 100;
var VOICE_P2P_MAX_PARTICIPANTS = 4;
var CHANNEL_RATE_LIMIT_PER_USER_MIN = 0;
var CHANNEL_RATE_LIMIT_PER_USER_MAX = 21600;
var CHANNEL_TOPIC_MIN_LENGTH = 1;
var CHANNEL_TOPIC_MAX_LENGTH = 1024;
var RTC_REGION_ID_MIN_LENGTH = 1;
var RTC_REGION_ID_MAX_LENGTH = 64;
var MAX_GUILD_EMOJIS = 500;
var MESSAGE_SEARCH_MAX_PAGE = 400;
var MAX_GUILD_EMOJIS_ANIMATED = MAX_GUILD_EMOJIS;
var MAX_GUILD_EMOJIS_STATIC = MAX_GUILD_EMOJIS;
var MAX_GUILD_EMOJIS_ANIMATED_MORE_EMOJI = MAX_GUILD_EMOJIS;
var MAX_GUILD_EMOJIS_STATIC_MORE_EMOJI = MAX_GUILD_EMOJIS;
var MAX_GUILD_STICKERS = 500;
var MAX_GUILD_STICKERS_MORE_STICKERS = MAX_GUILD_STICKERS;
var MAX_GUILD_STICKER_TAGS = 10;
var MAX_GUILD_EXPRESSION_SLOTS_UNLIMITED = 999999;
var MAX_GUILD_INVITES = 1e3;
var MAX_GUILD_MEMBERS = 1e6;
var MAX_GUILD_MEMBERS_VERY_LARGE_GUILD = 1e7;
var MAX_INVITE_USES = 100;
var MAX_INVITE_AGE_SECONDS = 604800;
var MAX_GUILD_ROLES = 250;
var MAX_APPLICATIONS_PER_USER = 25;
var MAX_APPLICATION_REDIRECT_URIS = 10;
var MAX_WEBHOOKS_PER_CHANNEL = 15;
var MAX_WEBHOOKS_PER_GUILD = 1e3;
var MAX_MESSAGE_LENGTH_PREMIUM = 4e3;
var MAX_MESSAGE_LENGTH_NON_PREMIUM = 2e3;
var MAX_POLL_QUESTION_LENGTH = 300;
var MAX_POLL_ANSWERS = 10;
var MAX_POLL_ANSWER_LENGTH = 55;
var MAX_POLL_VOTES_PER_ANSWER = 1e6;
var MAX_POLL_DURATION_HOURS = 768;
var MAX_ATTACHMENTS_PER_MESSAGE = 10;
var MAX_EMBEDS_PER_MESSAGE = 10;
var MAX_REACTIONS_PER_MESSAGE = 30;
var MAX_USERS_PER_MESSAGE_REACTION = 1e6;
var MAX_BIO_LENGTH = 320;
var MAX_BIO_LENGTH_CEILING = 1e3;
var AVATAR_MAX_SIZE = ASSET_FORMAT_POLICY.avatar.maxBytes;
var MAX_RELATIONSHIPS = 1e3;
var MAX_GROUP_DM_MEMBERS = 50;
var MAX_GROUP_DM_RECIPIENTS = MAX_GROUP_DM_MEMBERS;
var MAX_GROUP_DM_OTHER_RECIPIENTS = MAX_GROUP_DM_MEMBERS - 1;
var MAX_PRIVATE_CHANNELS_PER_USER = 250;
var MAX_GROUP_DMS_PER_USER = 150;
var MAX_BOOKMARKS_PREMIUM = 300;
var MAX_BOOKMARKS_NON_PREMIUM = 50;
var MAX_FAVORITE_MEMES_PREMIUM = 500;
var MAX_FAVORITE_MEMES_NON_PREMIUM = 50;
var MAX_FAVORITE_MEME_TAGS = 10;
var MAX_VOICE_MESSAGE_DURATION = 1200;
var MAX_SCREEN_SHARE_BITRATE = 9e6;
var MIN_SCREEN_SHARE_BITRATE_CEILING = 1e6;
var MAX_SCREEN_SHARE_BITRATE_CEILING = 5e7;
var MAX_SCREEN_SHARE_RESOLUTION = 720;
var MAX_SCREEN_SHARE_RESOLUTION_CEILING = 2160;
var MAX_SCREEN_SHARE_FRAME_RATE = 30;
var MAX_SCREEN_SHARE_FRAME_RATE_CEILING = 120;
var MAX_CAMERA_RESOLUTION = 720;
var MAX_CAMERA_RESOLUTION_CEILING = 1080;
var MAX_MEDIA_DURATION_SECONDS = 86400;
var EMOJI_MAX_SIZE = ASSET_FORMAT_POLICY.emoji.maxBytes;
var STICKER_MAX_SIZE = ASSET_FORMAT_POLICY.sticker.maxBytes;
var ATTACHMENT_MAX_SIZE_PREMIUM = 500 * 1024 * 1024;
var ATTACHMENT_MAX_SIZE_NON_PREMIUM = 25 * 1024 * 1024;
var ATTACHMENT_MAX_SIZE_BOT = 50 * 1024 * 1024;
var BASE64_IMAGE_MAX_SIZE = 100 * 1024 * 1024;
var ATTACHMENT_UPLOAD_CHUNK_THRESHOLD = 10 * 1024 * 1024;
var ATTACHMENT_UPLOAD_MIN_CHUNK_SIZE = 10 * 1024 * 1024;
var ATTACHMENT_UPLOAD_CHUNK_SIZE_STEP = 1 * 1024 * 1024;
var ATTACHMENT_UPLOAD_MAX_CHUNK_SIZE = 64 * 1024 * 1024;
var ATTACHMENT_UPLOAD_TARGET_PART_COUNT = 20;
var ATTACHMENT_UPLOAD_MAX_CHUNKS = 1e4;
function resolveAttachmentUploadPartSize(fileSize) {
  const raw = Math.max(
    Math.min(Math.ceil(fileSize / ATTACHMENT_UPLOAD_TARGET_PART_COUNT), ATTACHMENT_UPLOAD_MAX_CHUNK_SIZE),
    Math.ceil(fileSize / ATTACHMENT_UPLOAD_MAX_CHUNKS)
  );
  const aligned = Math.ceil(raw / ATTACHMENT_UPLOAD_CHUNK_SIZE_STEP) * ATTACHMENT_UPLOAD_CHUNK_SIZE_STEP;
  return Math.max(ATTACHMENT_UPLOAD_MIN_CHUNK_SIZE, aligned);
}
var MAX_MESSAGES_PER_CHANNEL = 50;
var MAX_LOADED_MESSAGES = MAX_MESSAGES_PER_CHANNEL * 4;
var TRUNCATED_MESSAGE_VIEW_SIZE = MAX_LOADED_MESSAGES * 0.5;
var MAX_MESSAGE_CACHE_SIZE = MAX_MESSAGES_PER_CHANNEL * 5;
var MIN_TEMP_BAN_DURATION_SECONDS = 60;
var MAX_TEMP_BAN_DURATION_SECONDS = 2 * 365 * 24 * 60 * 60;

// ../packages/constants/src/GuildConstants.ts
var GuildVerificationLevel = {
  NONE: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3
};
function getEffectiveGuildVerificationLevel(verificationLevel, isDiscoverable) {
  const level = Math.min(verificationLevel, GuildVerificationLevel.HIGH);
  if (!isDiscoverable) {
    return level;
  }
  return Math.max(level, GuildVerificationLevel.LOW);
}
var GuildMFALevel = {
  NONE: 0,
  ELEVATED: 1
};
function guildRequiresMfa(features) {
  for (const feature of features) {
    if (feature === GuildFeatures.VERIFIED || feature === GuildFeatures.PARTNERED) return true;
  }
  return false;
}
function getEffectiveGuildMfaLevel(mfaLevel, features, selfHosted) {
  if (!selfHosted && guildRequiresMfa(features)) return GuildMFALevel.ELEVATED;
  return mfaLevel === GuildMFALevel.ELEVATED ? GuildMFALevel.ELEVATED : GuildMFALevel.NONE;
}
var GuildSplashCardAlignment = {
  CENTER: 0,
  LEFT: 1,
  RIGHT: 2
};
var SystemChannelFlags = {
  SUPPRESS_JOIN_NOTIFICATIONS: 1 << 0
};
var SystemChannelFlagsDescriptions = {
  SUPPRESS_JOIN_NOTIFICATIONS: "Suppress member join notifications in system channel"
};
var GuildOperations = {
  PUSH_NOTIFICATIONS: 1 << 0,
  EVERYONE_MENTIONS: 1 << 1,
  TYPING_EVENTS: 1 << 2,
  INSTANT_INVITES: 1 << 3,
  SEND_MESSAGE: 1 << 4,
  REACTIONS: 1 << 5,
  MEMBER_LIST_UPDATES: 1 << 6,
  POLLS: 1 << 7
};
var GuildOperationsDescriptions = {
  PUSH_NOTIFICATIONS: "Allow push notifications for this guild",
  EVERYONE_MENTIONS: "Allow @everyone mentions in this guild",
  TYPING_EVENTS: "Enable typing indicator events",
  INSTANT_INVITES: "Allow creation of instant invites",
  SEND_MESSAGE: "Allow sending messages in the guild",
  REACTIONS: "Allow adding reactions to messages",
  MEMBER_LIST_UPDATES: "Enable member list update events",
  POLLS: "Allow voting on polls"
};
var GuildMemberProfileFlags = {
  AVATAR_UNSET: 1 << 0,
  BANNER_UNSET: 1 << 1
};
var GuildMemberProfileFlagsDescriptions = {
  AVATAR_UNSET: "Guild member avatar is unset",
  BANNER_UNSET: "Guild member banner is unset"
};
var GuildExplicitContentFilterTypes = {
  DISABLED: 0,
  MEMBERS_WITHOUT_ROLES: 1,
  ALL_MEMBERS: 2
};
var GuildNSFWLevel = {
  SAFE: 0,
  AGE_RESTRICTED: 3
};
var LEGACY_EXPLICIT_NSFW_LEVEL = 1;
var LEGACY_DEDICATED_SAFE_NSFW_LEVEL = 2;
function normalizeLegacyNsfwLevel(value) {
  if (value === LEGACY_EXPLICIT_NSFW_LEVEL) return GuildNSFWLevel.AGE_RESTRICTED;
  if (value === LEGACY_DEDICATED_SAFE_NSFW_LEVEL) return GuildNSFWLevel.SAFE;
  return value;
}
var ContentWarningLevel = {
  INHERIT: 0,
  CONTENT_WARNING: 1
};
var CONTENT_WARNING_TEXT_MAX_LENGTH = 200;
var MAX_SELF_ASSIGNABLE_ROLE_SECTIONS = 10;
var MAX_SELF_ASSIGNABLE_ROLES_PER_SECTION = 25;
var SELF_ASSIGNABLE_ROLE_SECTION_CONTENT_MAX_LENGTH = 1e3;
var SELF_ASSIGNABLE_ROLE_DESCRIPTION_MAX_LENGTH = 100;
var ROLES_PAGE_MENTION_TOKEN = "<id:roles>";
var ROLES_PAGE_MENTION_PLAIN_TEXT = "#roles";
var SELF_ASSIGNABLE_ROLE_SECTION_AUDIT_KEYS = [
  "self_assignable_role_ids",
  "self_assignable_role_descriptions",
  "self_assignable_role_section_contents",
  "self_assignable_role_section_max_roles",
  "self_assignable_required_role_ids"
];
var GuildFeatures = {
  ANIMATED_ICON: "ANIMATED_ICON",
  ANIMATED_BANNER: "ANIMATED_BANNER",
  AUDIO_BITRATE_128_KBPS: "AUDIO_BITRATE_128_KBPS",
  AUDIO_BITRATE_256_KBPS: "AUDIO_BITRATE_256_KBPS",
  AUDIO_BITRATE_384_KBPS: "AUDIO_BITRATE_384_KBPS",
  BANNER: "BANNER",
  CLONE_EMOJI_DISABLED: "CLONE_EMOJI_DISABLED",
  CLONE_EMOJI_ENABLED: "CLONE_EMOJI_ENABLED",
  CLONE_STICKER_DISABLED: "CLONE_STICKER_DISABLED",
  CLONE_STICKER_ENABLED: "CLONE_STICKER_ENABLED",
  DETACHED_BANNER: "DETACHED_BANNER",
  INVITE_SPLASH: "INVITE_SPLASH",
  INVITES_DISABLED: "INVITES_DISABLED",
  RAID_DETECTED: "RAID_DETECTED",
  TEXT_CHANNEL_FLEXIBLE_NAMES: "TEXT_CHANNEL_FLEXIBLE_NAMES",
  HIDE_OWNER_CROWN: "HIDE_OWNER_CROWN",
  MORE_EMOJI: "MORE_EMOJI",
  MORE_STICKERS: "MORE_STICKERS",
  UNLIMITED_EMOJI: "UNLIMITED_EMOJI",
  UNLIMITED_STICKERS: "UNLIMITED_STICKERS",
  EXPRESSION_PURGE_ALLOWED: "EXPRESSION_PURGE_ALLOWED",
  VANITY_URL: "VANITY_URL",
  DISCOVERABLE: "DISCOVERABLE",
  PARTNERED: "PARTNERED",
  VERIFIED: "VERIFIED",
  VIP_VOICE: "VIP_VOICE",
  VOICE_E2EE: "VOICE_E2EE",
  UNAVAILABLE_FOR_EVERYONE: "UNAVAILABLE_FOR_EVERYONE",
  UNAVAILABLE_FOR_EVERYONE_BUT_STAFF: "UNAVAILABLE_FOR_EVERYONE_BUT_STAFF",
  UNAVAILABLE_HIDDEN: "UNAVAILABLE_HIDDEN",
  VISIONARY: "VISIONARY",
  LARGE_GUILD_OVERRIDE: "LARGE_GUILD_OVERRIDE",
  VERY_LARGE_GUILD: "VERY_LARGE_GUILD",
  ANNOUNCEMENT_CHANNELS_DISABLED: "ANNOUNCEMENT_CHANNELS_DISABLED",
  VISITS_ENABLED: "VISITS_ENABLED",
  MEMBER_DMS_DISABLED: "MEMBER_DMS_DISABLED",
  PLANNED_JOIN_WAVES: "PLANNED_JOIN_WAVES",
  STAGE_CHANNELS: "STAGE_CHANNELS",
  STAGE_CHANNELS_DISABLED: "STAGE_CHANNELS_DISABLED",
  SELF_ASSIGNABLE_ROLES: "SELF_ASSIGNABLE_ROLES",
  SELF_ASSIGNABLE_ROLES_ENABLED: "SELF_ASSIGNABLE_ROLES_ENABLED",
  POLLS: "POLLS"
};
function getMaxVoiceChannelBitrate(features) {
  if (features == null) {
    return VOICE_CHANNEL_BITRATE_MAX_STANDARD;
  }
  let maximum = VOICE_CHANNEL_BITRATE_MAX_STANDARD;
  for (const feature of features) {
    if (feature === GuildFeatures.AUDIO_BITRATE_384_KBPS) {
      maximum = Math.max(maximum, VOICE_CHANNEL_BITRATE_MAX_384_KBPS);
    } else if (feature === GuildFeatures.AUDIO_BITRATE_256_KBPS) {
      maximum = Math.max(maximum, VOICE_CHANNEL_BITRATE_MAX_256_KBPS);
    } else if (feature === GuildFeatures.AUDIO_BITRATE_128_KBPS) {
      maximum = Math.max(maximum, VOICE_CHANNEL_BITRATE_MAX_128_KBPS);
    }
  }
  return maximum;
}
function clampVoiceChannelBitrate(bitrate, features) {
  return Math.min(Math.max(bitrate, VOICE_CHANNEL_BITRATE_MIN), getMaxVoiceChannelBitrate(features));
}
function resolveVoiceChannelBitrate(bitrate, features) {
  if (typeof bitrate !== "number" || !Number.isFinite(bitrate) || bitrate <= 0) {
    return VOICE_CHANNEL_BITRATE_DEFAULT;
  }
  return clampVoiceChannelBitrate(Math.round(bitrate), features);
}
var JoinSourceTypes = {
  CREATOR: 0,
  INSTANT_INVITE: 1,
  VANITY_URL: 2,
  BOT_INVITE: 3,
  ADMIN_FORCE_ADD: 4,
  DISCOVERY: 6
};
var GUILD_MEMBERS_REINDEX_AFTER_TIMESTAMP = 1779557400;

// ../packages/schema/src/primitives/UserSettingsValidators.ts
var GuildFolderIconSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      [GuildFolderIcons.FOLDER, "FOLDER", "Classic folder icon"],
      [GuildFolderIcons.STAR, "STAR", "Star icon"],
      [GuildFolderIcons.HEART, "HEART", "Heart icon"],
      [GuildFolderIcons.BOOKMARK, "BOOKMARK", "Bookmark icon"],
      [GuildFolderIcons.GAME_CONTROLLER, "GAME_CONTROLLER", "Game controller icon"],
      [GuildFolderIcons.SHIELD, "SHIELD", "Shield icon"],
      [GuildFolderIcons.MUSIC_NOTE, "MUSIC_NOTE", "Music note icon"]
    ],
    "Guild folder icon"
  ),
  "GuildFolderIconType"
);
var StickerAnimationOptionsSchema = createInt32EnumType(
  [
    [StickerAnimationOptions.ALWAYS_ANIMATE, "ALWAYS_ANIMATE", StickerAnimationOptionsDescriptions.ALWAYS_ANIMATE],
    [
      StickerAnimationOptions.ANIMATE_ON_INTERACTION,
      "ANIMATE_ON_INTERACTION",
      StickerAnimationOptionsDescriptions.ANIMATE_ON_INTERACTION
    ],
    [StickerAnimationOptions.NEVER_ANIMATE, "NEVER_ANIMATE", StickerAnimationOptionsDescriptions.NEVER_ANIMATE]
  ],
  "Sticker animation preference",
  "StickerAnimationOptions"
);
var RenderSpoilersSchema = createInt32EnumType(
  [
    [RenderSpoilers.ALWAYS, "ALWAYS", RenderSpoilersDescriptions.ALWAYS],
    [RenderSpoilers.ON_CLICK, "ON_CLICK", RenderSpoilersDescriptions.ON_CLICK],
    [RenderSpoilers.IF_MODERATOR, "IF_MODERATOR", RenderSpoilersDescriptions.IF_MODERATOR]
  ],
  "Spoiler rendering preference",
  "RenderSpoilers"
);
var TimeFormatTypesSchema = createInt32EnumType(
  [
    [TimeFormatTypes.AUTO, "AUTO", TimeFormatTypesDescriptions.AUTO],
    [TimeFormatTypes.TWELVE_HOUR, "TWELVE_HOUR", TimeFormatTypesDescriptions.TWELVE_HOUR],
    [TimeFormatTypes.TWENTY_FOUR_HOUR, "TWENTY_FOUR_HOUR", TimeFormatTypesDescriptions.TWENTY_FOUR_HOUR]
  ],
  "Time format preference",
  "TimeFormatTypes"
);
var TimestampFormatTypesSchema = createInt32EnumType(
  [
    [TimestampFormatTypes.AUTO, "AUTO", TimestampFormatTypesDescriptions.AUTO],
    [TimestampFormatTypes.ISO_8601, "ISO_8601", TimestampFormatTypesDescriptions.ISO_8601],
    [TimestampFormatTypes.DAY_MONTH_YEAR, "DAY_MONTH_YEAR", TimestampFormatTypesDescriptions.DAY_MONTH_YEAR],
    [TimestampFormatTypes.MONTH_DAY_YEAR, "MONTH_DAY_YEAR", TimestampFormatTypesDescriptions.MONTH_DAY_YEAR]
  ],
  "Timestamp format preference",
  "TimestampFormatTypes"
);
var UserNotificationSettingsSchema = createInt32EnumType(
  [
    [UserNotificationSettings.ALL_MESSAGES, "ALL_MESSAGES", UserNotificationSettingsDescriptions.ALL_MESSAGES],
    [UserNotificationSettings.ONLY_MENTIONS, "ONLY_MENTIONS", UserNotificationSettingsDescriptions.ONLY_MENTIONS],
    [UserNotificationSettings.NO_MESSAGES, "NO_MESSAGES", UserNotificationSettingsDescriptions.NO_MESSAGES],
    [UserNotificationSettings.INHERIT, "INHERIT", UserNotificationSettingsDescriptions.INHERIT]
  ],
  "Notification level preference",
  "UserNotificationSettings"
);
var RelationshipTypesSchema = createInt32EnumType(
  [
    [RelationshipTypes.FRIEND, "FRIEND", RelationshipTypesDescriptions.FRIEND],
    [RelationshipTypes.BLOCKED, "BLOCKED", RelationshipTypesDescriptions.BLOCKED],
    [RelationshipTypes.INCOMING_REQUEST, "INCOMING_REQUEST", RelationshipTypesDescriptions.INCOMING_REQUEST],
    [RelationshipTypes.OUTGOING_REQUEST, "OUTGOING_REQUEST", RelationshipTypesDescriptions.OUTGOING_REQUEST]
  ],
  "Relationship type",
  "RelationshipTypes"
);
var UserPremiumTypesSchema = createInt32EnumType(
  [
    [UserPremiumTypes.NONE, "NONE", UserPremiumTypesDescriptions.NONE],
    [UserPremiumTypes.SUBSCRIPTION, "SUBSCRIPTION", UserPremiumTypesDescriptions.SUBSCRIPTION],
    [UserPremiumTypes.LIFETIME, "LIFETIME", UserPremiumTypesDescriptions.LIFETIME]
  ],
  "Premium subscription type",
  "UserPremiumTypes"
);
var UserAuthenticatorTypesSchema = createInt32EnumType(
  [
    [UserAuthenticatorTypes.TOTP, "TOTP", UserAuthenticatorTypesDescriptions.TOTP],
    [UserAuthenticatorTypes.WEBAUTHN, "WEBAUTHN", UserAuthenticatorTypesDescriptions.WEBAUTHN]
  ],
  "Authenticator type",
  "UserAuthenticatorTypes"
);
var SensitiveMediaFilterLevelSchema = createInt32EnumType(
  [
    [SensitiveMediaFilterLevel.SHOW, "SHOW", SensitiveMediaFilterLevelDescriptions.SHOW],
    [SensitiveMediaFilterLevel.BLUR, "BLUR", SensitiveMediaFilterLevelDescriptions.BLUR],
    [SensitiveMediaFilterLevel.BLOCK, "BLOCK", SensitiveMediaFilterLevelDescriptions.BLOCK]
  ],
  "Sensitive media filter level",
  "SensitiveMediaFilterLevel"
);
var SensitiveMediaGuildFilterLevelSchema = createInt32EnumType(
  [
    [SensitiveMediaFilterLevel.SHOW, "SHOW", SensitiveMediaFilterLevelDescriptions.SHOW],
    [SensitiveMediaFilterLevel.BLUR, "BLUR", SensitiveMediaFilterLevelDescriptions.BLUR]
  ],
  "Sensitive media filter level for community channels",
  "SensitiveMediaGuildFilterLevel"
);
var MentionReplyPreferencesSchema = createInt32EnumType(
  [
    [MentionReplyPreferences.NO_PREFERENCE, "NO_PREFERENCE", MentionReplyPreferencesDescriptions.NO_PREFERENCE],
    [MentionReplyPreferences.PREFER_MENTION, "PREFER_MENTION", MentionReplyPreferencesDescriptions.PREFER_MENTION],
    [
      MentionReplyPreferences.PREFER_NO_MENTION,
      "PREFER_NO_MENTION",
      MentionReplyPreferencesDescriptions.PREFER_NO_MENTION
    ]
  ],
  "Reply mention preference",
  "MentionReplyPreferences"
);
var ProfilePrivacyLevelSchema = createInt32EnumType(
  [
    [ProfilePrivacyLevels.ALL_GUILDS, "ALL_GUILDS", ProfilePrivacyLevelsDescriptions.ALL_GUILDS],
    [ProfilePrivacyLevels.SMALL_GUILDS_ONLY, "SMALL_GUILDS_ONLY", ProfilePrivacyLevelsDescriptions.SMALL_GUILDS_ONLY],
    [ProfilePrivacyLevels.FRIENDS_ONLY, "FRIENDS_ONLY", ProfilePrivacyLevelsDescriptions.FRIENDS_ONLY]
  ],
  "Profile privacy visibility level",
  "ProfilePrivacyLevel"
);

// ../packages/schema/src/domains/guild/GuildMemberSchemas.ts
import { z as z11 } from "zod";
var GuildMemberResponse = z11.object({
  user: z11.lazy(() => UserPartialResponse).describe("The user this guild member represents"),
  nick: z11.string().nullish().describe("The nickname of the member in this guild"),
  avatar: z11.string().nullish().describe("The hash of the member guild-specific avatar"),
  banner: z11.string().nullish().describe("The hash of the member guild-specific banner"),
  accent_color: Int32Type.nullish().describe("The accent colour of the member guild profile as an integer"),
  roles: z11.array(z11.string()).max(250).describe("Array of role IDs the member has"),
  joined_at: z11.iso.datetime().describe("ISO8601 timestamp of when the user joined the guild"),
  mute: z11.boolean().describe("Whether the member is muted in voice channels"),
  deaf: z11.boolean().describe("Whether the member is deafened in voice channels"),
  communication_disabled_until: z11.iso.datetime().nullish().describe("ISO8601 timestamp until which the member is timed out"),
  profile_flags: createBitflagInt32Type(
    GuildMemberProfileFlags,
    GuildMemberProfileFlagsDescriptions,
    "Member profile flags",
    "GuildMemberProfileFlags"
  ).nullish(),
  mention_flags: withFieldDescription(
    MentionReplyPreferencesSchema,
    "Per-guild reply mention preference override; NO_PREFERENCE means inherit the user-level mention_flags."
  ).nullish()
});
var GuildBanResponse = z11.object({
  user: z11.lazy(() => UserPartialResponse).describe("The banned user"),
  reason: z11.string().nullish().describe("The reason for the ban"),
  moderator_id: SnowflakeStringType.describe("The ID of the moderator who issued the ban"),
  banned_at: z11.iso.datetime().describe("ISO8601 timestamp of when the ban was issued"),
  expires_at: z11.iso.datetime().nullish().describe("ISO8601 timestamp of when the ban expires (null if permanent)")
});
var GuildMemberListResponse = z11.array(GuildMemberResponse);
var GuildBanListResponse = z11.array(GuildBanResponse);

// ../packages/constants/src/ChannelConstants.ts
var ChannelTypes = {
  GUILD_TEXT: 0,
  DM: 1,
  GUILD_VOICE: 2,
  GROUP_DM: 3,
  GUILD_CATEGORY: 4,
  GUILD_ANNOUNCEMENT: 5,
  ANNOUNCEMENT_THREAD: 10,
  PUBLIC_THREAD: 11,
  PRIVATE_THREAD: 12,
  GUILD_STAGE_VOICE: 13,
  GUILD_FORUM: 15,
  GUILD_MEDIA: 16,
  GUILD_LINK: 998,
  DM_PERSONAL_NOTES: 999
};
var GUILD_TEXT_BASED_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ChannelTypes.GUILD_TEXT,
  ChannelTypes.GUILD_VOICE,
  ChannelTypes.GUILD_ANNOUNCEMENT,
  ChannelTypes.GUILD_STAGE_VOICE
]);
var GUILD_VOICE_LIKE_CHANNEL_TYPES = /* @__PURE__ */ new Set([ChannelTypes.GUILD_VOICE, ChannelTypes.GUILD_STAGE_VOICE]);
function isGuildVoiceLikeChannelType(type) {
  return GUILD_VOICE_LIKE_CHANNEL_TYPES.has(type);
}
var TEXT_BASED_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ...GUILD_TEXT_BASED_CHANNEL_TYPES,
  ChannelTypes.DM,
  ChannelTypes.DM_PERSONAL_NOTES,
  ChannelTypes.GROUP_DM
]);
var ANNOUNCEMENT_CONVERTIBLE_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ChannelTypes.GUILD_TEXT,
  ChannelTypes.GUILD_ANNOUNCEMENT
]);
var CHANNEL_FOLLOW_TARGET_TYPES = /* @__PURE__ */ new Set([ChannelTypes.GUILD_TEXT]);
var WebhookTypes = {
  INCOMING: 1,
  CHANNEL_FOLLOWER: 2
};
var AUTOMATIC_VOICE_REGION_ID = "automatic";
var ChannelOverwriteTypes = {
  ROLE: 0,
  MEMBER: 1
};
var ChannelOverwriteTypesDescriptions = {
  ROLE: "Overwrite applies to a role",
  MEMBER: "Overwrite applies to a member"
};
var InviteTypes = {
  GUILD: 0,
  GROUP_DM: 1
};
var MessageTypes = {
  DEFAULT: 0,
  RECIPIENT_ADD: 1,
  RECIPIENT_REMOVE: 2,
  CALL: 3,
  CHANNEL_NAME_CHANGE: 4,
  CHANNEL_ICON_CHANGE: 5,
  CHANNEL_PINNED_MESSAGE: 6,
  USER_JOIN: 7,
  CHANNEL_FOLLOW_ADD: 12,
  THREAD_CREATED: 18,
  REPLY: 19,
  THREAD_STARTER_MESSAGE: 21,
  STAGE_START: 27,
  STAGE_END: 28,
  STAGE_SPEAKER: 29,
  STAGE_RAISE_HAND: 30,
  STAGE_TOPIC: 31,
  POLL_RESULT: 46,
  CLIENT_SYSTEM: 99
};
var MESSAGE_TYPE_DELETABLE = {
  [MessageTypes.DEFAULT]: true,
  [MessageTypes.REPLY]: true,
  [MessageTypes.CHANNEL_PINNED_MESSAGE]: true,
  [MessageTypes.USER_JOIN]: true,
  [MessageTypes.CHANNEL_FOLLOW_ADD]: true,
  [MessageTypes.THREAD_CREATED]: true,
  [MessageTypes.THREAD_STARTER_MESSAGE]: false,
  [MessageTypes.RECIPIENT_ADD]: false,
  [MessageTypes.RECIPIENT_REMOVE]: false,
  [MessageTypes.CALL]: false,
  [MessageTypes.CHANNEL_NAME_CHANGE]: false,
  [MessageTypes.CHANNEL_ICON_CHANGE]: false,
  [MessageTypes.STAGE_START]: true,
  [MessageTypes.STAGE_END]: true,
  [MessageTypes.STAGE_SPEAKER]: true,
  [MessageTypes.STAGE_RAISE_HAND]: true,
  [MessageTypes.STAGE_TOPIC]: true,
  [MessageTypes.POLL_RESULT]: true,
  [MessageTypes.CLIENT_SYSTEM]: false
};
function isMessageTypeDeletable(type) {
  return type in MESSAGE_TYPE_DELETABLE ? MESSAGE_TYPE_DELETABLE[type] : false;
}
var MessageReferenceTypes = {
  DEFAULT: 0,
  FORWARD: 1
};
var MessageReferenceTypesDescriptions = {
  DEFAULT: "Default reference (reply)",
  FORWARD: "Forwarded message reference"
};
var AllowedMentionParseTypes = {
  USERS: "users",
  ROLES: "roles",
  EVERYONE: "everyone"
};
var AllowedMentionParseTypesDescriptions = {
  USERS: "Parse user mentions from the message content",
  ROLES: "Parse role mentions from the message content",
  EVERYONE: "Parse @everyone and @here mentions from the message content"
};
var MessageFlags = {
  CROSSPOSTED: 1 << 0,
  IS_CROSSPOST: 1 << 1,
  SUPPRESS_EMBEDS: 1 << 2,
  SOURCE_MESSAGE_DELETED: 1 << 3,
  SUPPRESS_NOTIFICATIONS: 1 << 12,
  VOICE_MESSAGE: 1 << 13,
  STAGE_ENDED_AUTOMATICALLY: 1 << 24
};
var MessageFlagsDescriptions = {
  CROSSPOSTED: "This message has been published to channels that follow this announcement channel",
  IS_CROSSPOST: "This message was delivered from an announcement channel this channel follows",
  SUPPRESS_EMBEDS: "Do not include embeds when serialising this message",
  SOURCE_MESSAGE_DELETED: "The published message this copy came from has been deleted",
  SUPPRESS_NOTIFICATIONS: "This message will not trigger push or desktop notifications",
  VOICE_MESSAGE: "This message is a voice message",
  STAGE_ENDED_AUTOMATICALLY: "This stage end message is for a stage that ended on its own"
};
var SENDABLE_MESSAGE_FLAGS = MessageFlags.SUPPRESS_EMBEDS | MessageFlags.SUPPRESS_NOTIFICATIONS | MessageFlags.VOICE_MESSAGE;
var MessageAttachmentFlags = {
  IS_SPOILER: 1 << 3,
  CONTAINS_EXPLICIT_MEDIA: 1 << 4,
  IS_ANIMATED: 1 << 5
};
var MessageAttachmentFlagsDescriptions = {
  IS_SPOILER: "Attachment is marked as a spoiler",
  CONTAINS_EXPLICIT_MEDIA: "Attachment contains explicit media content",
  IS_ANIMATED: "Attachment is animated"
};
var EmbedMediaFlags = {
  CONTAINS_EXPLICIT_MEDIA: 1 << 4,
  IS_ANIMATED: 1 << 5
};
var EmbedMediaFlagsDescriptions = {
  CONTAINS_EXPLICIT_MEDIA: "Embed media contains explicit content",
  IS_ANIMATED: "Embed media is animated"
};
var MessageEmbedTypes = {
  RICH: "rich",
  ARTICLE: "article",
  LINK: "link",
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
  GIFV: "gifv",
  BLUESKY: "bluesky"
};
var Permissions = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_AUDIT_LOG: 1n << 7n,
  PRIORITY_SPEAKER: 1n << 8n,
  STREAM: 1n << 9n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  SEND_TTS_MESSAGES: 1n << 12n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  USE_EXTERNAL_EMOJIS: 1n << 18n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  USE_VAD: 1n << 25n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  MANAGE_EXPRESSIONS: 1n << 30n,
  REQUEST_TO_SPEAK: 1n << 32n,
  USE_EXTERNAL_STICKERS: 1n << 37n,
  MODERATE_MEMBERS: 1n << 40n,
  CREATE_EXPRESSIONS: 1n << 43n,
  SEND_POLLS: 1n << 49n,
  PIN_MESSAGES: 1n << 51n,
  BYPASS_SLOWMODE: 1n << 52n,
  UPDATE_RTC_REGION: 1n << 53n,
  VIEW_CHANNEL_MEMBERS: 1n << 54n,
  MODERATE_STAGE: 1n << 55n,
  SEE_VOTES_ON_ANONYMOUS_POLLS: 1n << 56n
};
var PermissionsDescriptions = {
  CREATE_INSTANT_INVITE: "Allows creation of instant invites",
  KICK_MEMBERS: "Allows kicking members from the guild",
  BAN_MEMBERS: "Allows banning members from the guild",
  ADMINISTRATOR: "Grants all permissions and bypasses channel permission overwrites",
  MANAGE_CHANNELS: "Allows management, editing, and deletion of channels",
  MANAGE_GUILD: "Allows management and editing of the guild",
  ADD_REACTIONS: "Allows adding reactions to messages",
  VIEW_AUDIT_LOG: "Allows viewing of the audit log",
  PRIORITY_SPEAKER: "Allows using priority speaker in a voice channel",
  STREAM: "Allows the user to go live",
  VIEW_CHANNEL: "Allows viewing a channel",
  SEND_MESSAGES: "Allows sending messages in a channel",
  SEND_TTS_MESSAGES: "Allows sending text-to-speech messages",
  MANAGE_MESSAGES: "Allows for deleting and pinning messages",
  EMBED_LINKS: "Links sent will have an embed automatically",
  ATTACH_FILES: "Allows uploading files",
  READ_MESSAGE_HISTORY: "Allows reading message history",
  MENTION_EVERYONE: "Allows using @everyone and @here mentions",
  USE_EXTERNAL_EMOJIS: "Allows using emojis from other guilds",
  CONNECT: "Allows connecting to a voice channel",
  SPEAK: "Allows speaking in a voice channel",
  MUTE_MEMBERS: "Allows muting members in voice channels",
  DEAFEN_MEMBERS: "Allows deafening members in voice channels",
  MOVE_MEMBERS: "Allows moving members between voice channels",
  USE_VAD: "Allows using voice activity detection",
  CHANGE_NICKNAME: "Allows changing own nickname",
  MANAGE_NICKNAMES: "Allows changing other members nicknames",
  MANAGE_ROLES: "Allows management and editing of roles",
  MANAGE_WEBHOOKS: "Allows management and editing of webhooks",
  MANAGE_EXPRESSIONS: "Allows management of guild expressions",
  REQUEST_TO_SPEAK: "Allows requesting to speak in stage channels",
  USE_EXTERNAL_STICKERS: "Allows using stickers from other guilds",
  MODERATE_MEMBERS: "Allows timing out users",
  CREATE_EXPRESSIONS: "Allows creating guild expressions",
  SEND_POLLS: "Allows sending polls",
  PIN_MESSAGES: "Allows pinning messages",
  BYPASS_SLOWMODE: "Allows bypassing slowmode",
  UPDATE_RTC_REGION: "Allows updating the voice region",
  VIEW_CHANNEL_MEMBERS: "Allows viewing the member list in a channel",
  MODERATE_STAGE: "Allows inviting speakers, moving speakers to the audience, and starting, editing and ending stages",
  SEE_VOTES_ON_ANONYMOUS_POLLS: "Allows seeing votes on anonymous polls"
};
var ALL_PERMISSIONS = Object.values(Permissions).reduce((acc, p) => acc | p, 0n);
var DEFAULT_PERMISSIONS = Permissions.CREATE_INSTANT_INVITE | Permissions.ADD_REACTIONS | Permissions.STREAM | Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.EMBED_LINKS | Permissions.ATTACH_FILES | Permissions.READ_MESSAGE_HISTORY | Permissions.USE_EXTERNAL_EMOJIS | Permissions.CONNECT | Permissions.SPEAK | Permissions.USE_VAD | Permissions.REQUEST_TO_SPEAK | Permissions.CHANGE_NICKNAME | Permissions.USE_EXTERNAL_STICKERS | Permissions.SEND_POLLS | Permissions.VIEW_CHANNEL_MEMBERS;
var ElevatedPermissions = Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS | Permissions.ADMINISTRATOR | Permissions.MANAGE_CHANNELS | Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES | Permissions.MANAGE_MESSAGES | Permissions.MANAGE_WEBHOOKS | Permissions.MANAGE_EXPRESSIONS | Permissions.MODERATE_MEMBERS | Permissions.SEE_VOTES_ON_ANONYMOUS_POLLS;
var CHANNEL_REINDEX_AFTER_TIMESTAMP = 1779557400;

// ../packages/constants/src/ThreadConstants.ts
var THREAD_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ChannelTypes.ANNOUNCEMENT_THREAD,
  ChannelTypes.PUBLIC_THREAD,
  ChannelTypes.PRIVATE_THREAD
]);
var PUBLIC_THREAD_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ChannelTypes.ANNOUNCEMENT_THREAD,
  ChannelTypes.PUBLIC_THREAD
]);
var THREAD_ONLY_CHANNEL_TYPES = /* @__PURE__ */ new Set([ChannelTypes.GUILD_FORUM, ChannelTypes.GUILD_MEDIA]);
var TEXT_THREAD_PARENT_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ChannelTypes.GUILD_TEXT,
  ChannelTypes.GUILD_ANNOUNCEMENT
]);
var THREAD_PARENT_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ...TEXT_THREAD_PARENT_CHANNEL_TYPES,
  ...THREAD_ONLY_CHANNEL_TYPES
]);
var WEBHOOK_CHANNEL_TYPES = /* @__PURE__ */ new Set([...GUILD_TEXT_BASED_CHANNEL_TYPES, ...THREAD_ONLY_CHANNEL_TYPES]);
var THREAD_FEATURE_CHANNEL_TYPES = /* @__PURE__ */ new Set([...THREAD_CHANNEL_TYPES, ...THREAD_ONLY_CHANNEL_TYPES]);
function publicThreadTypeFor(parentType) {
  return parentType === ChannelTypes.GUILD_ANNOUNCEMENT ? ChannelTypes.ANNOUNCEMENT_THREAD : ChannelTypes.PUBLIC_THREAD;
}
function resolveTextThreadType(parentType, requestedType) {
  if (parentType === ChannelTypes.GUILD_ANNOUNCEMENT) {
    return PUBLIC_THREAD_CHANNEL_TYPES.has(requestedType) ? ChannelTypes.ANNOUNCEMENT_THREAD : null;
  }
  if (parentType !== ChannelTypes.GUILD_TEXT || requestedType === ChannelTypes.ANNOUNCEMENT_THREAD) return null;
  return THREAD_CHANNEL_TYPES.has(requestedType) ? requestedType : null;
}
var ServerMessageFlags = {
  HAS_THREAD: 1 << 5,
  FAILED_TO_MENTION_SOME_ROLES_IN_THREAD: 1 << 8
};
var THREAD_MESSAGE_FLAG_MASK = ServerMessageFlags.HAS_THREAD | ServerMessageFlags.FAILED_TO_MENTION_SOME_ROLES_IN_THREAD;
var ChannelFlags = {
  PINNED: 1 << 1,
  REQUIRE_TAG: 1 << 4,
  HIDE_MEDIA_DOWNLOAD_OPTIONS: 1 << 15
};
function settableChannelFlags(type, parentType) {
  switch (type) {
    case ChannelTypes.PUBLIC_THREAD:
      return parentType != null && THREAD_ONLY_CHANNEL_TYPES.has(parentType) ? ChannelFlags.PINNED : 0;
    case ChannelTypes.GUILD_FORUM:
      return ChannelFlags.REQUIRE_TAG;
    case ChannelTypes.GUILD_MEDIA:
      return ChannelFlags.REQUIRE_TAG | ChannelFlags.HIDE_MEDIA_DOWNLOAD_OPTIONS;
    default:
      return 0;
  }
}
var ThreadMemberFlags = {
  HAS_INTERACTED: 1 << 0,
  ALL_MESSAGES: 1 << 1,
  ONLY_MENTIONS: 1 << 2,
  NO_MESSAGES: 1 << 3
};
var THREAD_MEMBER_NOTIFICATION_FLAG_MASK = ThreadMemberFlags.ALL_MESSAGES | ThreadMemberFlags.ONLY_MENTIONS | ThreadMemberFlags.NO_MESSAGES;
function isValidThreadMemberSettingsFlags(flags) {
  if (!Number.isInteger(flags) || flags < 0 || flags > THREAD_MEMBER_NOTIFICATION_FLAG_MASK) return false;
  if ((flags & ~THREAD_MEMBER_NOTIFICATION_FLAG_MASK) !== 0) return false;
  const notify = flags & THREAD_MEMBER_NOTIFICATION_FLAG_MASK;
  return (notify & notify - 1) === 0;
}
var ReadStateFlags = {
  IS_GUILD_CHANNEL: 1 << 0,
  IS_THREAD: 1 << 1
};
var ChannelOverrideFlags = {
  NEW_FORUM_THREADS_OFF: 1 << 13,
  NEW_FORUM_THREADS_ON: 1 << 14
};
var CHANNEL_OVERRIDE_FLAG_MASK = ChannelOverrideFlags.NEW_FORUM_THREADS_OFF | ChannelOverrideFlags.NEW_FORUM_THREADS_ON;
var ForumLayoutTypes = {
  DEFAULT: 0,
  LIST: 1,
  GRID: 2
};
var ForumSortOrderTypes = {
  LATEST_ACTIVITY: 0,
  CREATION_TIME: 1
};
var ForumTagSettings = {
  MATCH_SOME: "match_some",
  MATCH_ALL: "match_all"
};
var THREAD_AUTO_ARCHIVE_DURATIONS = [60, 1440, 4320, 10080];
var DEFAULT_THREAD_AUTO_ARCHIVE_DURATION = 4320;
var THREAD_NAME_MIN_LENGTH = 1;
var THREAD_NAME_MAX_LENGTH = 100;
var FORUM_TOPIC_MAX_LENGTH = 4096;
var MAX_FORUM_TAGS_PER_CHANNEL = 20;
var FORUM_TAG_NAME_MAX_LENGTH = 50;
var MAX_APPLIED_TAGS_PER_THREAD = 5;
var MAX_THREAD_MEMBERS = 1e3;
var THREAD_MEMBER_COUNT_DISPLAY_CAP = 50;
var THREAD_MEMBER_IDS_PREVIEW_SIZE = 8;
var MAX_ACTIVE_THREADS_PER_GUILD = 1e3;
var MAX_PINNED_THREADS_PER_FORUM = 1;
var MAX_ROLE_MENTION_THREAD_ADDS = 250;
var THREAD_ARCHIVED_LIST_MIN_LIMIT = 2;
var THREAD_ARCHIVED_LIST_MAX_LIMIT = 100;
var THREAD_ARCHIVED_LIST_DEFAULT_LIMIT = 50;
var THREAD_SEARCH_MIN_LIMIT = 1;
var THREAD_SEARCH_MAX_LIMIT = 25;
var THREAD_SEARCH_MAX_OFFSET = 9975;
var THREAD_SEARCH_NAME_MAX_LENGTH = 100;
var THREAD_SEARCH_MAX_TAGS = 20;
var POST_DATA_MAX_IDS = 100;
var FORUM_UNREADS_MAX_THREADS = 40;
var FORUM_UNREAD_COUNT_CAP = 25;
var MAX_THREAD_ARCHIVES_PER_SWEEP_TICK = 200;
var THREAD_SCOPE_MAX = 5e3;
var SEARCH_INDEX_ENQUEUE_MAX = 50;
var THREAD_RATE_LIMIT_PER_USER_MAX = 21600;

// ../packages/schema/src/domains/channel/ThreadSchemas.ts
import { z as z12 } from "zod";
var ThreadMuteConfig = z12.object({
  end_time: z12.string().nullable().describe("ISO8601 timestamp of when the mute expires"),
  selected_time_window: Int32Type.describe("The selected mute duration in seconds")
}).nullable();
var ThreadMetadataResponse = z12.object({
  archived: z12.boolean().describe("Whether the thread is archived"),
  auto_archive_duration: Int32Type.describe(
    "Minutes of inactivity before the thread stops showing in the channel list"
  ),
  archive_timestamp: z12.iso.datetime().describe("When the archive status of the thread last changed"),
  locked: z12.boolean().describe("Whether only moderators can interact with the thread"),
  invitable: z12.boolean().optional().describe("Whether non-moderators can add other non-moderators (private threads)"),
  create_timestamp: z12.iso.datetime().describe("When the thread was created")
});
var ThreadMemberResponse = z12.object({
  id: SnowflakeStringType.optional().describe("The ID of the thread"),
  user_id: SnowflakeStringType.optional().describe("The ID of the user"),
  join_timestamp: z12.iso.datetime().describe("When the user last joined the thread"),
  flags: Int32Type.describe("Thread member flags"),
  muted: z12.boolean().optional().describe("Whether the user has muted the thread (current user only)"),
  mute_config: ThreadMuteConfig.optional().describe("The mute configuration for the thread (current user only)"),
  member: GuildMemberResponse.optional().describe("The guild member object for the user")
});
var ForumTagResponse = z12.object({
  id: SnowflakeStringType.describe("The ID of the tag"),
  name: z12.string().max(FORUM_TAG_NAME_MAX_LENGTH).describe("The name of the tag"),
  moderated: z12.boolean().describe("Whether only moderators can add or remove this tag"),
  emoji_id: SnowflakeStringType.nullable().describe("The ID of a custom guild emoji"),
  emoji_name: z12.string().nullable().describe("The unicode character of the emoji")
});
var DefaultReactionEmojiResponse = z12.object({
  emoji_id: SnowflakeStringType.nullable().describe("The ID of a custom guild emoji"),
  emoji_name: z12.string().nullable().describe("The unicode character of the emoji")
});
var ThreadChannelFields = {
  flags: Int32Type.optional().describe("Channel flags"),
  thread_metadata: ThreadMetadataResponse.optional().describe("Thread-specific fields"),
  applied_tags: z12.array(SnowflakeStringType).max(MAX_APPLIED_TAGS_PER_THREAD).optional().describe("IDs of the tags applied to a forum or media post"),
  message_count: Int32Type.optional().describe("Messages in the thread, excluding the starter and deleted messages"),
  total_message_sent: Int32Type.optional().describe("Messages ever sent in the thread, never decremented"),
  member_count: Int32Type.optional().describe("Approximate number of thread members, capped at 50"),
  member_ids_preview: z12.array(SnowflakeStringType).max(THREAD_MEMBER_IDS_PREVIEW_SIZE).optional().describe("IDs of the most recently joined members of a forum or media post, newest first"),
  member: ThreadMemberResponse.optional().describe("The thread member object for the current user")
};
var ThreadParentChannelFields = {
  flags: Int32Type.optional().describe("Channel flags"),
  default_auto_archive_duration: Int32Type.nullish().describe("Default auto archive duration for new threads"),
  default_thread_rate_limit_per_user: Int32Type.optional().describe("Slowmode copied onto new threads"),
  available_tags: z12.array(ForumTagResponse).max(MAX_FORUM_TAGS_PER_CHANNEL).optional().describe("Tags that can be applied to posts"),
  default_reaction_emoji: DefaultReactionEmojiResponse.nullish().describe("Default reaction for posts"),
  default_sort_order: Int32Type.nullish().describe("Default sort order for posts"),
  default_forum_layout: Int32Type.optional().describe("Default layout for forum posts"),
  default_tag_setting: z12.enum(["match_some", "match_all"]).optional().describe("Default tag search setting")
};
var ThreadParentSettingsRpcResponse = z12.object({
  channel_id: SnowflakeStringType.describe("The ID of the parent channel"),
  ...ThreadParentChannelFields
});
var ThreadMemberRpcResponse = z12.object({
  id: SnowflakeStringType.describe("The ID of the thread"),
  user_id: SnowflakeStringType.describe("The ID of the user"),
  join_timestamp: z12.iso.datetime().describe("When the user last joined the thread"),
  flags: Int32Type.describe("Thread member flags"),
  muted: z12.boolean().optional().describe("Whether the user has muted the thread"),
  mute_config: ThreadMuteConfig.optional().describe("The mute configuration for the thread")
});

// ../packages/schema/src/primitives/ChannelValidators.ts
import { z as z13 } from "zod";
var ChannelTypeSchema = createInt32EnumType(
  [
    [ChannelTypes.GUILD_TEXT, "GUILD_TEXT", "A text channel within a guild"],
    [ChannelTypes.DM, "DM", "A direct message between users"],
    [ChannelTypes.GUILD_VOICE, "GUILD_VOICE", "A voice channel within a guild"],
    [ChannelTypes.GROUP_DM, "GROUP_DM", "A group direct message between users"],
    [ChannelTypes.GUILD_CATEGORY, "GUILD_CATEGORY", "A category that contains channels"],
    [
      ChannelTypes.GUILD_ANNOUNCEMENT,
      "GUILD_ANNOUNCEMENT",
      "A guild channel whose messages can be published to channels that follow it"
    ],
    [ChannelTypes.ANNOUNCEMENT_THREAD, "ANNOUNCEMENT_THREAD", "A public thread within an announcement channel"],
    [ChannelTypes.PUBLIC_THREAD, "PUBLIC_THREAD", "A public thread within a text, forum or media channel"],
    [ChannelTypes.PRIVATE_THREAD, "PRIVATE_THREAD", "A private thread within a text channel"],
    [ChannelTypes.GUILD_STAGE_VOICE, "GUILD_STAGE_VOICE", "A voice channel for hosting events with an audience"],
    [ChannelTypes.GUILD_FORUM, "GUILD_FORUM", "A channel that can only contain threads"],
    [ChannelTypes.GUILD_MEDIA, "GUILD_MEDIA", "A channel that can only contain threads in a gallery view"],
    [ChannelTypes.GUILD_LINK, "GUILD_LINK", "A link channel for external resources"],
    [ChannelTypes.DM_PERSONAL_NOTES, "DM_PERSONAL_NOTES", "Personal notes DM channel"]
  ],
  "The type of the channel",
  "ChannelType"
);
var ChannelOverwriteTypeSchema = withOpenApiType(
  createNamedLiteralUnion(
    [
      [ChannelOverwriteTypes.ROLE, "ROLE", ChannelOverwriteTypesDescriptions.ROLE],
      [ChannelOverwriteTypes.MEMBER, "MEMBER", ChannelOverwriteTypesDescriptions.MEMBER]
    ],
    "The type of entity the overwrite applies to"
  ),
  "ChannelOverwriteType"
);
var WHITESPACE_REGEX = /\s+/g;
var MULTIPLE_HYPHENS_REGEX = /-{2,}/g;
var VANITY_URL_REGEX = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
var DISALLOWED_CHARS = new Set(" !\"#$%&'()*+,/:;<=>?@[\\]^`{|}~");
function sanitizeChannelName(value) {
  if (value.length > MAX_STRING_PROCESSING_LENGTH) {
    throw new Error(ValidationErrorCodes.STRING_LENGTH_INVALID);
  }
  let s = normalizeString(value);
  s = stripInvisibles(s, { keepInnerJoinControls: true });
  s = normalizeWhitespace(s);
  return s;
}
var ChannelNameType = z13.string().transform((value, ctx) => {
  if (value.length > MAX_STRING_PROCESSING_LENGTH) {
    ctx.addIssue({
      code: "custom",
      message: ValidationErrorCodes.STRING_LENGTH_INVALID,
      params: { min: 1, max: 100 }
    });
    return z13.NEVER;
  }
  const normalized = normalizeString(value);
  return normalized.toLowerCase().replace(WHITESPACE_REGEX, "-").split("").filter((char) => !DISALLOWED_CHARS.has(char)).join("") || "-";
}).pipe(withStringLengthRangeValidation(z13.string(), 1, 100, ValidationErrorCodes.STRING_LENGTH_INVALID));
var GeneralChannelNameType = z13.string().superRefine((value, ctx) => {
  if (value.length > MAX_STRING_PROCESSING_LENGTH) {
    ctx.addIssue({
      code: "custom",
      message: ValidationErrorCodes.STRING_LENGTH_INVALID,
      params: { min: 1, max: 100 }
    });
    return z13.NEVER;
  }
}).transform((value) => {
  let sanitized = sanitizeChannelName(value);
  sanitized = sanitized.replace(WHITESPACE_REGEX, " ");
  return sanitized;
}).refine((v) => v.trim().length > 0, ValidationErrorCodes.NAME_EMPTY_AFTER_NORMALIZATION).pipe(withStringLengthRangeValidation(z13.string(), 1, 100, ValidationErrorCodes.STRING_LENGTH_INVALID));
var VanityURLCodeType = z13.string().overwrite((value) => {
  const normalized = normalizeString(value);
  return normalized.toLowerCase().replace(WHITESPACE_REGEX, "-").replace(MULTIPLE_HYPHENS_REGEX, "-");
}).refine((value) => VANITY_URL_REGEX.test(value), ValidationErrorCodes.VANITY_URL_INVALID_CHARACTERS).pipe(withStringLengthRangeValidation(z13.string(), 2, 32, ValidationErrorCodes.VANITY_URL_CODE_LENGTH_INVALID));
var AUDIT_LOG_REASON_MAX_LENGTH = 512;
var AuditLogReasonType = z13.string().nullable().optional().transform((value) => {
  if (!value || value.trim().length === 0) {
    return null;
  }
  const normalized = normalizeString(value);
  if (normalized.length < 1 || normalized.length > AUDIT_LOG_REASON_MAX_LENGTH) {
    return null;
  }
  return normalized;
});

// ../packages/constants/src/NotificationConstants.ts
var MessageNotifications = {
  NULL: -1,
  ALL_MESSAGES: 0,
  ONLY_MENTIONS: 1,
  NO_MESSAGES: 2,
  INHERIT: 3
};

// ../packages/schema/src/primitives/GuildValidators.ts
import { z as z14 } from "zod";
var RETIRED_GUILD_VERIFICATION_LEVEL = 4;
var GuildVerificationLevelSchema = createInt32EnumType(
  [
    [GuildVerificationLevel.NONE, "NONE", "Unrestricted"],
    [GuildVerificationLevel.LOW, "LOW", "Must have verified email"],
    [GuildVerificationLevel.MEDIUM, "MEDIUM", "Registered for more than 5 minutes"],
    [GuildVerificationLevel.HIGH, "HIGH", "Member of the server for more than 10 minutes"]
  ],
  "Required verification level for members",
  "GuildVerificationLevel"
);
var GuildVerificationLevelInputSchema = z14.preprocess(
  (value) => value === RETIRED_GUILD_VERIFICATION_LEVEL ? GuildVerificationLevel.HIGH : value,
  GuildVerificationLevelSchema
);
var GuildMFALevelSchema = createInt32EnumType(
  [
    [GuildMFALevel.NONE, "NONE", "Guild has no MFA requirement"],
    [GuildMFALevel.ELEVATED, "ELEVATED", "Guild requires 2FA for moderation actions"]
  ],
  "Required MFA level for moderation actions",
  "GuildMFALevel"
);
var GuildExplicitContentFilterSchema = createInt32EnumType(
  [
    [GuildExplicitContentFilterTypes.DISABLED, "DISABLED", "Media content will not be scanned"],
    [
      GuildExplicitContentFilterTypes.MEMBERS_WITHOUT_ROLES,
      "MEMBERS_WITHOUT_ROLES",
      "Media content from members without roles will be scanned"
    ],
    [GuildExplicitContentFilterTypes.ALL_MEMBERS, "ALL_MEMBERS", "Media content from all members will be scanned"]
  ],
  "Level of content filtering for explicit media",
  "GuildExplicitContentFilter"
);
var DefaultMessageNotificationsSchema = createInt32EnumType(
  [
    [MessageNotifications.ALL_MESSAGES, "ALL_MESSAGES", "Notify on all messages"],
    [MessageNotifications.ONLY_MENTIONS, "ONLY_MENTIONS", "Notify only on mentions"]
  ],
  "Default notification level for new members",
  "DefaultMessageNotifications"
);
var NSFWLevelSchema = createInt32EnumType(
  [
    [GuildNSFWLevel.SAFE, "SAFE", "Guild is safe for all ages"],
    [GuildNSFWLevel.AGE_RESTRICTED, "AGE_RESTRICTED", "Guild is marked 18+"]
  ],
  "The NSFW level of the guild",
  "NSFWLevel"
);
var ContentWarningLevelSchema = createInt32EnumType(
  [
    [ContentWarningLevel.INHERIT, "INHERIT", "No level set on this scope; channels and categories inherit from parent"],
    [ContentWarningLevel.CONTENT_WARNING, "CONTENT_WARNING", "Show a content warning before entering"]
  ],
  "The content warning level for a guild, category, or channel",
  "ContentWarningLevel"
);
var SplashCardAlignmentSchema = createNamedLiteralUnion(
  [
    [GuildSplashCardAlignment.CENTER, "CENTER", "Splash card is centred"],
    [GuildSplashCardAlignment.LEFT, "LEFT", "Splash card is aligned to the left"],
    [GuildSplashCardAlignment.RIGHT, "RIGHT", "Splash card is aligned to the right"]
  ],
  "Alignment of the guild splash card"
);
var JoinSourceTypeSchema = createInt32EnumType(
  [
    [JoinSourceTypes.CREATOR, "CREATOR", "Member created the guild"],
    [JoinSourceTypes.INSTANT_INVITE, "INSTANT_INVITE", "Member joined via an instant invite"],
    [JoinSourceTypes.VANITY_URL, "VANITY_URL", "Member joined via the vanity URL"],
    [JoinSourceTypes.BOT_INVITE, "BOT_INVITE", "Member was added via a bot invite"],
    [JoinSourceTypes.ADMIN_FORCE_ADD, "ADMIN_FORCE_ADD", "Member was force-added by a platform administrator"],
    [JoinSourceTypes.DISCOVERY, "DISCOVERY", "Member joined via guild discovery"]
  ],
  "How the member joined the guild",
  "JoinSourceType"
);

// ../packages/schema/src/primitives/PermissionValidators.ts
var PermissionStringType = withOpenApiType(
  createPermissionStringType(Permissions, PermissionsDescriptions, "Permission bitfield as string", "Permissions"),
  "Permissions"
);

// ../packages/schema/src/domains/channel/ChannelSchemas.ts
import { z as z15 } from "zod";
var ChannelOverwriteResponse = z15.object({
  id: SnowflakeStringType.describe("The unique identifier for the role or user this overwrite applies to"),
  type: ChannelOverwriteTypeSchema.describe("The type of entity the overwrite applies to"),
  allow: PermissionStringType.describe("The bitwise value of allowed permissions"),
  deny: PermissionStringType.describe("The bitwise value of denied permissions")
});
var RtcRegionResponse = z15.object({
  id: z15.string().describe("The unique identifier for this RTC region"),
  name: z15.string().describe("The display name of the RTC region"),
  emoji: z15.string().describe("The emoji associated with this RTC region")
});
var ChannelSlowmodeStateResponse = z15.object({
  rate_limit_per_user: Int32Type.describe("The configured slowmode interval in seconds (0 if disabled)"),
  retry_after_ms: Int32Type.describe(
    "Milliseconds the current user must wait before sending the next message (0 if allowed now)"
  ),
  next_send_allowed_at: z15.iso.datetime().nullable().describe("Absolute timestamp at which the current user is next allowed to send a message, or null if allowed now"),
  can_bypass: z15.boolean().describe("Whether the current user has permission to bypass slowmode")
});
var TypingCooldownResponse = z15.object({
  message_send_cooldown_ms: Int32Type.optional().describe("Milliseconds until slowmode lets the user send a message"),
  thread_create_cooldown_ms: Int32Type.optional().describe("Milliseconds until slowmode lets the user create a thread")
});
var CallEligibilityResponse = z15.object({
  ringable: z15.boolean().describe("Whether the current user can ring this call"),
  silent: z15.boolean().describe("Whether the call should be joined silently")
});
var ChannelResponse = z15.object({
  id: SnowflakeStringType.describe("The unique identifier (snowflake) for this channel"),
  guild_id: SnowflakeStringType.optional().describe("The ID of the guild this channel belongs to"),
  name: z15.string().nullish().describe("The name of the channel"),
  topic: z15.string().nullish().describe("The topic of the channel"),
  url: z15.url().nullish().describe("The URL associated with the channel"),
  icon: z15.string().nullish().describe("The icon hash of the channel (for group DMs)"),
  owner_id: SnowflakeStringType.nullish().describe("The ID of the owner of the channel (for group DMs)"),
  type: ChannelTypeSchema.describe("The type of the channel"),
  position: Int32Type.optional().describe("The sorting position of the channel"),
  parent_id: SnowflakeStringType.nullish().describe("The ID of the parent category for this channel"),
  bitrate: Int32Type.nullish().describe("The bitrate of the voice channel in bits per second"),
  user_limit: Int32Type.nullish().describe("The maximum number of users allowed in the voice channel"),
  voice_connection_limit: Int32Type.nullish().describe(
    "The maximum active voice connections allowed per user in the voice channel"
  ),
  rtc_region: z15.string().nullish().describe("The voice region ID for the voice channel"),
  rtc_p2p: z15.boolean().optional().describe("Whether calls in the voice channel connect participants directly instead of through a voice server"),
  last_message_id: SnowflakeStringType.nullish().describe("The ID of the last message sent in this channel"),
  last_pin_timestamp: z15.iso.datetime().nullish().describe("The ISO 8601 timestamp of when the last pinned message was pinned"),
  permission_overwrites: z15.array(ChannelOverwriteResponse).optional().describe("The permission overwrites for this channel"),
  recipients: z15.array(z15.lazy(() => UserPartialResponse)).max(MAX_GROUP_DM_OTHER_RECIPIENTS).optional().describe("The recipients of the DM channel"),
  nsfw: z15.boolean().optional().describe("Whether the channel is marked as NSFW (effective value, walking channel \u2192 category \u2192 guild)"),
  nsfw_override: z15.boolean().nullish().describe(
    "Per-channel adult-content override; null means inherit from parent category and then guild. Categories use this same field as their own override."
  ),
  content_warning_level: ContentWarningLevelSchema.optional().describe(
    "Channel-level content warning override (0=inherit, 1=force-warn)"
  ),
  content_warning_text: z15.string().max(CONTENT_WARNING_TEXT_MAX_LENGTH).nullish().describe("Custom channel content warning text (max 200 characters); null inherits from parent or guild"),
  rate_limit_per_user: Int32Type.optional().describe("The slowmode rate limit in seconds"),
  nicks: z15.record(z15.string(), createStringType(1, 32)).optional().describe("Custom nicknames for users in this channel (for group DMs)"),
  ...ThreadChannelFields,
  ...ThreadParentChannelFields
});
var ThreadChannelResponse = ChannelResponse.extend(ThreadChannelFields);
var ChannelNicknameOverrides = z15.record(
  z15.string().describe("User ID"),
  z15.union([createStringType(0, 32), z15.null()]).describe("Nickname or null to clear")
).describe("User nickname overrides (user ID to nickname mapping)");
var ChannelPartialRecipientResponse = z15.object({
  username: z15.string().describe("The username of the recipient")
});
var ChannelPartialResponse = z15.object({
  id: SnowflakeStringType.describe("The unique identifier (snowflake) for this channel"),
  name: z15.string().nullish().describe("The name of the channel"),
  type: ChannelTypeSchema.describe("The type of the channel"),
  recipients: z15.array(ChannelPartialRecipientResponse).max(MAX_GROUP_DM_RECIPIENTS).optional().describe("The recipients of the DM channel")
});
var ChannelListResponse = z15.array(ChannelResponse);
var RtcRegionListResponse = z15.array(RtcRegionResponse);

// ../packages/schema/src/domains/message/EmbedSchemas.ts
import { z as z16 } from "zod";
var EmbedAuthorResponse = z16.object({
  name: z16.string().describe("The name of the author"),
  url: z16.url().nullish().describe("The URL of the author"),
  icon_url: z16.url().nullish().describe("The URL of the author icon"),
  proxy_icon_url: z16.url().nullish().describe("The proxied URL of the author icon")
});
var EmbedProviderResponse = z16.object({
  name: z16.string().describe("The name of the provider"),
  url: z16.url().nullish().describe("The URL of the provider")
});
var EmbedFooterResponse = z16.object({
  text: z16.string().describe("The footer text"),
  icon_url: z16.url().nullish().describe("The URL of the footer icon"),
  proxy_icon_url: z16.url().nullish().describe("The proxied URL of the footer icon")
});
var EmbedMediaResponse = z16.object({
  url: z16.string().describe("The URL of the media"),
  proxy_url: z16.url().nullish().describe("The proxied URL of the media"),
  content_type: z16.string().nullish().describe("The MIME type of the media"),
  content_hash: z16.string().nullish().describe("The hash of the media content"),
  width: Int32Type.nullish().describe("The width of the media in pixels"),
  height: Int32Type.nullish().describe("The height of the media in pixels"),
  description: z16.string().nullish().describe("The description of the media"),
  placeholder: z16.string().nullish().describe("The base64 encoded placeholder image for lazy loading"),
  duration: Int32Type.nullish().describe("The duration of the media in seconds"),
  flags: createBitflagInt32Type(
    EmbedMediaFlags,
    EmbedMediaFlagsDescriptions,
    "The bitwise flags for this media",
    "EmbedMediaFlags"
  )
});
var EmbedFieldResponse = z16.object({
  name: z16.string().describe("The name of the field"),
  value: z16.string().describe("The value of the field"),
  inline: z16.boolean().describe("Whether the field should be displayed inline")
});
var MessageEmbedChildResponse = z16.object({
  type: z16.string().describe("The type of embed (e.g., rich, image, video, gifv, article, link)"),
  url: z16.url().nullish().describe("The URL of the embed"),
  title: z16.string().nullish().describe("The title of the embed"),
  color: Int32Type.nullish().describe("The color code of the embed sidebar"),
  timestamp: z16.iso.datetime().nullish().describe("The ISO 8601 timestamp of the embed content"),
  description: z16.string().nullish().describe("The description of the embed"),
  author: EmbedAuthorResponse.nullish().describe("The author information of the embed"),
  image: EmbedMediaResponse.nullish().describe("The image of the embed"),
  thumbnail: EmbedMediaResponse.nullish().describe("The thumbnail of the embed"),
  footer: EmbedFooterResponse.nullish().describe("The footer of the embed"),
  fields: z16.array(EmbedFieldResponse).nullish().describe("The fields of the embed"),
  provider: EmbedProviderResponse.nullish().describe("The provider of the embed (e.g., YouTube, Twitter)"),
  video: EmbedMediaResponse.nullish().describe("The video of the embed"),
  audio: EmbedMediaResponse.nullish().describe("The audio of the embed"),
  html: z16.string().nullish().describe("Sanitized oEmbed HTML for trusted specialized embed renderers"),
  html_width: Int32Type.nullish().describe("The preferred width of sanitized oEmbed HTML"),
  html_height: Int32Type.nullish().describe("The preferred height of sanitized oEmbed HTML"),
  nsfw: z16.boolean().nullish().describe("Whether the embed is flagged as NSFW")
});
var MessageEmbedResponse = MessageEmbedChildResponse.extend({
  children: z16.array(MessageEmbedChildResponse).max(1).nullish().describe("Internal nested embeds generated by unfurlers")
});

// ../packages/constants/src/PollConstants.ts
var POLLS_CLIENT_FEATURE = "polls";
var PollLayoutTypes = {
  DEFAULT: 1
};
var POLL_DEFAULT_DURATION_HOURS = 24;
var POLL_RESULT_EMBED_TYPE = "poll_result";
var POLL_FINALIZE_GRACE_MS = 3e3;
var POLL_CHANNEL_TYPES = /* @__PURE__ */ new Set([
  ChannelTypes.GUILD_TEXT,
  ChannelTypes.GUILD_VOICE,
  ChannelTypes.GUILD_ANNOUNCEMENT,
  ChannelTypes.DM,
  ChannelTypes.GROUP_DM,
  ...THREAD_CHANNEL_TYPES
]);

// ../packages/schema/src/domains/message/PollSchemas.ts
import { z as z17 } from "zod";
var POLL_TEXT_HARD_MAX_LENGTH = 1024;
var POLL_ANSWERS_HARD_MAX = 100;
var PollLayoutType = withSchemaMetadata(
  z17.literal(PollLayoutTypes.DEFAULT, ValidationErrorCodes.POLL_LAYOUT_TYPE_INVALID),
  { enumEntries: [{ name: "DEFAULT", value: PollLayoutTypes.DEFAULT, description: "The default poll layout" }] }
);
var PollEmojiRequest = z17.object({
  id: SnowflakeType.nullish().describe("The ID of a custom emoji"),
  name: z17.string().max(64).nullish().describe("The Unicode emoji, or the name of the custom emoji"),
  animated: z17.boolean().nullish().describe("Ignored. The server reads this from the custom emoji")
});
var PollQuestionRequest = z17.object({
  text: createStringType(1, POLL_TEXT_HARD_MAX_LENGTH).describe("The question"),
  emoji: z17.null().optional().describe("Not supported. A question takes text only")
});
var PollAnswerRequest = z17.object({
  answer_id: z17.unknown().optional().describe("Ignored. The server assigns answer IDs from 1 in order"),
  poll_media: z17.object({
    text: createStringType(1, POLL_TEXT_HARD_MAX_LENGTH).describe("The answer text"),
    emoji: PollEmojiRequest.nullish().describe("An emoji shown next to the answer")
  })
});
var PollCreateRequest = z17.object({
  question: PollQuestionRequest.describe("The question of the poll"),
  answers: z17.array(PollAnswerRequest).min(1, ValidationErrorCodes.POLL_ANSWERS_REQUIRED).max(POLL_ANSWERS_HARD_MAX, ValidationErrorCodes.TOO_MANY_POLL_ANSWERS).describe("The answers to choose from"),
  duration: Int32Type.default(POLL_DEFAULT_DURATION_HOURS).describe(
    `How many hours the poll stays open, from 1 to ${MAX_POLL_DURATION_HOURS} with ${POLL_DEFAULT_DURATION_HOURS} by default`
  ),
  allow_multiselect: z17.boolean().default(false).describe("Whether a voter can pick more than one answer"),
  anonymous_voting: z17.boolean().default(false).describe(
    "Whether the votes are anonymous on this poll. In a guild only members with MANAGE_MESSAGES or SEE_VOTES_ON_ANONYMOUS_POLLS can see who voted. In a DM nobody can"
  ),
  layout_type: PollLayoutType.default(PollLayoutTypes.DEFAULT).describe("The layout of the poll")
});
var PollVoteRequest = z17.object({
  answer_ids: z17.array(coerceNumberFromString(Int32Type.min(1))).max(POLL_ANSWERS_HARD_MAX).describe("The answers to vote for. An empty list removes your votes")
});
var PollEmojiResponse = z17.object({
  id: SnowflakeStringType.nullable().describe("The ID of the custom emoji, or null for a Unicode emoji"),
  name: z17.string().describe("The Unicode emoji, or the name of the custom emoji"),
  animated: z17.boolean().optional().describe("Whether the custom emoji is animated")
});
var PollMediaResponse = z17.object({
  text: z17.string().describe("The text"),
  emoji: PollEmojiResponse.optional().describe("The emoji shown next to the text")
});
var PollAnswerResponse = z17.object({
  answer_id: Int32Type.describe("The ID of the answer, from 1 in order"),
  poll_media: PollMediaResponse.describe("The text and emoji of the answer")
});
var PollAnswerCountResponse = z17.object({
  id: Int32Type.describe("The ID of the answer"),
  count: Int32Type.describe("The number of votes for the answer"),
  me_voted: z17.boolean().optional().describe("Whether the current user voted for the answer. Left out of events sent to everyone")
});
var PollResultsResponse = z17.object({
  is_finalized: z17.boolean().describe("Whether the counts are final because the poll has ended"),
  answer_counts: z17.array(PollAnswerCountResponse).describe("The counts of the answers that have votes. Answers without votes are left out")
});
var MessagePollResponse = z17.object({
  question: z17.object({ text: z17.string().describe("The question") }).describe("The question of the poll"),
  answers: z17.array(PollAnswerResponse).describe("The answers to choose from"),
  expiry: z17.iso.datetime().describe("When the poll ends"),
  allow_multiselect: z17.boolean().describe("Whether a voter can pick more than one answer"),
  anonymous_voting: z17.boolean().describe("Whether the votes are anonymous on this poll"),
  layout_type: Int32Type.describe("The layout of the poll"),
  results: PollResultsResponse.optional().describe("The vote counts of the poll")
});

// ../packages/schema/src/primitives/MessageValidators.ts
var MessageTypeSchema = createInt32EnumType(
  [
    [MessageTypes.DEFAULT, "DEFAULT", "A regular message"],
    [MessageTypes.RECIPIENT_ADD, "RECIPIENT_ADD", "A system message indicating a user was added to the conversation"],
    [
      MessageTypes.RECIPIENT_REMOVE,
      "RECIPIENT_REMOVE",
      "A system message indicating a user was removed from the conversation"
    ],
    [MessageTypes.CALL, "CALL", "A message representing a call"],
    [MessageTypes.CHANNEL_NAME_CHANGE, "CHANNEL_NAME_CHANGE", "A system message indicating the channel name changed"],
    [MessageTypes.CHANNEL_ICON_CHANGE, "CHANNEL_ICON_CHANGE", "A system message indicating the channel icon changed"],
    [MessageTypes.CHANNEL_PINNED_MESSAGE, "CHANNEL_PINNED_MESSAGE", "A system message indicating a message was pinned"],
    [MessageTypes.USER_JOIN, "USER_JOIN", "A system message indicating a user joined"],
    [
      MessageTypes.CHANNEL_FOLLOW_ADD,
      "CHANNEL_FOLLOW_ADD",
      "System message posted when a channel starts following an announcement channel"
    ],
    [MessageTypes.THREAD_CREATED, "THREAD_CREATED", "A system message indicating a thread was created"],
    [MessageTypes.REPLY, "REPLY", "A reply message"],
    [
      MessageTypes.THREAD_STARTER_MESSAGE,
      "THREAD_STARTER_MESSAGE",
      "The first message of a thread, pointing at its source"
    ],
    [MessageTypes.STAGE_START, "STAGE_START", "A stage started, with the topic as content"],
    [MessageTypes.STAGE_END, "STAGE_END", "A stage ended, with the topic as content"],
    [MessageTypes.STAGE_SPEAKER, "STAGE_SPEAKER", "The author became a speaker in a stage"],
    [MessageTypes.STAGE_RAISE_HAND, "STAGE_RAISE_HAND", "The author raised a hand in a stage for the first time"],
    [MessageTypes.STAGE_TOPIC, "STAGE_TOPIC", "The topic of a stage changed, with the new topic as content"],
    [MessageTypes.POLL_RESULT, "POLL_RESULT", "A poll ended, with the results in a poll_result embed"]
  ],
  "The type of message",
  "MessageType"
);
var MessageReferenceTypeSchema = createInt32EnumType(
  [
    [MessageReferenceTypes.DEFAULT, "DEFAULT", MessageReferenceTypesDescriptions.DEFAULT],
    [MessageReferenceTypes.FORWARD, "FORWARD", MessageReferenceTypesDescriptions.FORWARD]
  ],
  "The type of message reference",
  "MessageReferenceType"
);
var AllowedMentionParseTypeSchema = createNamedStringLiteralUnion(
  [
    [AllowedMentionParseTypes.USERS, "USERS", AllowedMentionParseTypesDescriptions.USERS],
    [AllowedMentionParseTypes.ROLES, "ROLES", AllowedMentionParseTypesDescriptions.ROLES],
    [AllowedMentionParseTypes.EVERYONE, "EVERYONE", AllowedMentionParseTypesDescriptions.EVERYONE]
  ],
  "Types of mentions to parse from content"
);
function isInvisibleContentCodePoint(codePoint) {
  return codePoint === 0 || codePoint === 173 || codePoint === 847 || codePoint === 1564 || codePoint === 4447 || codePoint === 4448 || codePoint === 6068 || codePoint === 6069 || codePoint === 6158 || codePoint >= 8203 && codePoint <= 8207 || codePoint >= 8234 && codePoint <= 8238 || codePoint >= 8288 && codePoint <= 8297 || codePoint === 10240 || codePoint === 12644 || codePoint >= 65024 && codePoint <= 65039 || codePoint === 65279 || codePoint === 65440 || codePoint >= 917760 && codePoint <= 917999;
}
function hasVisibleContent(value) {
  for (const char of value) {
    if (char.trim().length === 0) {
      continue;
    }
    const codePoint = char.codePointAt(0);
    if (codePoint == null || isInvisibleContentCodePoint(codePoint)) {
      continue;
    }
    return true;
  }
  return false;
}

// ../packages/schema/src/domains/message/MessageResponseSchemas.ts
import { z as z18 } from "zod";
var MessageAttachmentResponse = z18.object({
  id: SnowflakeStringType.describe("The unique identifier for this attachment"),
  filename: z18.string().describe("The name of the attached file"),
  title: z18.string().nullish().describe("The title of the attachment"),
  description: z18.string().nullish().describe("The description of the attachment"),
  content_type: z18.string().nullish().describe("The MIME type of the attachment"),
  content_hash: z18.string().nullish().describe("The hash of the attachment content"),
  size: NonNegativeSafeIntegerType.describe("The size of the attachment in bytes"),
  url: z18.string().nullish().describe("The URL of the attachment"),
  proxy_url: z18.string().nullish().describe("The proxied URL of the attachment"),
  width: Int32Type.nullish().describe("The width of the attachment in pixels (for images/videos)"),
  height: Int32Type.nullish().describe("The height of the attachment in pixels (for images/videos)"),
  placeholder: z18.string().nullish().describe("The base64 encoded placeholder image for lazy loading"),
  flags: createBitflagInt32Type(
    MessageAttachmentFlags,
    MessageAttachmentFlagsDescriptions,
    "The bitwise flags for this attachment",
    "MessageAttachmentFlags"
  ),
  nsfw: z18.boolean().nullish().describe("Whether the attachment is flagged as NSFW"),
  duration: Int32Type.nullish().describe("The duration of the media in seconds"),
  waveform: z18.string().nullish().describe("The base64 encoded audio waveform data"),
  expires_at: z18.string().nullish().describe("The ISO 8601 timestamp when the attachment URL expires"),
  expired: z18.boolean().nullish().describe("Whether the attachment URL has expired")
});
var MessageReferenceResponse = z18.object({
  channel_id: SnowflakeStringType.describe("The ID of the channel containing the referenced message"),
  message_id: SnowflakeStringType.nullish().describe(
    "The ID of the referenced message, absent on a channel follow system message and on thread created messages that reference only a thread"
  ),
  guild_id: SnowflakeStringType.nullish().describe("The ID of the guild containing the referenced message"),
  type: MessageReferenceTypeSchema
});
var ReactionEmojiResponse = z18.object({
  id: SnowflakeStringType.nullish().describe("The ID of the custom emoji (null for Unicode emojis)"),
  name: z18.string().describe("The name of the emoji (or Unicode character for standard emojis)"),
  animated: z18.boolean().nullish().describe("Whether the emoji is animated")
});
var MessageReactionResponse = z18.object({
  emoji: ReactionEmojiResponse.describe("The emoji used for the reaction"),
  count: Int32Type.describe("The total number of times this reaction has been used"),
  me: z18.boolean().describe("Whether the current user has reacted with this emoji")
});
var MessageStickerResponse = z18.object({
  id: SnowflakeStringType.describe("The unique identifier of the sticker"),
  name: z18.string().describe("The name of the sticker"),
  animated: z18.boolean().describe("Whether the sticker is animated")
});
var MessageChannelMentionResponse = z18.object({
  id: SnowflakeStringType.describe("The ID of the mentioned channel"),
  name: z18.string().describe("The name of the mentioned channel"),
  type: Int32Type.describe("The type of the mentioned channel")
});
var MessageSnapshotResponse = z18.object({
  content: z18.string().nullish().describe("The text content of the snapshot"),
  timestamp: z18.iso.datetime().describe("The ISO 8601 timestamp of when the original message was created"),
  edited_timestamp: z18.iso.datetime().nullish().describe("The ISO 8601 timestamp of when the original message was last edited"),
  mentions: z18.array(z18.string()).nullish().describe("The user IDs mentioned in the snapshot"),
  mention_roles: z18.array(z18.string()).nullish().describe("The role IDs mentioned in the snapshot"),
  mention_channels: z18.array(MessageChannelMentionResponse).nullish().describe("Channels mentioned in the snapshot that are visible to @everyone"),
  embeds: z18.array(MessageEmbedResponse).nullish().describe("The embeds included in the snapshot"),
  attachments: z18.array(MessageAttachmentResponse).nullish().describe("The attachments included in the snapshot"),
  stickers: z18.array(MessageStickerResponse).nullish().describe("The stickers included in the snapshot"),
  type: MessageTypeSchema,
  flags: createBitflagInt32Type(
    MessageFlags,
    MessageFlagsDescriptions,
    "The bitwise flags of the original message",
    "MessageFlags"
  )
});
var MessageCallResponse = z18.object({
  participants: z18.array(z18.string()).describe("The user IDs of participants in the call"),
  ended_timestamp: z18.iso.datetime().nullish().describe("The ISO 8601 timestamp of when the call ended")
});
var MessageBaseResponseSchema = z18.object({
  id: SnowflakeStringType.describe("The unique identifier (snowflake) for this message"),
  channel_id: SnowflakeStringType.describe("The ID of the channel this message was sent in"),
  author: z18.lazy(() => UserPartialResponse).describe("The author of the message"),
  webhook_id: SnowflakeStringType.nullish().describe("The ID of the webhook that sent this message"),
  type: MessageTypeSchema,
  flags: createBitflagInt32Type(
    MessageFlags,
    MessageFlagsDescriptions,
    "The bitwise flags for this message",
    "MessageFlags"
  ),
  content: z18.string().describe("The text content of the message"),
  timestamp: z18.iso.datetime().describe("The ISO 8601 timestamp of when the message was created"),
  edited_timestamp: z18.iso.datetime().nullish().describe("The ISO 8601 timestamp of when the message was last edited"),
  pinned: z18.boolean().describe("Whether the message is pinned"),
  mention_everyone: z18.boolean().describe("Whether the message mentions @everyone"),
  tts: z18.boolean().describe("Whether the message was sent as text-to-speech"),
  mentions: z18.array(z18.lazy(() => UserPartialResponse)).describe("The users mentioned in the message"),
  mention_roles: z18.array(z18.string()).describe("The role IDs mentioned in the message"),
  mention_channels: z18.array(MessageChannelMentionResponse).nullish().describe("Channels mentioned in the message that are visible to @everyone"),
  users: z18.array(z18.lazy(() => UserPartialResponse)).nullish().describe(
    "Users referenced from non-notifying content, embed, and snapshot text, included for client-side resolution"
  ),
  embeds: z18.array(MessageEmbedResponse).nullish().describe("The embeds attached to the message"),
  poll: MessagePollResponse.nullish().describe("The poll attached to the message"),
  attachments: z18.array(MessageAttachmentResponse).nullish().describe("The files attached to the message"),
  stickers: z18.array(MessageStickerResponse).nullish().describe("The stickers sent with the message"),
  reactions: z18.array(MessageReactionResponse).nullish().describe("The reactions on the message"),
  message_reference: MessageReferenceResponse.nullish().describe("Reference data for replies or forwards"),
  message_snapshots: z18.array(MessageSnapshotResponse).nullish().describe("Snapshots of forwarded messages"),
  nonce: z18.string().nullish().describe("A client-provided value for message deduplication"),
  call: MessageCallResponse.nullish().describe("Call information if this message represents a call"),
  thread: z18.lazy(() => ThreadChannelResponse).optional().describe("The thread started from this message, when the viewer can see threads")
});
var MessageResponseSchema = MessageBaseResponseSchema.extend({
  referenced_message: MessageBaseResponseSchema.nullish().describe(
    "The reply target. Present and populated when the target resolved, present and null when the target is gone, absent when this message has no default reference. Clients must tell null apart from absent by key presence."
  )
});
var ChannelPinMessageResponse = MessageResponseSchema.omit({
  referenced_message: true,
  reactions: true
}).describe("The pinned message");
var ChannelPinResponse = z18.object({
  message: ChannelPinMessageResponse,
  pinned_at: z18.iso.datetime().describe("The ISO 8601 timestamp of when the message was pinned")
});
var ChannelPinsResponse = z18.object({
  items: z18.array(ChannelPinResponse).describe("Pinned messages in this channel"),
  has_more: z18.boolean().describe("Whether more pins can be fetched with pagination")
});
var ReactionUsersListResponse = z18.array(z18.lazy(() => UserPartialResponse));
var PollAnswerVotersResponse = z18.object({
  users: z18.array(z18.lazy(() => UserPartialResponse)).describe("Users who voted for the answer, ordered by user ID")
});
var ReactionUsersPageResponse = z18.object({
  items: z18.array(z18.lazy(() => UserPartialResponse)).describe("Users who reacted with the requested emoji"),
  has_more: z18.boolean().describe("Whether more reaction users can be fetched"),
  next_after: SnowflakeStringType.nullable().describe("Cursor for the next page, or null when there are no more users")
});
var MessageSearchResultsResponse = z18.object({
  messages: z18.array(MessageResponseSchema).describe("The messages matching the search query"),
  channels: z18.array(z18.lazy(() => ChannelResponse)).describe("Serialized channels referenced by the returned messages"),
  total: Int32Type.describe("The total number of messages matching the search"),
  hits_per_page: Int32Type.describe("The maximum number of messages returned per page"),
  page: Int32Type.describe("The current page number"),
  cursor: z18.array(z18.string()).optional().describe("Opaque cursor for fetching the next page of results"),
  threads: z18.array(z18.lazy(() => ThreadChannelResponse)).optional().describe("The threads that contain the returned messages, when the viewer can see threads"),
  members: z18.array(z18.lazy(() => ThreadMemberResponse)).optional().describe("A thread member object for each returned thread the current user has joined")
});
var MessageSearchIndexingResponse = z18.object({
  indexing: z18.literal(true).describe("Indicates that one or more channels are being indexed")
});
var MessageSearchResponse = z18.union([MessageSearchResultsResponse, MessageSearchIndexingResponse]);
var MessageListResponse = z18.array(MessageResponseSchema);
var BulkMessageFetchResponse = z18.object({
  channels: z18.array(
    z18.object({
      channel_id: SnowflakeStringType.describe("The ID of the channel whose messages were fetched"),
      messages: MessageListResponse.describe("Messages fetched for this channel")
    })
  )
});
var MessagePurgeResponse = z18.object({ deleted_count: z18.number().int().nonnegative() });

// ../packages/schema/src/domains/user/ProfileBadgeSchemas.ts
import { z as z19 } from "zod";
var HiddenProfileBadgesType = z19.array(
  z19.string().refine(isProfileBadgeKey, "Unknown badge key").describe("A badge key: a built-in badge kind, or custom:{id} for a custom badge")
).max(MAX_HIDDEN_PROFILE_BADGES).describe(
  "The full list of badge keys to hide from other people. It replaces the stored list, takes precedence over the deprecated hide fields, and keys of custom badges that no longer exist are dropped"
);
var ProfileBadgeResponse = z19.object({
  key: z19.string().describe(
    "Stable identity of the badge. It equals kind for built-in badges and is custom:{id} for custom badges, so use it as the list key"
  ),
  kind: z19.string().describe(
    "Badge type. Known values: staff, partner, bug_hunter, operator_pass, visionary, visionary_number, plutonium, custom, and premium on self-hosted instances. Clients must render unknown values from the other fields."
  ),
  label: z19.string().describe(
    "Full badge description, localized for the viewer. Use it as the tooltip, and as alt text when there is no caption"
  ),
  asset: HexString16Type.nullable().describe(
    "Badge image hash. The image is served at {static_cdn}/badges/{asset}.webp. Null for text badges and for badges with asset_url"
  ),
  asset_url: z19.string().nullable().describe(
    "Absolute image URL for a badge whose image is not a static badge hash, such as a custom badge. Null otherwise"
  ),
  small_asset: HexString16Type.optional().describe(
    "Image hash drawn for 20 pixels and smaller, served like asset. Use it instead of asset at those sizes. Absent when asset reads well small"
  ),
  aspect_ratio: z19.number().positive().nullable().describe(
    "Image width divided by its height. Render the image at the badge height and this many times as wide. Null for square badges"
  ),
  caption: z19.string().nullable().describe(
    "Short text for the badge, such as #42. A badge with an image uses it as alt text, and a badge without one shows it as text. Null when the label covers it"
  ),
  href: z19.string().nullable().describe("Absolute URL to open when the badge is clicked, or null"),
  count: z19.number().int().nullish().describe(
    "How many passes the badge stands for, from 2. The badge art already shows the number and clients never draw it on top. Absent below 2 and when the holder hides the number from other people"
  ),
  accessible_label: z19.string().nullish().describe("Label for screen readers with the full count, used instead of label when present"),
  details: z19.object({
    title: z19.string().describe("First line of the tooltip under the larger badge art"),
    lines: z19.array(z19.string()).describe("Further tooltip lines, in order")
  }).nullish().describe("Content for the richer vertical tooltip, null or absent when label is the whole tooltip"),
  quote: z19.string().nullish().describe(
    "The quote from the holder's Operators' wall listing, plain text to show in straight double quotes after the other tooltip lines and never parse as markup. Absent while the wall does not show it"
  )
});
var ProfileBadgeListResponse = z19.array(ProfileBadgeResponse).describe("Profile badges in display order. Empty when there is nothing to show");
var OwnProfileBadgeResponse = ProfileBadgeResponse.extend({
  hidden: z19.boolean().describe("True when the badge key is in your hidden_profile_badges, so other people do not see it")
});
var ProfileBadgePreviewRequest = z19.object({
  hidden_profile_badges: HiddenProfileBadgesType.optional(),
  premium_badge_masked: z19.boolean().optional().describe("Preview with the premium badge masked"),
  premium_badge_timestamp_hidden: z19.boolean().optional().describe("Preview with the premium badge date hidden"),
  operator_pass_badge_timestamp_hidden: z19.boolean().optional().describe("Preview with the month and year the Operator Pass was first held hidden"),
  operator_pass_badge_count_hidden: z19.boolean().optional().describe("Preview with the number of Operator Passes held hidden"),
  premium_badge_hidden: z19.boolean().optional().describe("Deprecated, use hidden_profile_badges"),
  premium_badge_sequence_hidden: z19.boolean().optional().describe("Deprecated, use hidden_profile_badges"),
  operator_pass_badge_hidden: z19.boolean().optional().describe("Deprecated, use hidden_profile_badges")
});
var ProfileBadgePreviewResponse = z19.object({
  profile_badges: ProfileBadgeListResponse.describe("The badges other people would see with these settings"),
  own_badges: z19.array(OwnProfileBadgeResponse).describe("Every badge you hold, in display order, with whether these settings hide it")
});
var AdminProfileBadgeResponse = ProfileBadgeResponse.extend({
  suppressed: z19.boolean().describe("True when the public profile does not show this badge, because of a privacy setting or account state")
});

// ../packages/constants/src/Locales.ts
var Locales = {
  AR: "ar",
  BE: "be",
  BG: "bg",
  BN: "bn",
  CA: "ca",
  CS: "cs",
  DA: "da",
  DE: "de",
  EL: "el",
  EN_GB: "en-GB",
  EN_US: "en-US",
  ES_ES: "es-ES",
  ES_419: "es-419",
  FI: "fi",
  FIL: "fil",
  FR: "fr",
  HE: "he",
  HI: "hi",
  HR: "hr",
  HU: "hu",
  ID: "id",
  IT: "it",
  JA: "ja",
  KO: "ko",
  LT: "lt",
  LV: "lv",
  NL: "nl",
  NO: "no",
  PL: "pl",
  PT_BR: "pt-BR",
  PT_PT: "pt-PT",
  RO: "ro",
  RU: "ru",
  SK: "sk",
  SL: "sl",
  SQ: "sq",
  SV_SE: "sv-SE",
  TH: "th",
  TOK: "tok",
  TR: "tr",
  UK: "uk",
  VI: "vi",
  ZH_CN: "zh-CN",
  ZH_TW: "zh-TW"
};
var AllLocales = Object.values(Locales);
var FORMATTING_FALLBACK_LOCALE = "en-US";
var formattingLocaleCache = /* @__PURE__ */ new Map();
function isFormattingLocaleSupported(locale) {
  try {
    return locale !== "" && Intl.DateTimeFormat.supportedLocalesOf(locale).length > 0;
  } catch {
    return false;
  }
}
function resolveFormattingLocale(locale) {
  const cached = formattingLocaleCache.get(locale);
  if (cached !== void 0) {
    return cached;
  }
  const resolved = isFormattingLocaleSupported(locale) ? locale : FORMATTING_FALLBACK_LOCALE;
  formattingLocaleCache.set(locale, resolved);
  return resolved;
}
var REGIONAL_FORMAT_PATTERN = /^(?:system|[a-z]{2,3}-(?:[A-Z]{2}|\d{3}))$/;

// ../packages/schema/src/primitives/LocaleSchema.ts
import { z as z20 } from "zod";
var LocaleSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      ["ar", "AR", "Arabic"],
      ["be", "BE", "Belarusian"],
      ["bg", "BG", "Bulgarian"],
      ["bn", "BN", "Bangla"],
      ["ca", "CA", "Catalan"],
      ["cs", "CS", "Czech"],
      ["da", "DA", "Danish"],
      ["de", "DE", "German"],
      ["el", "EL", "Greek"],
      ["en-GB", "EN_GB", "English (United Kingdom)"],
      ["en-US", "EN_US", "English (United States)"],
      ["es-ES", "ES_ES", "Spanish (Spain)"],
      ["es-419", "ES_419", "Spanish (Latin America)"],
      ["fi", "FI", "Finnish"],
      ["fil", "FIL", "Filipino"],
      ["fr", "FR", "French"],
      ["he", "HE", "Hebrew"],
      ["hi", "HI", "Hindi"],
      ["hr", "HR", "Croatian"],
      ["hu", "HU", "Hungarian"],
      ["id", "ID", "Indonesian"],
      ["it", "IT", "Italian"],
      ["ja", "JA", "Japanese"],
      ["ko", "KO", "Korean"],
      ["lt", "LT", "Lithuanian"],
      ["lv", "LV", "Latvian"],
      ["nl", "NL", "Dutch"],
      ["no", "NO", "Norwegian"],
      ["pl", "PL", "Polish"],
      ["pt-BR", "PT_BR", "Portuguese (Brazil)"],
      ["pt-PT", "PT_PT", "Portuguese (Portugal)"],
      ["ro", "RO", "Romanian"],
      ["ru", "RU", "Russian"],
      ["sk", "SK", "Slovak"],
      ["sl", "SL", "Slovenian"],
      ["sq", "SQ", "Albanian"],
      ["sv-SE", "SV_SE", "Swedish"],
      ["th", "TH", "Thai"],
      ["tok", "TOK", "Toki Pona"],
      ["tr", "TR", "Turkish"],
      ["uk", "UK", "Ukrainian"],
      ["vi", "VI", "Vietnamese"],
      ["zh-CN", "ZH_CN", "Chinese (Simplified)"],
      ["zh-TW", "ZH_TW", "Chinese (Traditional)"]
    ],
    "The locale code for the user interface language"
  ),
  "Locale"
);
var RegionalFormatSchema = z20.string().regex(REGIONAL_FORMAT_PATTERN, ValidationErrorCodes.INVALID_FORMAT).nullable().describe(
  'The locale used to write dates, times and numbers, such as de-DE, or "system" for the device locale. Null follows the interface language. Currency follows the billing country either way.'
);

// ../packages/schema/src/domains/user/UserResponseSchemas.ts
import { z as z21 } from "zod";
var UserPartialResponse = z21.object({
  id: SnowflakeStringType.describe("The unique identifier (snowflake) for this user"),
  username: z21.string().describe("The username of the user, not unique across the platform"),
  discriminator: z21.string().describe("The four-digit discriminator tag of the user"),
  global_name: z21.string().nullable().describe("The display name of the user, if set"),
  avatar: z21.string().nullable().describe("The hash of the user avatar image"),
  avatar_color: Int32Type.nullable().describe("The dominant avatar color of the user as an integer"),
  bot: z21.boolean().optional().describe("Whether the user is a bot account"),
  system: z21.boolean().optional().describe("Whether the user is an official system user"),
  flags: createBitflagInt32Type(
    PublicUserFlags,
    PublicUserFlagsDescriptions,
    "The public flags on the user account",
    "PublicUserFlags"
  ),
  mention_flags: withFieldDescription(MentionReplyPreferencesSchema, "The user's account-wide reply mention preference").optional().describe(
    "The user's account-wide reply mention preference. Omitted when the user has no preference set (treated as NO_PREFERENCE)."
  )
});
var UserPrivateResponse = UserPartialResponse.extend({
  is_staff: z21.boolean().describe("Whether the user has staff permissions"),
  acls: z21.array(z21.string()).describe("Access control list entries for the user"),
  traits: z21.array(z21.string()).describe("Special traits assigned to the user account"),
  email: z21.string().nullable().describe("The email address associated with the account"),
  email_bounced: z21.boolean().optional().describe("Whether the current email address is marked as bounced by the mail provider"),
  has_verified_phone: z21.boolean().describe("Deprecated. Always false."),
  bio: z21.string().nullable().describe("The user biography text"),
  pronouns: z21.string().nullable().describe("The preferred pronouns of the user"),
  accent_color: Int32Type.nullable().describe("The user-selected accent color as an integer"),
  timezone: z21.string().nullable().optional().describe("The IANA timezone identifier saved by the user"),
  timezone_privacy_flags: createBitflagInt32Type(
    ProfileFieldPrivacyFlags,
    ProfileFieldPrivacyFlagsDescriptions,
    "Bitfield controlling who can see the profile timezone",
    "ProfileFieldPrivacyFlags"
  ).optional().describe("Bitfield controlling who can see the profile timezone"),
  banner: z21.string().nullable().describe("The hash of the user profile banner image"),
  banner_color: Int32Type.nullable().describe("The default banner color if no custom banner is set"),
  mfa_enabled: z21.boolean().describe("Whether multi-factor authentication is enabled"),
  authenticator_types: z21.array(UserAuthenticatorTypesSchema).optional().describe("The types of authenticators configured for MFA"),
  verified: z21.boolean().describe("Whether the email address has been verified"),
  account_limited: z21.boolean().optional().describe("Whether the account is limited"),
  premium_type: withFieldDescription(UserPremiumTypesSchema, "The type of premium subscription").nullable(),
  premium_since: z21.string().nullable().describe("ISO8601 timestamp of when premium was first activated"),
  premium_until: z21.string().nullable().describe("ISO8601 timestamp of when premium access ends, including stacked gift time"),
  premium_will_cancel: z21.boolean().describe("Whether premium is set to cancel at the end of the billing period"),
  premium_billing_cycle: z21.string().nullable().describe("The billing cycle for the premium subscription"),
  premium_lifetime_sequence: Int32Type.nullable().describe("The sequence number for lifetime premium subscribers"),
  premium_grace_ends_at: z21.string().nullable().describe(
    "ISO8601 timestamp at which grace access ends after premium_until passes: after a failed renewal payment (7 days from the renewal for monthly plans, 14 for yearly), after a subscription ends (3 days), or during an app store grace period. Perks stay active and the original premium_since is kept on resubscribe until this timestamp passes. Null when no grace is recorded, in which case access lasts 3 days after premium_until."
  ),
  premium_discriminator: z21.boolean().describe(
    "Whether the user selected a premium-only discriminator that will be rerolled when non-lifetime premium access ends"
  ),
  hidden_profile_badges: z21.array(z21.string()).describe("Keys of the badges hidden from other people, as in the key field of a profile badge"),
  premium_badge_hidden: z21.boolean().describe("Deprecated, use hidden_profile_badges. Whether the premium badge held is in that list"),
  premium_badge_masked: z21.boolean().describe("Whether the premium badge shows a masked appearance"),
  premium_badge_timestamp_hidden: z21.boolean().describe("Whether the premium start timestamp is hidden"),
  premium_badge_sequence_hidden: z21.boolean().describe("Deprecated, use hidden_profile_badges. Whether visionary_number is in that list"),
  premium_purchase_disabled: z21.boolean().describe("Whether premium purchases are disabled for this account"),
  premium_enabled_override: z21.boolean().describe("Whether premium features are enabled via override"),
  premium_perks_disabled: z21.boolean().describe("Whether premium perks are temporarily disabled for this account"),
  operator_pass_badge_hidden: z21.boolean().optional().describe(
    "Deprecated, use hidden_profile_badges. Whether operator_pass is in that list. Only present on the current user response. Older servers omit it"
  ),
  operator_pass_badge_timestamp_hidden: z21.boolean().optional().describe(
    "Whether the month and year the Operator Pass was first held are hidden from other people. Only present on the current user response. Older servers omit it"
  ),
  operator_pass_badge_count_hidden: z21.boolean().optional().describe(
    "Whether the number of Operator Passes held is hidden from other people, on the badge and the Operators' wall. Only present on the current user response. Older servers omit it"
  ),
  operator_pass_since: z21.string().nullable().optional().describe(
    "ISO8601 timestamp of when the account got the Operator Pass, or null without one. Only present on the current user response."
  ),
  password_last_changed_at: z21.string().nullable().describe("ISO8601 timestamp of the last password change"),
  last_voice_activity_sharing_change_at: z21.string().nullable().describe(
    "ISO8601 timestamp of the last bulk voice-activity-sharing change. Drives the 24-hour cooldown for re-toggling the Active Now sharing default."
  ),
  required_actions: z21.array(z21.string()).describe("Deprecated. Always empty."),
  nsfw_allowed: z21.boolean().describe("Whether the user is allowed to view NSFW content"),
  has_dismissed_premium_onboarding: z21.boolean().describe("Whether the user has dismissed the premium onboarding flow"),
  has_ever_purchased: z21.boolean().describe("Whether the user has ever made a purchase"),
  has_unread_gift_inventory: z21.boolean().describe("Whether there are unread items in the gift inventory"),
  unread_gift_inventory_count: Int32Type.describe("The number of unread gift inventory items"),
  pending_bulk_message_deletion: z21.object({
    scheduled_at: z21.string().describe("ISO8601 timestamp of when the deletion was scheduled"),
    channel_count: Int32Type.describe("The number of channels with messages to delete"),
    message_count: Int32Type.describe("The total number of messages to delete")
  }).nullable().describe(
    "Information about a pending bulk message deletion request. Only populated when the legacy delayed-deletion flow is in progress; the new immediate-deletion flow does not surface a pending state here."
  ),
  mature_content_unlocked: z21.boolean().optional().describe(
    "Whether media in 18+ channels shows without blur for the account in regions where it is blurred by default. It is true when the iOS or Android app confirmed the account's age, when staff set it, or when the account already had it before. The app confirmation never applies on a self-hosted instance"
  ),
  terms_agreed_at: z21.string().nullable().describe("ISO8601 timestamp of when the user last agreed to the terms of service"),
  privacy_agreed_at: z21.string().nullable().describe(
    "ISO8601 timestamp of when the user was last shown the current privacy policy. People are informed of it, they do not agree to it"
  ),
  extensions: z21.record(z21.string(), z21.record(z21.string(), z21.unknown())).optional(),
  claimed: z21.boolean().optional().describe(
    "Whether the account can be signed in to again from another device: an email on instances that sign in with an email, a password otherwise"
  ),
  account_tier: AccountTierSchema.optional().describe(
    "How far the account has got with setting up a way to sign in. Clients that do not get it derive it from claimed and verified"
  ),
  verification_need: AccountVerificationNeedSchema.nullable().optional().describe("What the account still has to do before it can use everything, null once it is verified"),
  has_password: z21.boolean().optional().describe("Whether the account has a password"),
  date_of_birth_required: z21.boolean().optional().describe("Whether the account still has to enter its date of birth, which clients ask for before anything else"),
  date_of_birth_skippable: z21.boolean().optional().describe(
    "Whether clients ask for the date of birth with an option to skip it. An account that skips is treated as an adult and is not asked again"
  ),
  has_age_range: z21.boolean().optional().describe(
    "Whether the iOS or Android app confirmed through the Apple or Google account that the person is an adult. What the account shared is not included"
  ),
  profile_restricted: z21.boolean().optional().describe(
    "Whether other people see only the username and tag of this account until it has a confirmed email address"
  )
});
var UserUpdateResponse = UserPrivateResponse.extend({
  token: z21.string().optional().describe("Authentication token for the replacement session, present when the password was changed"),
  auth_session_id_hash: z21.string().optional().describe(
    "Base64url-encoded hash of the replacement authentication session, present when the password was changed"
  )
});
var EmailChangeStartResponse = z21.object({
  ticket: z21.string().describe("Ticket returned for email change actions"),
  require_original: z21.boolean().describe("Whether verification of the original email is required"),
  original_email: z21.string().nullable().describe("The original email address on record"),
  original_proof: z21.string().nullable().describe("Proof token generated when original email verification is not required"),
  original_code_expires_at: z21.string().nullable().describe("ISO8601 timestamp when the original verification code expires"),
  resend_available_at: z21.string().nullable().describe("ISO8601 timestamp when the original verification code can be resent")
});
var EmailChangeVerifyOriginalResponse = z21.object({
  original_proof: z21.string().describe("Proof token issued after verifying the original email")
});
var EmailChangeRequestNewResponse = z21.object({
  ticket: z21.string().describe("Ticket associated with the email change attempt"),
  new_email: z21.string().describe("The new email address the user wants to verify"),
  new_code_expires_at: z21.string().describe("ISO8601 timestamp when the new email code expires"),
  resend_available_at: z21.string().nullable().describe("ISO8601 timestamp when the new email code can be resent")
});
var PasswordChangeStartResponse = z21.object({
  ticket: z21.string().describe("Ticket for password change actions"),
  code_expires_at: z21.string().describe("ISO8601 timestamp when the verification code expires"),
  resend_available_at: z21.string().nullable().describe("ISO8601 timestamp when the code can be resent")
});
var PasswordChangeVerifyResponse = z21.object({
  verification_proof: z21.string().describe("Proof token issued after verifying the email code")
});
var PasswordChangeCompleteResponse = z21.object({
  token: z21.string().describe("Authentication token for the newly created session"),
  auth_session_id_hash: z21.string().describe("Base64url-encoded hash of the newly created authentication session")
});
var UserPasswordUpdateResponse = z21.object({
  token: z21.string().describe("Authentication token for the newly created session"),
  auth_session_id_hash: z21.string().describe("Base64url-encoded hash of the newly created authentication session")
});
var UserAccountDeleteResponse = z21.object({
  pending_deletion_at: z21.string().describe("ISO8601 timestamp of when the account is deleted")
});
var RecoveryKitStatusResponse = z21.object({
  has_recovery_kit: z21.boolean().describe("Whether the account has a recovery kit"),
  created_at: z21.iso.datetime().nullable().describe("ISO 8601 timestamp when the current recovery kit was created")
});
var RecoveryKitCreateResponse = z21.object({
  recovery_key: z21.string().describe("New recovery key as 8 groups of 4 joined by dashes, shown only once. Any previous kit stops working"),
  created_at: z21.iso.datetime().describe("ISO 8601 timestamp when the recovery kit was created")
});
var CustomStatusResponse = z21.object({
  text: z21.string().nullish().describe("The custom status message text"),
  expires_at: z21.iso.datetime().nullish().describe("ISO8601 timestamp of when the custom status expires"),
  emoji_id: SnowflakeStringType.nullish().describe("The ID of the custom emoji used in the status"),
  emoji_name: z21.string().nullish().describe("The name of the emoji used in the status"),
  emoji_animated: z21.boolean().describe("Whether the status emoji is animated")
});
var UserSettingsResponse = z21.object({
  status: z21.string().describe("The current online status of the user"),
  status_resets_at: z21.iso.datetime().nullish().describe("ISO8601 timestamp of when the status will reset"),
  status_resets_to: z21.string().nullish().describe("The status to reset to after the scheduled reset"),
  theme: z21.string().describe("The UI theme preference"),
  locale: LocaleSchema,
  regional_format: RegionalFormatSchema,
  restricted_guilds: z21.array(SnowflakeStringType).describe("Guild IDs where direct messages are restricted"),
  bot_restricted_guilds: z21.array(SnowflakeStringType).describe("Guild IDs where bot direct messages are restricted"),
  default_guilds_restricted: z21.boolean().describe("Whether new guilds have DM restrictions by default"),
  bot_default_guilds_restricted: z21.boolean().describe("Whether new guilds have bot DM restrictions by default"),
  inline_attachment_media: z21.boolean().describe("Whether to display attachments inline in chat"),
  inline_embed_media: z21.boolean().describe("Whether to display embed media inline in chat"),
  gif_auto_play: z21.boolean().describe("Whether GIFs auto-play in chat"),
  render_embeds: z21.boolean().describe("Whether to render message embeds"),
  render_reactions: z21.boolean().describe("Whether to display reactions on messages"),
  animate_emoji: z21.boolean().describe("Whether to animate custom emoji"),
  animate_stickers: withFieldDescription(StickerAnimationOptionsSchema, "Sticker animation preference setting"),
  render_spoilers: withFieldDescription(RenderSpoilersSchema, "Spoiler rendering preference setting"),
  message_display_compact: z21.boolean().describe("Whether to use compact message display mode"),
  friend_source_flags: createBitflagInt32Type(
    FriendSourceFlags,
    FriendSourceFlagsDescriptions,
    "Bitfield for friend request source permissions",
    "FriendSourceFlags"
  ),
  incoming_call_flags: createBitflagInt32Type(
    IncomingCallFlags,
    IncomingCallFlagsDescriptions,
    "Bitfield for incoming call notification settings",
    "IncomingCallFlags"
  ),
  group_dm_add_permission_flags: createBitflagInt32Type(
    GroupDmAddPermissionFlags,
    GroupDmAddPermissionFlagsDescriptions,
    "Bitfield for group DM add permissions",
    "GroupDmAddPermissionFlags"
  ),
  guild_folders: z21.array(
    z21.object({
      id: SignedInt32Type.nullish().describe("The unique identifier for the folder (-1 for uncategorized)"),
      name: z21.string().nullish().describe("The display name of the folder"),
      color: Int32Type.nullish().describe("The color of the folder as an integer"),
      flags: createBitflagInt32Type(
        GuildFolderFlags,
        GuildFolderFlagsDescriptions,
        "Bitfield for guild folder display behaviour",
        "GuildFolderFlags"
      ).default(0).describe("Bitfield for guild folder display behaviour"),
      icon: GuildFolderIconSchema.default(DEFAULT_GUILD_FOLDER_ICON).describe("Selected icon for the guild folder"),
      guild_ids: z21.array(SnowflakeStringType).describe("The IDs of guilds contained in this folder")
    })
  ).describe("The folder structure for organizing guilds in the sidebar"),
  custom_status: CustomStatusResponse.nullable().describe("The custom status set by the user"),
  afk_timeout: Int32Type.describe("The idle timeout in seconds before going AFK"),
  time_format: withFieldDescription(TimeFormatTypesSchema, "The preferred time format setting"),
  timestamp_format: withFieldDescription(TimestampFormatTypesSchema, "The preferred timestamp format preset"),
  developer_mode: z21.boolean().describe("Whether developer mode is enabled"),
  trusted_domains: z21.array(z21.string()).describe("List of trusted external link domains"),
  default_hide_muted_channels: z21.boolean().describe("Whether muted channels are hidden by default in new guilds"),
  sensitive_content_friend_dm_filter: withFieldDescription(
    SensitiveMediaFilterLevelSchema,
    "Sensitive media filter level for DMs from friends"
  ),
  sensitive_content_non_friend_dm_filter: withFieldDescription(
    SensitiveMediaFilterLevelSchema,
    "Sensitive media filter level for DMs from non-friends"
  ),
  sensitive_content_guild_filter: withFieldDescription(
    SensitiveMediaGuildFilterLevelSchema,
    "Sensitive media filter level for community channels"
  ),
  allow_mature_content_on_ios: z21.boolean().describe(
    'Whether 18+ communities, channels and the "Show" sensitive media option are allowed in the iOS app. Only adults can turn this on. The iOS app never offers this setting.'
  ),
  staff_dm_access_user_ids: z21.array(SnowflakeStringType).describe("User IDs with Staff DM Access enabled"),
  synced_preferences: z21.string().describe(
    "Account-wide client preferences as a base64-encoded protobuf snapshot. Empty string when nothing has been synced yet."
  ),
  profile_privacy: withFieldDescription(
    ProfilePrivacyLevelSchema,
    "Controls who sees the full profile: all guild members, only small-guild members, or only friends"
  ),
  default_share_voice_activity: z21.boolean().describe(
    "Default value of share_voice_activity applied to newly accepted friend relationships. Read-only here; mutated via PUT /users/@me/settings/voice-activity-sharing."
  ),
  privacy_setup_version: z21.number().int().describe("Latest privacy setup version the user has reviewed, 0 if never reviewed"),
  privacy_setup_completed_at: z21.iso.datetime().nullable().describe("When the user last completed the privacy setup, or null if never")
});
var UserGuildMuteConfig = z21.object({
  end_time: z21.string().nullable().describe("ISO8601 timestamp of when the mute expires"),
  selected_time_window: Int32Type.describe("The selected mute duration in seconds")
}).nullable();
var UserGuildChannelOverride = z21.object({
  collapsed: z21.boolean().describe("Whether the channel category is collapsed in the sidebar"),
  message_notifications: withFieldDescription(
    UserNotificationSettingsSchema,
    "The notification level override for this channel"
  ),
  muted: z21.boolean().describe("Whether notifications are muted for this channel"),
  mute_config: UserGuildMuteConfig.describe("The mute configuration for this channel"),
  unread_badges: withFieldDescription(UserNotificationSettingsSchema, "Unread badges level override for this channel").nullish().describe("Unread badges level override for this channel (null = inherit)"),
  flags: Int32Type.optional().describe(
    "Channel override flags (NEW_FORUM_THREADS_OFF 1<<13, NEW_FORUM_THREADS_ON 1<<14)"
  )
});
var UserGuildSettingsResponse = z21.object({
  guild_id: SnowflakeStringType.nullable().describe("The ID of the guild these settings apply to"),
  message_notifications: withFieldDescription(
    UserNotificationSettingsSchema,
    "The default notification level for the guild"
  ),
  muted: z21.boolean().describe("Whether the guild is muted"),
  mute_config: UserGuildMuteConfig.describe("The mute configuration for the guild"),
  mobile_push: z21.boolean().describe("Whether mobile push notifications are enabled"),
  suppress_everyone: z21.boolean().describe("Whether @everyone mentions are suppressed"),
  suppress_roles: z21.boolean().describe("Whether role mentions are suppressed"),
  hide_muted_channels: z21.boolean().describe("Whether muted channels are hidden in the sidebar"),
  channel_overrides: z21.record(SnowflakeStringType, UserGuildChannelOverride).nullable().describe("Per-channel notification overrides"),
  unread_badges: withFieldDescription(UserNotificationSettingsSchema, "Default unread badges level for the guild").nullish().describe("Default unread badges level for the guild (null = follows message_notifications)"),
  version: Int32Type.describe("The version number of these settings for sync")
});
var RelationshipResponse = z21.object({
  id: SnowflakeStringType.describe("The unique identifier for the relationship"),
  type: withFieldDescription(RelationshipTypesSchema, "The type of relationship (friend, blocked, pending, etc.)"),
  user: z21.lazy(() => UserPartialResponse).describe("The user involved in this relationship"),
  since: z21.iso.datetime().optional().describe("ISO8601 timestamp of when the relationship was established"),
  nickname: z21.string().nullable().describe("A custom nickname set for the related user"),
  share_voice_activity: z21.boolean().describe(
    "Whether the current user has chosen to share their voice activity with this friend on the Active Now panel"
  ),
  friend_shares_voice_activity: z21.boolean().describe(
    "Whether this friend has chosen to share their voice activity with the current user; for non-friend types this is always true"
  )
});
var SavedMessageStatusSchema = withOpenApiType(
  createNamedStringLiteralUnion(
    [
      ["available", "Available", "The saved message is available and can be retrieved"],
      ["missing_permissions", "Missing Permissions", "The user no longer has permission to view the message"]
    ],
    "Availability status of a saved message"
  ),
  "SavedMessageStatus"
);
var SavedMessageEntryResponse = z21.object({
  id: SnowflakeStringType.describe("Unique identifier for the saved message entry"),
  channel_id: SnowflakeStringType.describe("ID of the channel containing the message"),
  message_id: SnowflakeStringType.describe("ID of the saved message"),
  status: SavedMessageStatusSchema.describe("Availability status of the saved message"),
  message: z21.lazy(() => MessageResponseSchema).nullable().describe("The message content if available")
});
var SavedMessageEntryListResponse = z21.array(SavedMessageEntryResponse);
var EmailTokenResponse = z21.object({
  email_token: createStringType(1, 256).describe("The email change token to use for updating email")
});
var UserTagCheckResponse = z21.object({
  taken: z21.boolean().describe("Whether the username/discriminator combination is already taken")
});
var UserProfileDataResponse = z21.object({
  bio: z21.string().nullable().describe("User biography text"),
  pronouns: z21.string().nullable().describe("User pronouns"),
  banner: z21.string().nullable().describe("Hash of the profile banner image"),
  banner_color: Int32Type.nullable().optional().describe("Default banner color if no custom banner"),
  accent_color: Int32Type.nullable().describe("User-selected accent color")
});
var GuildMemberProfileDataResponse = z21.object({
  bio: z21.string().nullable().describe("Guild-specific biography text"),
  pronouns: z21.string().nullable().describe("Guild-specific pronouns"),
  banner: z21.string().nullable().describe("Hash of the guild-specific banner image"),
  accent_color: Int32Type.nullable().describe("Guild-specific accent color")
}).nullable().optional();
var MutualGuildResponse = z21.object({
  id: SnowflakeStringType.describe("The ID of the mutual guild"),
  nick: z21.string().nullable().describe("The nickname of the target user in this guild")
});
var UserProfileFullResponse = z21.object({
  user: UserPartialResponse.describe("The user object"),
  user_profile: UserProfileDataResponse.describe("The user profile data"),
  guild_member: z21.lazy(() => GuildMemberResponse).optional().describe("The guild member data if guild_id was provided"),
  guild_member_profile: GuildMemberProfileDataResponse.describe("Guild-specific profile data"),
  premium_type: withFieldDescription(
    UserPremiumTypesSchema,
    "The type of premium subscription. Deprecated for badge display, use profile_badges"
  ).optional(),
  premium_since: z21.string().optional().describe("ISO8601 timestamp of when premium was activated. Deprecated for badge display, use profile_badges"),
  premium_lifetime_sequence: Int32Type.optional().describe(
    "Sequence number for lifetime premium. Deprecated for badge display, use profile_badges"
  ),
  profile_badges: ProfileBadgeListResponse.optional().describe(
    "Profile badges in display order. Empty when there is nothing to show. Older servers omit it"
  ),
  operator_pass_since: z21.string().nullish().describe(
    "ISO8601 timestamp of when the user got the Operator Pass, or null when absent or hidden. Older servers omit it"
  ),
  hidden_profile_badge_count: z21.number().int().optional().describe("How many of the badges you hold are hidden from other people. Only present on your own profile"),
  mutual_friends: z21.array(UserPartialResponse).optional().describe("Array of mutual friends"),
  mutual_guilds: z21.array(MutualGuildResponse).optional().describe("Array of mutual guilds"),
  connected_accounts: z21.array(ConnectionResponse).optional().describe("Array of verified external connections"),
  timezone_offset: SignedInt32Type.nullable().describe(
    "Current timezone offset in minutes from UTC for the target user's profile timezone, or null when hidden or unset"
  ),
  profile_limited: z21.boolean().optional().describe(
    "True when the target user has restricted their profile and the viewer does not meet the visibility tier. Bio, pronouns, connected accounts, and the premium and Operator Pass badges have been stripped. Staff, partner, and bug hunter badges remain."
  )
});
var UserNotesRecordResponse = z21.record(SnowflakeStringType, z21.string()).describe("A map of user IDs to note text");
var UserNoteResponse = z21.object({
  note: z21.string().describe("The note text for this user")
});
var RegisterMobileDeviceResponse = z21.object({
  device_id: HexString32Type.describe("The unique identifier for the registered device")
});
var MobileDeviceItemResponse = z21.object({
  device_id: HexString32Type.describe("The unique identifier for the device"),
  platform: z21.string().describe("The mobile push notification platform"),
  app_id: z21.string().nullable().describe("Client app channel or bundle mapping identifier for this device"),
  provider_environment: z21.string().nullable().describe("Push provider environment used for this device"),
  user_agent: z21.string().nullable().describe("The user agent that registered this device")
});
var MobileDevicesListResponse = z21.object({
  devices: z21.array(MobileDeviceItemResponse).describe("Array of registered mobile push devices")
});
var PreloadMessagesResponse = z21.record(SnowflakeStringType, z21.lazy(() => MessageResponseSchema).nullable()).describe("A map of channel IDs to the latest message in each channel");
var PushSubscribeResponse = z21.object({
  subscription_id: z21.string().describe("The unique identifier for the push subscription")
});
var PushSubscriptionItemResponse = z21.object({
  subscription_id: z21.string().describe("The unique identifier for the push subscription"),
  user_agent: z21.string().nullable().describe("The user agent that created this subscription")
});
var PushSubscriptionsListResponse = z21.object({
  subscriptions: z21.array(PushSubscriptionItemResponse).describe("Array of push notification subscriptions")
});
var BulkIgnoreFriendRequestsResponse = z21.object({
  ignored_count: z21.number().int()
});
var RelationshipListResponse = z21.array(RelationshipResponse);

// ../packages/schema/src/primitives/UserValidators.ts
import { z as z22 } from "zod";
var EMAIL_LOCAL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
var DISCRIMINATOR_REGEX = /^\d{1,4}$/;
var FLUXER_TAG_REGEX = /^[a-zA-Z0-9_]+$/;
function sanitizeUsername(value) {
  if (value.length > MAX_STRING_PROCESSING_LENGTH) {
    throw new Error(ValidationErrorCodes.STRING_LENGTH_INVALID);
  }
  let s = normalizeString(value);
  s = removeStandaloneSurrogates(s);
  s = stripInvisibles(s);
  s = stripVariationSelectors(s);
  s = normalizeWhitespace(s);
  return s;
}
var EmailType = withOpenApiType(
  z22.string().overwrite(normalizeString).pipe(
    withStringLengthRangeValidation(
      z22.email(ValidationErrorCodes.INVALID_EMAIL_FORMAT),
      1,
      254,
      ValidationErrorCodes.EMAIL_LENGTH_INVALID
    )
  ).refine((value) => {
    const atIndex = value.indexOf("@");
    if (atIndex === -1) return false;
    const local = value.slice(0, atIndex);
    return EMAIL_LOCAL_REGEX.test(local);
  }, ValidationErrorCodes.INVALID_EMAIL_LOCAL_PART),
  "EmailType"
);
var EMAIL_BLOCKLIST_DOMAIN_REGEX = /^@[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/;
var EmailBlocklistEntryType = withOpenApiType(
  z22.string().overwrite(normalizeString).refine(
    (value) => EMAIL_BLOCKLIST_DOMAIN_REGEX.test(value) ? value.length <= 254 : EmailType.safeParse(value).success,
    ValidationErrorCodes.INVALID_EMAIL_FORMAT
  ),
  "EmailBlocklistEntryType"
);
var DiscriminatorType = withOpenApiType(
  z22.union([z22.string(), z22.number()]).transform((value) => String(value)).pipe(z22.string().regex(DISCRIMINATOR_REGEX, ValidationErrorCodes.DISCRIMINATOR_INVALID_FORMAT)).transform((value) => {
    return Number.parseInt(value, 10);
  }),
  "DiscriminatorType"
);
var UsernameType = withOpenApiType(
  z22.string().trim().pipe(withStringLengthRangeValidation(z22.string(), 1, 32, ValidationErrorCodes.USERNAME_LENGTH_INVALID)).refine((value) => FLUXER_TAG_REGEX.test(value), ValidationErrorCodes.USERNAME_INVALID_CHARACTERS).refine((value) => {
    const lowerValue = value.toLowerCase();
    return lowerValue !== "everyone" && lowerValue !== "here";
  }, ValidationErrorCodes.USERNAME_RESERVED_VALUE).refine((value) => {
    const lowerValue = value.toLowerCase();
    return !lowerValue.includes("fluxer") && !lowerValue.includes("system message");
  }, ValidationErrorCodes.USERNAME_CANNOT_CONTAIN_RESERVED_TERMS),
  "UsernameType"
);
var GlobalNameType = z22.string().superRefine((value, ctx) => {
  if (value.length > MAX_STRING_PROCESSING_LENGTH) {
    ctx.addIssue({
      code: "custom",
      message: ValidationErrorCodes.GLOBAL_NAME_LENGTH_INVALID,
      params: { min: 1, max: 32 }
    });
    return z22.NEVER;
  }
}).transform(sanitizeUsername).pipe(withStringLengthRangeValidation(z22.string(), 1, 32, ValidationErrorCodes.GLOBAL_NAME_LENGTH_INVALID)).refine((value) => {
  const lowerValue = value.toLowerCase();
  return lowerValue !== "everyone" && lowerValue !== "here";
}, ValidationErrorCodes.GLOBAL_NAME_RESERVED_VALUE).refine((value) => {
  const lowerValue = value.toLowerCase();
  return !lowerValue.includes("system message");
}, ValidationErrorCodes.GLOBAL_NAME_CANNOT_CONTAIN_RESERVED_TERMS);
var PasswordType = withOpenApiType(
  z22.string().overwrite(normalizeString).pipe(withStringLengthRangeValidation(z22.string(), 8, 256, ValidationErrorCodes.PASSWORD_LENGTH_INVALID)),
  "PasswordType"
);
var WebhookNameType = z22.string().overwrite(normalizeString).pipe(withStringLengthRangeValidation(z22.string(), 1, 80, ValidationErrorCodes.WEBHOOK_NAME_LENGTH_INVALID));

// ../packages/schema/src/domains/user/AccountSchemas.ts
import { z as z23 } from "zod";
var GuildEntryResult = z23.object({
  guild_id: SnowflakeStringType.describe("ID of the community the account entered"),
  mode: z23.enum(["visit", "member"]).describe("Whether the account visits the community or became a member")
}).describe("Community the account entered after sign-up");
var DateOfBirthUpdateRequest = z23.object({
  date_of_birth: createStringType(10, 10).refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value), "Invalid date format").describe("Date of birth in YYYY-MM-DD format")
});
var DateOfBirthUpdateResponse = z23.object({
  user: UserPrivateResponse,
  entry: GuildEntryResult.nullable().describe("Community to open next, from an invite used during sign-up")
});
var CodeDeliveryFields = {
  code_expires_at: z23.iso.datetime().describe("When the emailed code stops working"),
  resend_available_at: z23.iso.datetime().describe("When another code can be requested")
};
var ClaimAccountRequest = z23.object({
  email: EmailType.optional().describe("Email address to add to the account. Required except on username instances"),
  password: PasswordType.optional().describe(
    "Password to set at the same time. Required on username instances and instances that cannot send email"
  )
});
var ClaimAccountResponse = z23.discriminatedUnion("next_step", [
  z23.object({
    next_step: z23.literal(ClaimAccountNextSteps.NONE).describe("The account is set up, nothing else is needed"),
    user: UserPrivateResponse
  }),
  z23.object({
    next_step: z23.literal(ClaimAccountNextSteps.CONFIRM_EMAIL).describe("Enter the code sent to the new email address to finish"),
    user: UserPrivateResponse,
    ...CodeDeliveryFields
  })
]);
var EmailVerificationCodeResponse = z23.object(CodeDeliveryFields);
var EmailVerificationConfirmRequest = z23.object({
  code: createStringType(6, 6).refine((value) => /^\d{6}$/.test(value), "Invalid code").describe("The 6-digit code from the email")
});
var SudoEmailCodeResponse = z23.object({
  ticket: z23.string().describe("Ticket to send back with the code in mfa_method email_code"),
  ...CodeDeliveryFields
});

// ../packages/schema/src/domains/auth/AuthSchemas.ts
import { z as z24 } from "zod";
var RegisterThemeType = createNamedStringLiteralUnion(
  [
    [ThemeTypes.DARK, "DARK", "Dark colour theme"],
    [ThemeTypes.DARK_LEGACY, "DARK_LEGACY", "Legacy dark colour theme (original neutral grey palette)"],
    [ThemeTypes.COAL, "COAL", "Coal/darker colour theme"],
    [ThemeTypes.LIGHT, "LIGHT", "Light colour theme"],
    [ThemeTypes.SYSTEM, "SYSTEM", "Follow system colour preference"]
  ],
  "UI theme preference"
);
var SixDigitCodeType = createStringType(6, 6).refine((value) => /^\d{6}$/.test(value), "Invalid code");
var RegisterRequest = z24.object({
  email: EmailType.optional().describe("Email address for the new account"),
  username: UsernameType.optional().describe("Username for the new account (1-32 characters)"),
  global_name: GlobalNameType.optional().describe("Display name shown to other users"),
  password: PasswordType.optional().describe("Password for the new account"),
  date_of_birth: createStringType(10, 10).refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value), "Invalid date format").optional().describe("Date of birth in YYYY-MM-DD format"),
  consent: z24.boolean().default(false).describe(
    "Whether the person submitted the step that says creating the account accepts the terms of service. Must be true when the instance publishes terms or a privacy policy"
  ),
  invite_code: createStringType(0, 256).nullish().describe("Guild invite code to join after registration"),
  registration_url_code: createStringType(1, 128).nullish().describe("Admin-issued registration URL code to use for this registration"),
  theme: RegisterThemeType.optional().describe("Initial UI theme preference for the new account"),
  setup_token: createStringType(1, 256).nullish().describe("Setup token of a new self-hosted instance. Required until the first admin account exists")
});
var UsernameInstanceRegisterRequest = RegisterRequest.extend({
  email: createStringType(1, 320).optional().describe("Email address sent by older apps. Accepted and discarded on username instances")
});
var UsernameSuggestionsRequest = z24.object({
  global_name: GlobalNameType.describe("Display name to generate username suggestions from")
});
var UsernameAvailabilityQuery = z24.object({
  username: UsernameType.describe("Username to check (1-32 characters)")
});
var LoginIdentifierType = createStringType(1, 320);
var LoginRequestObject = z24.object({
  email: EmailType.optional().describe("Email address for authentication. Send this or login, not both"),
  login: LoginIdentifierType.optional().describe(
    "Sign-in identifier. An email address on email instances, a username on username instances"
  ),
  password: PasswordType.describe("Account password"),
  invite_code: createStringType(0, 256).nullish().describe("Guild invite code to join after login")
});
function requireLoginIdentifier(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const { login, ...rest } = value;
  if (rest.email !== void 0) return rest;
  if (login !== void 0 && login !== null && login !== "") return value;
  return { ...rest, email: null };
}
var LoginRequest = z24.preprocess(requireLoginIdentifier, LoginRequestObject);
var UsernameInstanceLoginRequest = z24.preprocess(
  requireLoginIdentifier,
  LoginRequestObject.extend({
    email: LoginIdentifierType.optional().describe(
      "Sign-in identifier sent by older apps. A username or username@instance host on username instances"
    )
  })
);
var LogoutAuthSessionsRequest = z24.object({
  session_id_hashes: z24.array(createStringType()).max(100).describe("Array of session ID hashes to log out (max 100)"),
  password: PasswordType.optional().describe("Account password for verification")
});
var ForgotPasswordRequest = z24.object({
  email: EmailType.describe("Email address to send password reset link")
});
var ResetPasswordRequest = z24.object({
  token: createStringType(64, 64).describe("Password reset token from email"),
  password: PasswordType.describe("New password to set")
});
var ResetPasswordTokenParam = z24.object({
  token: createStringType(64, 64).describe("Password reset token from email")
});
var ValidateResetPasswordTokenResponse = z24.object({
  valid: z24.boolean().describe("Whether the password reset token is valid and unexpired")
});
var EmailRevertRequest = z24.object({
  token: createStringType(64, 64).describe("Email revert token from email"),
  password: PasswordType.describe("Account password for verification")
});
var VerifyEmailRequest = z24.object({
  token: createStringType(64, 64).describe("Email verification token from email")
});
var SudoVerificationSchema = z24.object({
  password: PasswordType.optional().describe("Account password for sudo verification"),
  mfa_method: createNamedStringLiteralUnion(
    [
      ["totp", "TOTP", "Time-based one-time password authentication via authenticator app"],
      ["webauthn", "WebAuthn", "Security key or biometric authentication"],
      ["email_code", "Email code", "A 6-digit code sent to the account email address"]
    ],
    "MFA method to use for verification"
  ).optional(),
  mfa_code: createStringType(1, 32).optional().describe("MFA verification code from an authenticator app"),
  email_code_ticket: createStringType(1, 128).optional().describe("Ticket from POST /users/@me/sudo/email-code, sent with mfa_method email_code"),
  email_code: SixDigitCodeType.optional().describe("The 6-digit code from the email, sent with mfa_method email_code"),
  webauthn_response: WebAuthnAuthenticationResponse.optional().describe("WebAuthn authentication response"),
  webauthn_challenge: createStringType().optional().describe("WebAuthn challenge string")
});
var SsoStatusResponse = z24.object({
  enabled: z24.boolean().describe("Whether SSO is enabled for this instance"),
  enforced: z24.boolean().describe("Whether SSO is required for all users"),
  username_from_provider: z24.boolean().describe("Whether each SSO sign-in sets the username from the provider, so SSO accounts cannot change it"),
  display_name: z24.string().nullable().describe("Display name of the SSO provider"),
  button_label: z24.string().nullable().describe("Text for the SSO sign-in button, or null when the client shows its default label"),
  redirect_uri: z24.string().describe("OAuth redirect URI for SSO"),
  provider_trait: z24.string().optional().describe("User trait that marks an account as linked to the current SSO provider")
});
var SsoStartResponse = z24.object({
  authorization_url: z24.string().describe("URL to redirect user to for SSO authentication"),
  state: z24.string().describe("State parameter for CSRF protection"),
  redirect_uri: z24.string().describe("OAuth redirect URI used for the SSO provider callback"),
  client_binding: z24.string().describe("Secret the client keeps and sends back with the code and state to complete this sign-in")
});
var AuthTokenWithUserIdResponse = z24.object({
  token: z24.string().describe("Authentication token for API requests"),
  user_id: SnowflakeStringType.describe("ID of the authenticated user"),
  user: UserPartialResponse.describe("Partial user data for the authenticated account"),
  device_proof: z24.string().optional().describe(
    "Opaque value to keep beside this account and send on later sign-ins from this device. It is not a credential"
  )
});
var AuthRegistrationPendingApprovalResponse = z24.object({
  registration_pending_approval: z24.literal(true).describe("Registration succeeded and is waiting for admin approval"),
  user_id: SnowflakeStringType.describe("ID of the registered account waiting for approval")
});
var AuthMfaRequiredResponse = z24.object({
  mfa: z24.literal(true).describe("Indicates MFA is required to complete authentication"),
  ticket: z24.string().describe("MFA ticket to use when completing MFA verification"),
  allowed_methods: z24.array(z24.string()).max(10).describe("List of allowed MFA methods"),
  totp: z24.boolean().describe("Whether TOTP authenticator MFA is available"),
  webauthn: z24.boolean().describe("Whether WebAuthn security key MFA is available"),
  backup_codes: z24.boolean().describe("Whether the account has at least one unconsumed backup code")
});
var AuthLoginResponse = z24.union([AuthTokenWithUserIdResponse, AuthMfaRequiredResponse]);
var SsoRedirectField = {
  redirect_to: z24.string().describe("URL to redirect the user to after completion")
};
var SsoCompleteResponse = z24.union([
  AuthTokenWithUserIdResponse.extend(SsoRedirectField),
  AuthMfaRequiredResponse.extend(SsoRedirectField),
  z24.object({
    linked: z24.literal(true).describe("The SSO identity is now connected to the account that started the link")
  }).extend(SsoRedirectField)
]);
var RecoverAccountRequest = z24.object({
  login: LoginIdentifierType.describe("Username of the account to recover"),
  recovery_key: createStringType(1, 128).describe("Recovery key from the recovery kit. Spaces and dashes are ignored"),
  password: PasswordType.describe("New password to set")
});
var RecoveryKitIssuedFields = {
  recovery_key: z24.string().describe(
    "New recovery key as 8 groups of 4 joined by dashes. It replaces the one just used and is shown only once"
  ),
  recovery_kit_created_at: z24.iso.datetime().describe("ISO 8601 timestamp when the new recovery kit was created")
};
var RecoverAccountResponse = z24.union([
  AuthTokenWithUserIdResponse.extend(RecoveryKitIssuedFields),
  AuthMfaRequiredResponse.extend(RecoveryKitIssuedFields)
]);
var AuthRegisterSuccessResponse = AuthTokenWithUserIdResponse.extend({
  entry: GuildEntryResult.nullable().optional().describe("Community to open next, from an invite used during sign-up")
});
var AuthRegisterResponse = z24.union([AuthRegisterSuccessResponse, AuthRegistrationPendingApprovalResponse]);
var AuthSessionLocation = z24.object({
  city: z24.string().nullish().describe("The city name reported by the client"),
  region: z24.string().nullish().describe("The region reported by the client"),
  country: z24.string().nullish().describe("The country reported by the client")
});
var AuthSessionClientInfo = z24.object({
  platform: z24.string().nullish().describe("The platform reported by the client"),
  os: z24.string().nullish().describe("The operating system reported by the client"),
  browser: z24.string().nullish().describe("The browser reported by the client"),
  device: z24.enum(["mobile", "desktop"]).describe("Device class of the session, decided by the server"),
  location: AuthSessionLocation.nullish().describe("The geolocation data sent by the client")
});
var AuthSessionResponse = z24.object({
  id_hash: z24.string().describe("The base64url-encoded session id hash"),
  client_info: AuthSessionClientInfo.nullish().describe("Client metadata recorded for this session"),
  masked_ip: z24.string().nullable().describe("Semi-redacted IP address recorded for this session"),
  approx_last_used_at: z24.iso.datetime().nullish().describe("Approximate timestamp of the last session activity"),
  current: z24.boolean().describe("Whether this is the current session making the request")
});
var AuthSessionsResponse = z24.array(AuthSessionResponse);
var WebAuthnAuthenticationOptionsResponse = WebAuthnAuthenticationOptions.omit({
  hints: true,
  extensions: true
});
var UsernameSuggestionsResponse = z24.object({
  suggestions: z24.array(z24.string()).max(20).describe("List of suggested usernames")
});
var UsernameAvailabilityResponse = z24.object({
  available: z24.boolean().describe("Whether no other account holds this username")
});
var DESKTOP_HANDOFF_RETURN_URI_PATTERN = /^fluxer(?:-canary|-development)?:\/\/handoff$/u;
var DesktopHandoffReturnMethod = z24.enum(["deep_link", "code"]);
var HandoffInitiateRequest = z24.object({
  return_uri: createStringType(1, 64).refine((value) => DESKTOP_HANDOFF_RETURN_URI_PATTERN.test(value), ValidationErrorCodes.INVALID_FORMAT).optional().describe("Deep link the approving browser opens to return the sign-in to the initiating desktop app")
}).nullish();
var HandoffInitiateResponse = z24.object({
  code: z24.string().describe("Handoff code to share with the receiving device"),
  expires_at: z24.iso.datetime().describe("ISO 8601 timestamp when the handoff code expires"),
  poll_secret: z24.string().optional().describe("Secret the initiating device must present to retrieve the token"),
  return_method: DesktopHandoffReturnMethod.optional().describe(
    "deep_link when the approving browser will hand the sign-in back through the return deep link, code otherwise"
  )
});
var HandoffInfoClientInfo = z24.object({
  platform: z24.string().nullish().describe("The platform of the requesting device"),
  os: z24.string().nullish().describe("The operating system of the requesting device"),
  device: z24.enum(["mobile", "desktop"]).describe("Device class of the requesting device, decided by the server"),
  location: AuthSessionLocation.nullish().describe("The approximate location of the requesting device")
});
var HandoffInfoResponse = z24.object({
  status: z24.string().describe("Current status of the handoff (pending, expired)"),
  client_info: HandoffInfoClientInfo.nullish().describe("Client information of the initiating device"),
  return_method: DesktopHandoffReturnMethod.optional().describe(
    "How the approving browser hands the sign-in back. deep_link opens the initiating app, code relies on the user comparing the code"
  )
});
var HandoffStatusResponse = z24.object({
  status: z24.string().describe("Current status of the handoff (pending, completed, denied, expired)"),
  token: z24.string().nullish().describe("Authentication token if handoff is complete"),
  user_id: SnowflakeStringType.nullish().describe("User ID if handoff is complete"),
  user: UserPartialResponse.nullish().describe("Partial user data if handoff is complete")
});
var SsoStartRequest = z24.object({
  redirect_to: createStringType(0, 2048).nullish().describe("URL to redirect to after SSO completion"),
  redirect_uri: createStringType(0, 2048).nullish().describe("OAuth redirect URI to use for the SSO provider callback")
});
var SsoCompleteRequest = z24.object({
  code: createStringType(1, 4096).describe("Authorization code from the SSO provider"),
  state: createStringType(1, 4096).describe("State parameter for CSRF protection"),
  client_binding: createStringType(1, 128).nullish().describe("The client_binding returned by SSO start. Required except for the mobile app callback")
});
var MfaTotpRequest = z24.object({
  code: createStringType().describe("The TOTP code from the authenticator app"),
  ticket: createStringType().describe("The MFA ticket from the login response")
});
var MfaTicketRequest = z24.object({
  ticket: createStringType().describe("The MFA ticket from the login response")
});
var AuthorizeIpRequest = z24.object({
  token: createStringType().describe("The IP authorization token from email")
});
var SignInLinkRequest = z24.object({
  token: createStringType().describe("The token from the sign-in link")
});
var IpAuthorizationPollQuery = z24.object({
  ticket: createStringType().describe("The IP authorization ticket")
});
var IpAuthorizationPollResponse = z24.object({
  completed: z24.boolean().describe("Whether the IP authorization has been completed"),
  token: z24.string().nullish().describe("Authentication token if authorization is complete"),
  user_id: SnowflakeStringType.nullish().describe("User ID if authorization is complete"),
  user: UserPartialResponse.nullish().describe("Partial user data if authorization is complete")
});
var WebAuthnAuthenticateRequest = z24.object({
  response: WebAuthnAuthenticationResponse.describe("WebAuthn authentication response"),
  challenge: createStringType().describe("The challenge string from authentication options")
});
var WebAuthnMfaRequest = z24.object({
  response: WebAuthnAuthenticationResponse.describe("WebAuthn authentication response"),
  challenge: createStringType().describe("The challenge string from authentication options"),
  ticket: createStringType().describe("The MFA ticket from the login response")
});
var HandoffCompleteRequest = z24.object({
  code: createStringType().describe("The handoff code from the initiating session"),
  token: createStringType().optional().describe("The authentication token to transfer"),
  user_id: createStringType().describe("The user ID associated with the authenticated session"),
  return_method: DesktopHandoffReturnMethod.optional().describe(
    "deep_link returns a one-time grant the initiating app must present, code releases the token to the poll secret alone"
  )
});
var HandoffCodeParam = z24.object({
  code: createStringType().describe("The handoff code")
});
var HandoffCompleteResponse = z24.object({
  return_url: z24.string().describe("Deep link that returns the sign-in to the initiating app, with its one-time grant")
});
var HandoffStatusRequest = z24.object({
  poll_secret: createStringType().describe("The poll secret issued when the handoff was initiated"),
  grant: createStringType(1, 128).optional().describe("The one-time grant delivered to the app through the deep link")
});
var HandoffCancelRequest = z24.object({
  poll_secret: createStringType().describe("The poll secret issued when the handoff was initiated")
});
var EnableMfaTotpRequest = z24.object({
  secret: createStringType(1, 256).describe("The TOTP secret key"),
  code: createStringType(1, 32).describe("The TOTP verification code")
}).extend(SudoVerificationSchema.shape);
var DisableTotpRequest = z24.object({
  code: createStringType(1, 32).describe("The TOTP code to verify"),
  password: PasswordType.optional().describe("Account password for verification")
}).extend(SudoVerificationSchema.shape);
var MfaBackupCodesRequest = z24.object({
  regenerate: z24.boolean().describe("Whether to regenerate backup codes"),
  password: PasswordType.optional().describe("Account password for verification")
}).extend(SudoVerificationSchema.shape);
var MfaBackupCodeResponse = z24.object({
  code: z24.string().describe("The backup code"),
  consumed: z24.boolean().describe("Whether the code has been used")
});
var MfaBackupCodesResponse = z24.object({
  backup_codes: z24.array(MfaBackupCodeResponse).describe("List of backup codes")
});
var MfaBackupCodesChallengeStartResponse = z24.object({
  ticket: z24.string().describe("Ticket for backup codes challenge actions"),
  code_expires_at: z24.string().describe("ISO8601 timestamp when the verification code expires"),
  resend_available_at: z24.string().describe("ISO8601 timestamp when the code can be resent")
});
var MfaBackupCodesChallengeResendRequest = z24.object({
  ticket: createStringType().describe("Backup codes challenge ticket identifier")
});
var MfaBackupCodesChallengeVerifyRequest = MfaBackupCodesChallengeResendRequest.extend({
  code: createStringType().describe("Verification code sent to the email address")
});
var MfaBackupCodesChallengeVerifyResponse = MfaBackupCodesResponse.extend({
  verification_proof: z24.string().describe("Proof token authorizing backup code regeneration on this ticket")
});
var MfaBackupCodesChallengeRegenerateRequest = MfaBackupCodesChallengeResendRequest.extend({
  verification_proof: createStringType().describe("Proof token obtained from verifying the email code")
});
var WebAuthnCredentialResponse = z24.object({
  id: z24.string().describe("The credential ID"),
  name: z24.string().describe("User-assigned name for the credential"),
  created_at: z24.string().describe("When the credential was registered"),
  last_used_at: z24.string().nullable().describe("When the credential was last used"),
  rp_id: z24.string().describe("Relying party ID the passkey belongs to")
});
var WebAuthnCredentialListResponse = z24.array(WebAuthnCredentialResponse);
var WebAuthnChallengeResponse = z24.looseObject({
  challenge: z24.string().describe("The WebAuthn challenge")
});
var WebAuthnRegisterRequest = z24.object({
  response: WebAuthnRegistrationResponse.describe("WebAuthn registration response"),
  challenge: createStringType(1, 1024).describe("The challenge from registration options"),
  name: createStringType(1, 100).describe("User-assigned name for the credential")
});
var WebAuthnCredentialUpdateRequest = z24.object({
  name: createStringType(1, 100).describe("New name for the credential")
}).extend(SudoVerificationSchema.shape);
var WebAuthnTwoFactorRequest = z24.object({
  enabled: z24.boolean().describe("Whether registered passkeys count as a second factor when logging in")
}).extend(SudoVerificationSchema.shape);
var WebAuthnTwoFactorResponse = z24.object({
  user: UserPrivateResponse.describe("The updated account"),
  backup_codes: z24.array(MfaBackupCodeResponse).nullable().describe("Backup codes minted by this call, or null when none were minted")
});
var SudoMfaMethodsResponse = z24.object({
  totp: z24.boolean().describe("Whether TOTP is enabled"),
  webauthn: z24.boolean().describe("Whether the account has at least one registered WebAuthn credential"),
  backup_codes: z24.boolean().describe("Whether the account has at least one unconsumed backup code"),
  has_mfa: z24.boolean().describe("Whether the account can satisfy a sudo mode challenge"),
  email_code: z24.boolean().optional().describe("Whether a code sent to the confirmed email address can verify the account, for accounts without MFA"),
  password: z24.boolean().optional().describe("Whether the account password can verify the account")
});
var LogoutAuthSessionsWithVerificationRequest = LogoutAuthSessionsRequest.extend(SudoVerificationSchema.shape);
var DeviceProofType = createStringType(1, 128).describe("device_proof from an earlier sign-in on this device");
var IdentifyRequest = z24.object({
  email: EmailType.optional().describe(
    "Email address to sign in or sign up with, on instances that sign in with an email"
  ),
  login: UsernameType.optional().describe("Username to sign in or sign up with, on username instances"),
  device_proof: DeviceProofType.optional(),
  registration_url_code: createStringType(1, 128).nullish().describe("Admin-issued registration URL code, for sign-ups")
});
var IdentifyResponse = z24.object({
  ticket: z24.string().describe("Opaque ticket for the next step, valid for 15 minutes"),
  account: z24.enum(["existing", "new"]).describe("Whether an account already uses this address"),
  sign_in_method: z24.enum(["password", "code"]).nullable().describe(
    "How the existing account signs in: password for an account that has a password, code for one without. Null when account is new"
  ),
  registration: z24.object({
    mode: z24.enum(["open", "approval", "closed"]).describe("How new accounts are admitted"),
    consent_required: z24.boolean().describe("Whether sign-up needs agreement to the terms and privacy policy"),
    requires_password: z24.boolean().describe("Whether sign-up needs a password because email codes are off"),
    instant_account_availability: InstantAccountAvailabilitySchema.optional().describe(
      "Whether an account can be created from just a display name, taking the registration URL code into account"
    )
  }).nullable().describe("Sign-up details, present when account is new")
});
var EmailCodeSendRequest = z24.object({
  ticket: createStringType(1, 128).describe("Ticket from POST /auth/identify"),
  registration_url_code: createStringType(1, 128).nullish().describe("Admin-issued registration URL code, for sign-ups")
});
var EmailCodeSendResponse = z24.object({
  purpose: z24.enum(["sign_in", "sign_up"]).describe("Whether the code signs in or creates an account"),
  code_expires_at: z24.iso.datetime().describe("When the emailed code stops working"),
  resend_available_at: z24.iso.datetime().describe("When another code can be requested")
});
var EmailCodeVerifyRequest = z24.object({
  ticket: createStringType(1, 128).describe("Ticket from POST /auth/identify"),
  code: SixDigitCodeType.describe("The 6-digit code from the email"),
  consent: z24.boolean().optional().describe(
    "For sign-ups, whether the person submitted the step that says creating the account accepts the terms of service. Must be true when the instance publishes terms or a privacy policy"
  ),
  registration_url_code: createStringType(1, 128).nullish().describe("Admin-issued registration URL code, for sign-ups"),
  invite_code: createStringType(0, 256).nullish().describe("Invite to open after the date of birth step, for sign-ups"),
  username: UsernameType.optional().describe("For sign-ups, the username for the new account. Ignored when signing in"),
  global_name: GlobalNameType.optional().describe(
    "For sign-ups, the display name shown to other people. Ignored when signing in"
  )
});
var EmailCodeVerifyResponse = z24.union([
  AuthRegisterSuccessResponse,
  AuthMfaRequiredResponse,
  AuthRegistrationPendingApprovalResponse
]);
var AccountHandoffRequest = z24.object({
  global_name: GlobalNameType.describe(
    "Display name for the new account. The username is derived from it and given a tag on the server"
  ),
  nonce_hash: z24.string().regex(/^[0-9a-f]{64}$/u).describe("Hex SHA-256 of the nonce the browser keeps until redeeming"),
  locale: z24.string().min(2).max(16).optional().describe("Locale of the page the account was created from"),
  registration_url_code: createStringType(1, 128).nullish().describe("Admin-issued registration URL code, for sign-ups")
});
var AccountHandoffResponse = z24.object({
  handoff_code: z24.string().describe("Single-use code to redeem in the app within 15 minutes")
});
var AccountHandoffRedeemRequest = z24.object({
  handoff_code: z24.string().regex(/^[A-Za-z0-9_-]{43}$/u).describe("Code from POST /auth/register/handoff"),
  nonce: z24.string().regex(/^[A-Za-z0-9_-]{16,256}$/u).describe("The nonce whose hash was sent with the handoff"),
  consent: z24.boolean().optional().describe(
    "Whether the person submitted the step that says creating the account accepts the terms of service. Must be true when the instance publishes terms or a privacy policy"
  ),
  global_name: GlobalNameType.optional().describe(
    "Display name for the new account, when the person changed it in the app. Defaults to the one sent with the handoff"
  )
});
var CaptchaChallengeResponse = z24.object({
  captcha_provider: CaptchaProviderSchema.describe("Captcha the next request must solve"),
  altcha_challenge: z24.record(z24.string(), z24.unknown()).optional().describe("ALTCHA challenge to solve")
});

// ../packages/schema/src/domains/instance/InstanceSchemas.ts
import { z as z25 } from "zod";
var LimitFilterResponse = z25.object({
  traits: z25.array(z25.string()).optional().describe("Trait filters for this limit rule"),
  guildFeatures: z25.array(z25.string()).optional().describe("Guild feature filters for this limit rule")
});
var LimitRuleResponse = z25.object({
  id: z25.string().describe("Unique identifier for this limit rule"),
  filters: LimitFilterResponse.optional().describe("Filters that determine when this rule applies"),
  overrides: z25.record(z25.string(), z25.number()).describe("Map of limit keys to their override values (differences from defaults)")
});
var LimitConfigResponse = z25.object({
  version: z25.literal(2).describe("Wire format version"),
  traitDefinitions: z25.array(z25.string()).describe('Available trait definitions (e.g., "premium")'),
  rules: z25.array(LimitRuleResponse).describe("Array of limit rules to evaluate"),
  defaultsHash: z25.string().describe("Hash of the default limit values for cache invalidation")
});
var InstanceBrandingSchema = z25.object({
  product_name: z25.string().describe("Public product name shown by client applications"),
  icon_url: z25.string().nullable().describe("Optional image URL for the full application icon"),
  symbol_url: z25.string().nullable().describe("Optional image URL for the compact application symbol"),
  logo_url: z25.string().nullable().describe("Optional image URL for the application logo"),
  wordmark_url: z25.string().nullable().describe("Optional image URL for the application wordmark"),
  favicon_url: z25.string().nullable().describe("Optional favicon URL for browser metadata"),
  favicon_dark_url: z25.string().nullable().describe("Optional favicon URL a self-hosted instance shows when the browser uses a dark color scheme"),
  theme_color: z25.string().nullable().describe("Optional browser theme color"),
  status_page_url: z25.string().nullable().describe("Optional public status page URL"),
  status_page_instatus: z25.boolean().describe(
    "Whether the server detected that the status page is an Instatus page that clients can read current incidents from"
  ),
  status_page_incident_history_url: z25.string().nullable().describe("Optional public status page incident history URL"),
  premium_product_name: z25.string().describe("Name of the premium tier shown by client applications"),
  premium_info_url: z25.string().nullable().describe("Optional absolute URL of a page describing the premium tier"),
  sign_in_backdrop_url: z25.string().nullable().describe("Optional image URL drawn behind the sign-in card on a self-hosted instance"),
  premium_page_color: z25.string().nullable().describe("Optional hex color a self-hosted instance uses to recolor its premium page"),
  premium_showcase_expressions_url: z25.string().nullable().describe(
    'Optional image a self-hosted instance shows next to the "Your emojis, everywhere" card on its premium page'
  ),
  premium_showcase_profile_url: z25.string().nullable().describe(
    'Optional image a self-hosted instance shows next to the "A profile that stands out" card on its premium page'
  ),
  premium_showcase_stream_url: z25.string().nullable().describe(
    'Optional image a self-hosted instance shows next to the "Stream in 4K at 60 FPS" card on its premium page'
  ),
  premium_showcase_upload_url: z25.string().nullable().describe(
    "Optional image a self-hosted instance shows next to the card about file size limits on its premium page"
  ),
  custom_css: z25.string().nullable().describe(
    "Optional stylesheet a self-hosted instance applies to its web and desktop app, including on sign-in pages"
  ),
  upload_limit_message: z25.string().nullable().describe(
    "Optional Markdown a self-hosted instance shows when a file is over the upload limit, in place of the default note"
  ),
  trusted_domains: z25.array(z25.string()).describe(
    "Extra domains the instance trusts, so links to them open without a warning. Each entry is a hostname, or a hostname with a *. prefix that also matches its subdomains"
  )
}).describe("Branding values safe to expose to clients");
var AccountIdentityLockReasonSchema = createNamedStringLiteralUnion(
  [
    [
      AccountIdentityLockReasons.SETUP_CONFIGURED,
      "SETUP_CONFIGURED",
      "The instance configuration marks setup as finished"
    ],
    [
      AccountIdentityLockReasons.EXISTING_INSTANCE,
      "EXISTING_INSTANCE",
      "The instance was in use before username sign-in existed, so it stays on email"
    ],
    [AccountIdentityLockReasons.ADMIN_EXISTS, "ADMIN_EXISTS", "The instance already has an administrator"],
    [AccountIdentityLockReasons.ACCOUNTS_EXIST, "ACCOUNTS_EXIST", "The instance already has accounts"]
  ],
  "Why the sign-in method can no longer change"
);
var INSTALL_METHODS = ["rexctl", "systemd", "helm", "compose", "docker", "podman", "container"];
var InstanceSetupSchema = z25.object({
  configured: z25.boolean().describe("Whether the instance administrator has completed initial setup"),
  admin_url: z25.string().nullable().describe("Admin panel URL to continue instance setup"),
  account_identity_locked: z25.boolean().optional().describe(
    "Present only while a self-hosted instance is unconfigured. True when the sign-in method can no longer change"
  ),
  account_identity_lock_reason: AccountIdentityLockReasonSchema.nullable().optional().describe(
    "Present only while a self-hosted instance is unconfigured. Why the sign-in method can no longer change, or null while it still can"
  ),
  setup_token_required: z25.boolean().optional().describe(
    "Present only while a self-hosted instance is unconfigured. True when registration needs the setup token"
  ),
  install_method: z25.enum(INSTALL_METHODS).nullable().optional().describe(
    "Present only while a self-hosted instance is unconfigured. How Zuno was installed, or null when it is unknown"
  ),
  setup_command: z25.string().nullable().optional().describe(
    "Present only while a self-hosted instance is unconfigured. The terminal command that prints the setup token on this install, or null when it is unknown"
  )
}).describe("Initial setup state for self-hosted instances");
var InstanceLegalSchema = z25.object({
  terms_url: z25.string().nullable().describe("Optional public terms of service URL for account registration"),
  privacy_url: z25.string().nullable().describe("Optional public privacy policy URL for account registration"),
  guidelines_url: z25.string().nullable().describe("Optional public community guidelines URL linked from reporting and enforcement notices")
}).describe("Optional legal and policy document URLs shown to users");
var InstanceAppRegistrationSchema = z25.object({
  collect_date_of_birth: z25.boolean().describe("Whether public registration collects and validates date of birth")
}).describe("Public registration field collection policy");
var InstanceAppPublicSchema = z25.object({
  branding: InstanceBrandingSchema,
  setup: InstanceSetupSchema,
  legal: InstanceLegalSchema,
  registration: InstanceAppRegistrationSchema
});
var InstanceEndpointsSchema = z25.object({
  api: z25.string().describe("Base URL for authenticated API requests"),
  api_client: z25.string().describe("Base URL for client API requests"),
  api_public: z25.string().describe("Base URL for public API requests"),
  api_transport: z25.string().optional().describe("Base URL that official desktop clients send API requests to instead of api_client"),
  gateway: z25.string().describe("WebSocket URL for the gateway"),
  media: z25.string().describe("Base URL for the media proxy"),
  upload_relay: z25.string().optional().describe("Base URL for proxied attachment and preview uploads"),
  static_cdn: z25.string().describe("Base URL for static assets (avatars, emojis, etc.)"),
  marketing: z25.string().describe("Base URL for the marketing website"),
  docs: z25.string().optional().describe("Base URL for the documentation website"),
  admin: z25.string().describe("Base URL for the admin panel"),
  invite: z25.string().describe("Base URL for invite links"),
  gift: z25.string().describe("Base URL for gift links"),
  webapp: z25.string().describe("Base URL for the web application")
}).describe("Endpoint URLs for various services");
var InstanceCaptchaSchema = z25.object({
  provider: CaptchaProviderSchema.describe("Captcha provider (altcha or none)")
}).describe("Captcha configuration");
var AccountIdentityModeSchema = createNamedStringLiteralUnion(
  [
    [AccountIdentityModes.EMAIL, "EMAIL", "People sign in with an email address"],
    [AccountIdentityModes.USERNAME, "USERNAME", "People sign in with a username and no email is collected"]
  ],
  "How people identify themselves when they sign in"
);
var TagStyleSchema = createNamedStringLiteralUnion(
  [
    [TagStyles.NONE, "NONE", "Usernames are unique and shown without a tag"],
    [TagStyles.RANDOM, "RANDOM", "Every account gets a random tag"]
  ],
  "How usernames are tagged"
);
var InstanceFeaturesSchema = z25.object({
  voice_enabled: z25.boolean().describe("Whether voice/video calling is enabled"),
  stripe_enabled: z25.boolean().describe("Whether premium purchases through Stripe are available"),
  premium_enabled: z25.boolean().describe("Whether this instance has a premium tier, so premium status, gifts and perks apply"),
  stripe_serviceable: z25.boolean().describe("Whether existing Stripe subscriptions can be managed, cancelled and billed on this instance"),
  self_hosted: z25.boolean().describe("Whether this is a self-hosted instance"),
  presigned_attachment_uploads: z25.boolean().describe("Whether clients can request presigned attachment upload URLs"),
  proxy_attachments_through_api: z25.boolean().optional().describe("Whether attachment links point at the API and need the viewer to be signed in. Missing means false"),
  emails_enabled: z25.boolean().describe("Whether the instance sends emails (verification, password reset, etc.)"),
  phone_verification_enabled: z25.boolean().describe("Deprecated. Always false."),
  discovery_enabled: z25.boolean().optional().describe("Whether the Explore community directory is available. Missing means true"),
  desktop_modules_enabled: z25.boolean().optional().describe("Whether desktop clients may load downloadable modules"),
  account_deletion_grace_period_hours: z25.number().int().min(1).max(8760).optional().describe("Hours between a deletion request and the permanent deletion of the account"),
  account_identity: AccountIdentityModeSchema.optional().describe(
    "How people sign in on this instance. Clients treat a missing value as email"
  ),
  tag_style: TagStyleSchema.optional().describe("How usernames are tagged. Clients treat a missing value as random"),
  identifier_first: z25.boolean().optional().describe("Whether clients show the single sign-in entry that starts with an email. Missing means false"),
  instant_accounts: z25.boolean().optional().describe("Whether accounts can be created without an email, from a display name. Missing means false"),
  email_codes: z25.boolean().optional().describe("Whether the instance can send sign-in and verification codes by email. Missing means false"),
  date_of_birth_step: z25.boolean().optional().describe(
    "Whether accounts enter their date of birth in a step after they are created, so sign-up never asks for it. Missing means false"
  ),
  instant_account_availability: InstantAccountAvailabilitySchema.optional().describe(
    "Whether accounts can be created from just a display name through public sign-up, and why not. Missing means instant_accounts decides"
  ),
  interaction_tier: InteractionTierModeSchema.optional().describe(
    "Which limits apply to accounts that have not finished setting up. Missing means legacy"
  ),
  guild_join_gate: GuildJoinGateSchema.optional().describe(
    "When joining a community needs a finished account while interaction_tier is enforced. Missing means always"
  ),
  email_delivery_state: EmailDeliveryStateSchema.optional().describe(
    "Whether the instance sends email, and why not. Missing means emails_enabled decides"
  ),
  verification_basis: EffectiveVerificationBasisSchema.optional().describe(
    "What an account needs to finish setting up right now. Missing means confirmed_email while emails_enabled, otherwise local_credential"
  )
}).describe("Feature flags for this instance");
var InstanceGifSchema = z25.object({
  provider: z25.string().describe("Stable machine name of the active GIF provider."),
  display_name: z25.string().describe("Human-readable provider name shown in the UI"),
  attribution_required: z25.boolean().describe('Whether the client must show a "Powered by \u2026" watermark for this provider')
}).describe("GIF provider configuration for clients");
var InstanceSsoSchema = SsoStatusResponse.extend({
  available: z25.boolean().optional().describe("Whether an SSO provider is configured for this instance")
}).describe("Single sign-on configuration");
var InstanceRegistrationModeSchema = createNamedStringLiteralUnion(
  [
    [RegistrationModes.OPEN, "open", "Anyone can register"],
    [RegistrationModes.APPROVAL, "approval", "Anyone can register, but admins must approve new accounts"],
    [RegistrationModes.CLOSED, "closed", "Public registration is closed"]
  ],
  "Registration mode"
);
var InstanceRegistrationSchema = z25.object({
  mode: InstanceRegistrationModeSchema.describe("Public registration mode for this instance"),
  admin_registration_urls_enabled: z25.boolean().describe("Whether admin-issued registration URLs are accepted")
}).describe("Registration policy for this instance");
var InstanceCommunitySchema = z25.object({
  single_community: z25.boolean().describe("Whether this instance runs as a single community that every user automatically joins"),
  single_community_guild_id: z25.string().nullable().describe("The stock community guild ID when single-community mode is enabled"),
  direct_messages_disabled: z25.boolean().describe("Whether direct messages are disabled instance-wide"),
  friends_disabled: z25.boolean().optional().describe("Whether friend requests are disabled instance-wide. Missing means direct_messages_disabled decides"),
  personal_notes_enabled: z25.boolean().optional().describe("Whether people can use personal notes. Missing means they can"),
  guild_create_access: z25.boolean().describe(
    "Whether every account can create communities. When false, only admins and accounts granted the feature_guild_create limit can"
  )
}).describe("Community topology and direct-message policy for this instance");
var InstanceConnectionProviderSchema = z25.object({
  id: z25.string().describe("Provider id used in connection routes"),
  name: z25.string().describe("Name of the provider shown to people"),
  icon_url: z25.string().nullable().describe("Media proxy URL of the provider icon")
}).describe("A profile connection provider set up by the instance");
var InstanceServicesSchema = z25.object({
  gif_enabled: z25.boolean().describe("Whether the GIF picker is enabled for this instance"),
  youtube_enabled: z25.boolean().describe("Whether YouTube link enrichment is enabled for this instance"),
  bluesky_enabled: z25.boolean().describe("Whether Bluesky profile connections are enabled for this instance"),
  connection_providers: z25.array(InstanceConnectionProviderSchema).describe("OAuth and OpenID Connect providers people can connect to their profile on this instance")
}).describe("Optional third-party service integrations enabled for this instance");
var InstancePushDeliveryModeSchema = z25.enum(["direct", "external_relay", "hybrid"]);
var InstancePushSchema = z25.object({
  public_vapid_key: z25.string().nullable().describe("VAPID public key for web push notifications"),
  delivery_mode: InstancePushDeliveryModeSchema.optional().describe("How push notifications reach devices"),
  event_resolution_path: z25.string().optional().describe("API path clients call to resolve the payload of a push event"),
  external_relay_url: z25.string().nullable().optional().describe("URL of the external push relay, if any"),
  relay_signing_key_hashes: z25.array(z25.string()).nullable().optional().describe("Hashes of the keys the external push relay signs with")
}).describe("Push notification configuration");
var InstanceAgePolicyActionSchema = z25.enum(["restrict", "block"]);
var InstanceAgePolicyGeoSchema = z25.object({
  country_code: z25.string().describe("ISO 3166-1 alpha-2 country code"),
  region_code: z25.string().nullable().describe("ISO 3166-2 subdivision code, or null for the whole country"),
  action: InstanceAgePolicyActionSchema.describe(
    "`restrict` when media in 18+ channels is blurred by default. `block` is never sent and is kept for older apps"
  )
}).describe("Age policy for one region");
var InstanceAgePolicySchema = z25.object({
  geos: z25.array(InstanceAgePolicyGeoSchema).describe("Regions with an age policy")
}).describe("Regional age policy for this instance");
var InstanceNoticeSchema = z25.object({
  id: z25.string().describe("Changes whenever the notice text changes, so clients can remember a dismissal"),
  message: z25.string().describe("Notice text written by the instance administrator"),
  url: z25.string().nullable().describe("Optional link shown with the notice"),
  starts_at: z25.iso.datetime().nullable().describe("When clients start showing the notice, or null for now"),
  ends_at: z25.iso.datetime().nullable().describe("When clients stop showing the notice, or null for no end")
}).describe("Notice from the instance administrator shown to everyone, such as planned maintenance");
var InstanceGuildBadgeSchema = z25.object({
  id: SnowflakeStringType.describe("The ID of the badge, as listed in badge_ids of a community"),
  name: z25.string().describe("The name of the badge"),
  description: z25.string().nullable().describe("Text shown under the name when hovering over the badge, or null"),
  asset_url: z25.string().describe("URL of the badge image, served as WebP by the media proxy"),
  href: z25.string().nullable().describe("URL opened when the badge is clicked, or null"),
  position: CustomBadgePositionType.optional()
});
var InstanceBadgeSchema = InstanceGuildBadgeSchema.extend({ position: CustomBadgePositionType });
var CustomBadgesVersionType = z25.string().max(64).describe("Version of the badge catalog. It changes whenever a badge is created, edited, deleted or moved");
var InstanceBadgesQuery = z25.object({
  ids: z25.string().regex(new RegExp(`^[0-9]{1,20}(?:,[0-9]{1,20}){0,${CUSTOM_BADGE_LOOKUP_IDS_MAX - 1}}$`)).optional().describe(
    `Up to ${CUSTOM_BADGE_LOOKUP_IDS_MAX} badge IDs separated by commas. Only these badges are returned. Cannot be sent with after`
  ),
  after: CustomBadgeCursorType.optional(),
  limit: createQueryIntegerType({
    defaultValue: CUSTOM_BADGE_PAGE_LIMIT_DEFAULT,
    minValue: 1,
    maxValue: CUSTOM_BADGE_PAGE_LIMIT_MAX
  }).describe(`Most badges to return, from 1 to ${CUSTOM_BADGE_PAGE_LIMIT_MAX}. Not used with ids`),
  version: CustomBadgesVersionType.optional().describe(
    "The catalog version the client already holds. When it is the current version the response can be cached for a day"
  )
});
var InstanceBadgesResponse = z25.object({
  version: CustomBadgesVersionType,
  badges: z25.array(InstanceGuildBadgeSchema.required({ position: true })).max(CUSTOM_BADGE_PAGE_LIMIT_MAX).describe("Community badges in display order. IDs that are unknown or deleted are left out"),
  next: CustomBadgeCursorType.nullable().describe(
    "Pass this as after to get the next page, or null on the last page and for a lookup by ids"
  )
});
var BuiltInGuildBadgeImageType = z25.string().nullable().describe("URL of the image this instance shows for the badge, or null to use the built-in artwork");
var InstanceBuiltInGuildBadgeImagesSchema = z25.object({
  verified: BuiltInGuildBadgeImageType,
  partnered: BuiltInGuildBadgeImageType,
  discoverable: BuiltInGuildBadgeImageType
});
var InstanceHiddenBuiltInGuildBadgesSchema = z25.array(z25.enum(BUILT_IN_GUILD_BADGE_KINDS)).max(BUILT_IN_GUILD_BADGE_KINDS.length).describe(
  "Built-in community badges this instance does not show. The community keeps the feature, such as being listed in discovery"
);
var WellKnownFluxerResponse = z25.object({
  codename: z25.string().optional().describe("Protocol generation spoken by this instance"),
  api_code_version: z25.number().int().describe("Version of the API server code"),
  version: z25.string().optional().describe("Release version of the server, such as 2026.1201.31153, or dev for a local build"),
  endpoints: InstanceEndpointsSchema,
  captcha: InstanceCaptchaSchema,
  features: InstanceFeaturesSchema,
  gif: InstanceGifSchema,
  sso: InstanceSsoSchema,
  registration: InstanceRegistrationSchema,
  community: InstanceCommunitySchema,
  services: InstanceServicesSchema,
  limits: LimitConfigResponse.describe("Limit configuration with rules and trait definitions"),
  push: InstancePushSchema,
  app_public: InstanceAppPublicSchema.describe("Public application configuration for client-side features"),
  age_policy: InstanceAgePolicySchema,
  notice: InstanceNoticeSchema.nullable().optional().describe("Notice from the instance administrator, or null when there is none"),
  domain_migration: DomainMigrationDiscoveryResponse.optional().describe(
    "Web domain migration switch and anonymous rollout, only acted on by official instance clients"
  ),
  guild_badges: z25.array(InstanceGuildBadgeSchema).max(DISCOVERY_GUILD_BADGE_LIMIT).optional().describe(
    `The first ${DISCOVERY_GUILD_BADGE_LIMIT} custom badges that communities on this instance can show next to their name, in display order. GET /instance/badges serves every badge`
  ),
  guild_badges_partial: z25.boolean().optional().describe("True when the instance has more community badges than guild_badges lists"),
  custom_badges_version: CustomBadgesVersionType.optional(),
  built_in_guild_badge_images: InstanceBuiltInGuildBadgeImagesSchema.optional().describe(
    "Images this instance shows in place of the built-in verified, partnered and discoverable community badges"
  ),
  hidden_built_in_guild_badges: InstanceHiddenBuiltInGuildBadgesSchema.optional(),
  voice_origins: z25.array(z25.string()).max(1e3).optional().describe(
    "Origins of every voice server endpoint, such as wss://voice.example.com, for content security policies. Voice servers that share a domain are listed once as a wildcard, such as wss://*.example.com"
  )
});
var InstanceAccountIdentityUpdateRequest = z25.object({
  mode: AccountIdentityModeSchema.describe("Sign-in method for the new instance"),
  tag_style: TagStyleSchema.optional().describe(
    "How usernames are tagged. Defaults to none. Username sign-in accepts only none"
  ),
  setup_token: createStringType(1, 256).nullish().describe("Setup token of a new self-hosted instance. Required until the first admin account exists")
});
var InstanceSetupTokenCheckRequest = z25.object({
  setup_token: createStringType(1, 256).describe("Setup token of a new self-hosted instance")
});
var InstanceAccountIdentityResponse = z25.object({
  mode: AccountIdentityModeSchema.describe("Sign-in method now in effect"),
  tag_style: TagStyleSchema.describe("How usernames are tagged")
});

// pkgs/cassandra/src/Client.ts
var MAX_REQUESTS_PER_CONNECTION = 2048;
var CONNECT_TIMEOUT_MS = 5e3;
var DEFAULT_READ_TIMEOUT_MS = 5e3;
var SPECULATIVE_DELAY_MS = 1e3;
var SPECULATIVE_EXECUTIONS = 1;
var DEFUNCT_READ_TIMEOUT_THRESHOLD = 16;
var BACKGROUND_READ_TIMEOUT_MS = 12e3;
function nextHostOnceRetryPolicy(driver) {
  const overloaded = driver.types.responseErrorCodes.overloaded;
  class NextHostOnceRetryPolicy extends driver.policies.retry.RetryPolicy {
    onRequestError(info, consistency, err) {
      if (info.nbRetry >= 1 || err.code === overloaded) return this.rethrowResult();
      return super.onRequestError(info, consistency, err);
    }
  }
  return new NextHostOnceRetryPolicy();
}
var CONSISTENCY_NAMES = {
  one: "one",
  local_one: "localOne",
  quorum: "quorum",
  local_quorum: "localQuorum",
  each_quorum: "eachQuorum",
  all: "all"
};
var SERIAL_CONSISTENCY_NAMES = {
  serial: "serial",
  local_serial: "localSerial"
};
function normalizeConsistencyKey(value) {
  return value.trim().replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
}
function parseCassandraConsistency(value) {
  if (!value?.trim()) return "localQuorum";
  const name = CONSISTENCY_NAMES[normalizeConsistencyKey(value)];
  if (!name) {
    throw new Error(
      `Unsupported Cassandra consistency "${value}". Use one of: ${Object.keys(CONSISTENCY_NAMES).join(", ")}`
    );
  }
  return name;
}
function parseCassandraSerialConsistency(value) {
  if (!value?.trim()) return "localSerial";
  const name = SERIAL_CONSISTENCY_NAMES[normalizeConsistencyKey(value)];
  if (!name) {
    throw new Error(
      `Unsupported Cassandra serial consistency "${value}". Use one of: ${Object.keys(SERIAL_CONSISTENCY_NAMES).join(", ")}`
    );
  }
  return name;
}
var defaultClientState = {
  client: null
};
var loadedDriver = null;
function getLoadedCassandraDriver() {
  return loadedDriver;
}
var CassandraClient = class {
  config;
  client;
  timestampGenerator = null;
  constructor(config) {
    this.config = {
      hosts: [...config.hosts],
      port: config.port,
      keyspace: config.keyspace,
      localDc: config.localDc,
      consistency: config.consistency ?? "localQuorum",
      serialConsistency: config.serialConsistency ?? "localSerial",
      username: config.username,
      password: config.password,
      readTimeoutMs: config.readTimeoutMs
    };
    this.client = null;
  }
  async connect() {
    if (this.client !== null) {
      return;
    }
    const { default: driver } = await import("cassandra-driver");
    loadedDriver = driver;
    const distance = driver.types.distance;
    const timestampGenerator = driver.policies.defaultTimestampGenerator();
    const authProvider = this.config.username ? new driver.auth.PlainTextAuthProvider(this.config.username, this.config.password ?? "") : void 0;
    const readTimeoutMs = this.config.readTimeoutMs ?? DEFAULT_READ_TIMEOUT_MS;
    const client = new driver.Client({
      contactPoints: this.config.hosts,
      keyspace: this.config.keyspace,
      localDataCenter: this.config.localDc,
      queryOptions: {
        consistency: driver.types.consistencies[this.config.consistency ?? "localQuorum"],
        serialConsistency: driver.types.consistencies[this.config.serialConsistency ?? "localSerial"]
      },
      protocolOptions: {
        port: this.config.port ?? 9042
      },
      policies: {
        timestampGeneration: timestampGenerator,
        retry: nextHostOnceRetryPolicy(driver),
        speculativeExecution: readTimeoutMs > DEFAULT_READ_TIMEOUT_MS ? new driver.policies.speculativeExecution.NoSpeculativeExecutionPolicy() : new driver.policies.speculativeExecution.ConstantSpeculativeExecutionPolicy(
          SPECULATIVE_DELAY_MS,
          SPECULATIVE_EXECUTIONS
        )
      },
      pooling: {
        maxRequestsPerConnection: MAX_REQUESTS_PER_CONNECTION,
        coreConnectionsPerHost: {
          [distance.local]: 4,
          [distance.remote]: 2
        }
      },
      socketOptions: {
        connectTimeout: CONNECT_TIMEOUT_MS,
        readTimeout: readTimeoutMs,
        defunctReadTimeoutThreshold: DEFUNCT_READ_TIMEOUT_THRESHOLD
      },
      encoding: {
        map: Map,
        set: Set,
        useBigIntAsLong: true,
        useBigIntAsVarint: true
      },
      ...authProvider ? { authProvider } : {}
    });
    await client.connect();
    this.client = client;
    this.timestampGenerator = timestampGenerator;
  }
  async shutdown() {
    if (this.client === null) {
      return;
    }
    const activeClient = this.client;
    this.client = null;
    await activeClient.shutdown();
  }
  getSerialConsistency() {
    return this.config.serialConsistency ?? "localSerial";
  }
  nextWriteTimestamp() {
    const client = this.getNativeClient();
    const timestamp = this.timestampGenerator?.next(client);
    if (typeof timestamp !== "number") {
      throw new Error("Cassandra timestamp generator returned no microsecond timestamp");
    }
    return timestamp;
  }
  getNativeClient() {
    if (this.client === null) {
      throw new Error("Cassandra client is not connected. Call connect() first.");
    }
    return this.client;
  }
};
async function initCassandra(config) {
  if (defaultClientState.client !== null) {
    await defaultClientState.client.shutdown();
  }
  const client = new CassandraClient(config);
  await client.connect();
  defaultClientState.client = client;
}
async function shutdownCassandra() {
  if (defaultClientState.client === null) {
    return;
  }
  await defaultClientState.client.shutdown();
  defaultClientState.client = null;
}
function getDefaultCassandraClient() {
  if (defaultClientState.client === null) {
    throw new Error("Cassandra client is not initialized. Call initCassandra() first.");
  }
  return defaultClientState.client;
}
function getClient() {
  return getDefaultCassandraClient().getNativeClient();
}
function getSerialConsistency() {
  return defaultClientState.client?.getSerialConsistency() ?? "localSerial";
}
function nextWriteTimestamp() {
  return getDefaultCassandraClient().nextWriteTimestamp();
}

// pkgs/geoip/src/GeoipStartup.ts
import assert from "node:assert/strict";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path2 from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
var GEOIP_DOWNLOAD_PATH_QUERY_PARAM = "download_path";
var DEFAULT_GEOIP_TEMPORARY_DIRECTORY = "/tmp/fluxer/geoip";
function parseGeoipSourceConfig(rawValue) {
  if (!rawValue?.startsWith("s3://")) {
    return createGeoipFilesystemSourceConfig(rawValue);
  }
  return parseGeoipS3SourceConfig(rawValue);
}
function resolveGeoipRuntimeSourceConfig(sourceConfig, options) {
  if (sourceConfig.mode !== "s3") {
    return sourceConfig;
  }
  const temporaryDirectory = options.temporaryDirectory ?? DEFAULT_GEOIP_TEMPORARY_DIRECTORY;
  requireGeoipRuntimePathOptions(options.serviceName, temporaryDirectory);
  const serviceDir = path2.join(temporaryDirectory, options.serviceName);
  return {
    ...sourceConfig,
    maxmindDbPath: path2.join(serviceDir, path2.basename(sourceConfig.maxmindDbPath))
  };
}
async function ensureGeoipDatabaseOnStartup(options) {
  const { geoip } = options;
  if (geoip.mode === "filesystem") {
    return {
      mode: "filesystem",
      downloaded: false,
      maxmindDbPath: geoip.maxmindDbPath
    };
  }
  if (options.resolveStoredObjectPath) {
    return copyStoredObject(geoip, options.resolveStoredObjectPath);
  }
  return ensureS3Startup(geoip, options.s3Config);
}
async function copyStoredObject(geoip, resolveStoredObjectPath) {
  const source = resolveStoredObjectPath(geoip.s3Bucket, geoip.s3Key);
  if (!source) {
    throw new Error(`GeoIP object s3://${geoip.s3Bucket}/${geoip.s3Key} is not a storable key`);
  }
  await fs.mkdir(path2.dirname(geoip.maxmindDbPath), { recursive: true });
  const tempPath = `${geoip.maxmindDbPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.copyFile(source, tempPath);
    await fs.rename(tempPath, geoip.maxmindDbPath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => void 0);
    throw new Error(`Failed to copy GeoIP database from ${source}`, { cause: error });
  }
  const stat = await fs.stat(geoip.maxmindDbPath);
  return {
    mode: "s3",
    downloaded: false,
    city: { path: geoip.maxmindDbPath, sizeBytes: stat.size, upstream: source },
    maxmindDbPath: geoip.maxmindDbPath,
    bucket: geoip.s3Bucket,
    key: geoip.s3Key
  };
}
async function ensureS3Startup(geoip, s3Config) {
  const resolvedS3Config = requireGeoipS3ConnectionConfig(s3Config);
  await fs.mkdir(path2.dirname(geoip.maxmindDbPath), { recursive: true });
  const client = new S3Client({
    endpoint: resolvedS3Config.endpoint,
    region: resolvedS3Config.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: resolvedS3Config.accessKeyId,
      secretAccessKey: resolvedS3Config.secretAccessKey
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED"
  });
  try {
    const city = await downloadS3Object(client, geoip.s3Bucket, geoip.s3Key, geoip.maxmindDbPath);
    return {
      mode: "s3",
      downloaded: true,
      city,
      maxmindDbPath: geoip.maxmindDbPath,
      bucket: geoip.s3Bucket,
      key: geoip.s3Key
    };
  } finally {
    client.destroy();
  }
}
async function downloadS3Object(client, bucket, key, destination) {
  const tempPath = `${destination}.tmp-${process.pid}-${Date.now()}`;
  try {
    const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const body = response.Body;
    assert(body != null && body instanceof Readable, "GeoIP S3 response body is not a readable stream");
    await pipeline(body, createWriteStream(tempPath));
    await fs.rename(tempPath, destination);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => void 0);
    throw new Error(`Failed to download GeoIP database from s3://${bucket}/${key}`, { cause: error });
  }
  const stat = await fs.stat(destination);
  return { path: destination, sizeBytes: stat.size, upstream: `s3://${bucket}/${key}` };
}
function createGeoipFilesystemSourceConfig(rawValue) {
  return {
    mode: "filesystem",
    maxmindDbPath: rawValue === "" ? void 0 : rawValue
  };
}
function parseGeoipS3SourceConfig(rawValue) {
  const sourceUrl = parseGeoipS3Url(rawValue);
  const s3Bucket = sourceUrl.hostname;
  if (!s3Bucket) {
    throw new Error(`Invalid GeoIP S3 URL (missing bucket): ${rawValue}`);
  }
  const s3Key = decodeURIComponent(sourceUrl.pathname.replace(/^\/+/, ""));
  if (!s3Key) {
    throw new Error(`Invalid GeoIP S3 URL (missing object key): ${rawValue}`);
  }
  return {
    mode: "s3",
    maxmindDbPath: resolveGeoipDownloadPath(sourceUrl, rawValue),
    s3Bucket,
    s3Key
  };
}
function resolveGeoipDownloadPath(sourceUrl, rawValue) {
  const configuredDownloadPath = sourceUrl.searchParams.get(GEOIP_DOWNLOAD_PATH_QUERY_PARAM);
  if (!configuredDownloadPath) {
    throw new Error(`Invalid GeoIP S3 URL (missing query parameter "${GEOIP_DOWNLOAD_PATH_QUERY_PARAM}"): ${rawValue}`);
  }
  if (!path2.isAbsolute(configuredDownloadPath)) {
    throw new Error(
      `GeoIP S3 URL query parameter "${GEOIP_DOWNLOAD_PATH_QUERY_PARAM}" must be an absolute path: ${rawValue}`
    );
  }
  return configuredDownloadPath;
}
function requireGeoipS3ConnectionConfig(s3Config) {
  if (!s3Config) {
    throw new Error("GeoIP is configured for S3 mode, but S3 configuration is missing.");
  }
  requireS3ConfigValue(s3Config.endpoint, "GeoIP S3 startup mode requires s3.endpoint.");
  requireS3ConfigValue(s3Config.region, "GeoIP S3 startup mode requires s3.region.");
  requireS3ConfigValue(s3Config.accessKeyId, "GeoIP S3 startup mode requires s3.access_key_id.");
  requireS3ConfigValue(s3Config.secretAccessKey, "GeoIP S3 startup mode requires s3.secret_access_key.");
  return s3Config;
}
function requireS3ConfigValue(value, errorMessage) {
  if (!value) {
    throw new Error(errorMessage);
  }
}
function requireGeoipRuntimePathOptions(serviceName, temporaryDirectory) {
  if (!serviceName) {
    throw new Error("GeoIP runtime path options must include a non-empty serviceName.");
  }
  if (!path2.isAbsolute(temporaryDirectory)) {
    throw new Error(`GeoIP temporary directory must be an absolute path: ${temporaryDirectory}`);
  }
}
function parseGeoipS3Url(rawValue) {
  try {
    return new URL(rawValue);
  } catch {
    throw new Error(`Invalid GeoIP S3 URL: ${rawValue}`);
  }
}

// src/api/Config.ts
function extractHostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
}
function resolveEmailAppBaseUrl(master) {
  const configuredAppBaseUrl = master.integrations.email.app_base_url.trim();
  if (!configuredAppBaseUrl) return trimTrailingSlash(master.endpoints.app);
  try {
    const appBaseUrl = new URL(configuredAppBaseUrl);
    if (appBaseUrl.protocol !== "http:" && appBaseUrl.protocol !== "https:" || appBaseUrl.username || appBaseUrl.password || appBaseUrl.search || appBaseUrl.hash) {
      throw new Error(`Invalid email app base URL: ${configuredAppBaseUrl}`);
    }
    return trimTrailingSlash(appBaseUrl.toString());
  } catch {
    throw new Error(`Invalid email app base URL: ${configuredAppBaseUrl}`);
  }
}
function toSmtpConfig(smtp) {
  return {
    host: smtp.host,
    port: smtp.port,
    username: smtp.username,
    password: smtp.password,
    tlsMode: smtp.tls_mode ?? smtpTlsModeFromSecure(smtp.secure, smtp.port)
  };
}
function resolveEnvEmailSwitch(email) {
  switch (email.delivery) {
    case void 0:
      return { enabled: email.enabled, provider: email.provider };
    case EmailDeliveryModes.SMTP:
      return { enabled: true, provider: "smtp" };
    case EmailDeliveryModes.OFF:
      return { enabled: false, provider: email.provider };
  }
}
function isBoolean(value) {
  return typeof value === "boolean";
}
function resolveValidateResponses(master) {
  if (isBoolean(master.dev.validate_responses)) {
    return master.dev.validate_responses;
  }
  return master.env !== "production";
}
function resolveTrustClientIpHeader(proxyConfig) {
  const configuredValue = Reflect.get(proxyConfig, "trust_client_ip_header");
  if (isBoolean(configuredValue)) {
    return configuredValue;
  }
  return false;
}
function normalizeIpBanExemptIps(values) {
  const normalized = /* @__PURE__ */ new Set();
  for (const value of values) {
    if (value.includes("/")) {
      const range = parseIpBanEntry(value);
      if (range?.type !== "range") {
        throw new Error(`FLUXER_API_IP_BAN_EXEMPT_IPS contains an invalid CIDR range: ${value}`);
      }
      normalized.add(range.canonical);
      continue;
    }
    const parsed = parseIpAddress(value);
    if (!parsed) {
      throw new Error(`FLUXER_API_IP_BAN_EXEMPT_IPS contains an invalid IP address: ${value}`);
    }
    normalized.add(parsed.normalized);
  }
  return Array.from(normalized);
}
var TRUSTED_CALLER_MIN_KEY_LENGTH = 32;
function parseTrustedCaller(entry, index) {
  const label = `FLUXER_API_TRUSTED_CALLERS entry ${index + 1}`;
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    throw new Error(`${label} must be a JSON object`);
  }
  const name = Reflect.get(entry, "name");
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error(`${label} must have a name`);
  }
  const key = Reflect.get(entry, "key");
  if (typeof key !== "string" || key.trim().length < TRUSTED_CALLER_MIN_KEY_LENGTH) {
    throw new Error(`${label} key must be at least ${TRUSTED_CALLER_MIN_KEY_LENGTH} characters`);
  }
  const buckets = Reflect.get(entry, "buckets");
  if (!Array.isArray(buckets) || buckets.length === 0 || !buckets.every((bucket) => typeof bucket === "string" && bucket.trim().length > 0)) {
    throw new Error(`${label} buckets must be a non-empty list of bucket names`);
  }
  return {
    name: name.trim(),
    key: key.trim(),
    buckets: buckets.map((bucket) => bucket.trim())
  };
}
function buildTrustedCallers(master) {
  return (master.services.api.trusted_callers ?? []).map(parseTrustedCaller);
}
var HOSTED_AGE_RESTRICTED_REGIONS = ["GB", "BR"];
function toGeoEntry(region) {
  const separator = region.indexOf("-");
  if (separator === -1) {
    return { countryCode: region, regionCode: null };
  }
  return { countryCode: region.slice(0, separator), regionCode: region.slice(separator + 1) };
}
function buildAgePolicyConfig(master) {
  const { enabled, restricted_regions } = master.instance.age_policy;
  const regionsSet = restricted_regions !== void 0;
  if (!(enabled ?? (regionsSet || !master.instance.self_hosted))) {
    return { restricted: [] };
  }
  const restricted = regionsSet ? restricted_regions : HOSTED_AGE_RESTRICTED_REGIONS;
  return { restricted: restricted.map(toGeoEntry) };
}
var SETUP_TOKEN_MIN_LENGTH = 32;
var SETUP_TOKEN_MAX_LENGTH = 256;
function resolveSetupToken(master) {
  const token = master.instance.setup.token?.trim();
  if (!token) return null;
  if (token.length < SETUP_TOKEN_MIN_LENGTH || token.length > SETUP_TOKEN_MAX_LENGTH || normalizeString(token) !== token) {
    throw new Error(
      `FLUXER_SETUP_TOKEN must be ${SETUP_TOKEN_MIN_LENGTH} to ${SETUP_TOKEN_MAX_LENGTH} printable characters`
    );
  }
  return token;
}
function resolveInstallMethod(value) {
  const method = value?.trim().toLowerCase();
  return INSTALL_METHODS.find((known) => known === method) ?? null;
}
var ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u;
function parseIsoInstant(value, envName) {
  const trimmed = (value ?? "").trim();
  const parsed = ISO_INSTANT_PATTERN.test(trimmed) ? Date.parse(trimmed) : Number.NaN;
  if (!Number.isFinite(parsed)) {
    throw new Error(`${envName} must be an ISO-8601 instant such as 2026-11-01T16:00:00Z`);
  }
  return new Date(parsed);
}
function parseOptionalIsoInstant(value, envName) {
  return (value ?? "").trim().length === 0 ? null : parseIsoInstant(value, envName);
}
var VALKEY_DEFAULT_MAXMEMORY_BYTES = 192 * 1024 * 1024;
var KV_POSTGRES_ROW_OVERHEAD_FACTOR = 4;
function defaultKVPostgresMaxConnections(embeddedWorker) {
  return Math.min(25, Math.max(4, (embeddedWorker ? 3 : 2) * availableParallelism()));
}
function buildStorageConfig(master) {
  const { backend, root, uploads_ttl, read_only } = master.storage;
  if (backend === "s3") {
    return { backend, root: "", uploadsTtlMs: null, readOnly: read_only };
  }
  return { backend, root, uploadsTtlMs: parseUploadsTtlMs(uploads_ttl), readOnly: read_only };
}
function buildAPIConfigFromMaster(master) {
  if (!master.internal) {
    throw new Error("internal configuration is required for the API");
  }
  const cassandraSource = master.database.cassandra;
  const postgresSource = master.database.postgres;
  const apiWorkerConfig = master.services.api?.worker;
  const s3Config = master.s3;
  const storage = buildStorageConfig(master);
  const geoipSourceConfig = resolveGeoipRuntimeSourceConfig(parseGeoipSourceConfig(master.geoip.maxmind_db_path), {
    serviceName: "api"
  });
  const uploadRelayConfig = master.services.media_proxy.upload_relay;
  const uploadRelaySecretBase64 = uploadRelayConfig.secret_base64;
  if (uploadRelaySecretBase64.length === 0) {
    throw new Error("FLUXER_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64 is required for the API");
  }
  if (Buffer.from(uploadRelaySecretBase64, "base64").length < 32) {
    throw new Error("FLUXER_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64 must decode to at least 32 bytes");
  }
  const trustedCallers = buildTrustedCallers(master);
  if (!s3Config) {
    throw new Error("S3 configuration is required for the API");
  }
  const s3Buckets = s3Config.buckets ?? {
    cdn: "",
    uploads: "",
    reports: "",
    harvests: ""
  };
  if (master.database.backend === "cassandra" && !cassandraSource) {
    throw new Error("Cassandra configuration is required.");
  }
  if (master.database.backend === "postgres" && !postgresSource) {
    throw new Error("Postgres configuration is required.");
  }
  return {
    nodeEnv: master.env === "test" ? "development" : master.env,
    port: master.services.api.port,
    host: master.services.api.host,
    metricsPort: master.services.api.metrics_port,
    headersTimeoutMs: master.services.api.headers_timeout_ms,
    requestTimeoutMs: master.services.api.request_timeout_ms,
    maxInflightRequests: master.services.api.max_inflight_requests,
    maxConcurrentFormUploads: master.services.api.max_concurrent_form_uploads,
    automatedMessageDeletionDelayDays: master.services.api.automated_message_deletion_delay_days,
    ipBanExemptIps: normalizeIpBanExemptIps(master.services.api.ip_ban_exempt_ips),
    cassandra: {
      hosts: cassandraSource?.hosts.join(",") ?? "",
      port: cassandraSource?.port ?? 9042,
      keyspace: cassandraSource?.keyspace ?? "",
      localDc: cassandraSource?.local_dc ?? "",
      consistency: parseCassandraConsistency(cassandraSource?.consistency),
      serialConsistency: parseCassandraSerialConsistency(cassandraSource?.serial_consistency),
      username: cassandraSource?.username ?? "",
      password: cassandraSource?.password ?? ""
    },
    postgres: {
      url: postgresSource?.url ?? "",
      host: postgresSource?.host ?? "127.0.0.1",
      port: postgresSource?.port ?? 5432,
      database: postgresSource?.database ?? "fluxer",
      username: postgresSource?.username ?? "fluxer",
      password: postgresSource?.password ?? "fluxer",
      ssl: postgresSource?.ssl ?? false,
      sslCa: postgresSource?.ssl_ca ?? "",
      maxConnections: postgresSource?.max_connections ?? 20,
      kvTable: postgresSource?.kv_table ?? "fluxer_kv",
      preparedStatements: postgresSource?.prepared_statements ?? true
    },
    database: {
      backend: master.database.backend
    },
    kv: {
      url: master.internal.kv,
      mode: master.internal.kv_mode,
      postgresMaxConnections: master.internal.kv_postgres?.max_connections ?? defaultKVPostgresMaxConnections(apiWorkerConfig?.embedded ?? false),
      postgresMaxBytes: master.internal.kv_postgres?.max_bytes ?? VALKEY_DEFAULT_MAXMEMORY_BYTES * KV_POSTGRES_ROW_OVERHEAD_FACTOR
    },
    nats: {
      coreUrl: master.services.nats?.core_url ?? "nats://127.0.0.1:4222",
      jetStreamUrl: master.services.nats?.jetstream_url ?? "nats://127.0.0.1:4223",
      authToken: master.services.nats?.auth_token ?? ""
    },
    storage,
    storageChangeFeed: {
      enabled: master.services.api.storage_change_feed?.enabled ?? false,
      stream: master.services.api.storage_change_feed?.stream ?? "STORAGE_CHANGES",
      skipBuckets: master.services.api.storage_change_feed?.skip_buckets ?? [s3Buckets.uploads]
    },
    cassandraWriteCapture: {
      mode: master.services.api.cassandra_write_capture?.mode ?? "off",
      natsUrl: master.services.api.cassandra_write_capture?.nats_url ?? "",
      authToken: master.services.api.cassandra_write_capture?.auth_token ?? "",
      stream: master.services.api.cassandra_write_capture?.stream ?? "CASSANDRA_CDC"
    },
    search: {
      engine: master.integrations.search?.engine ?? "elasticsearch",
      url: master.integrations.search?.url ?? "http://127.0.0.1:9200",
      apiKey: master.integrations.search?.api_key ?? "",
      username: master.integrations.search?.username ?? "",
      password: master.integrations.search?.password ?? "",
      tlsRejectUnauthorized: master.integrations.search?.tls_reject_unauthorized ?? true
    },
    mediaProxy: {
      host: extractHostname(master.internal.media_proxy),
      port: new URL(master.internal.media_proxy).port ? Number.parseInt(new URL(master.internal.media_proxy).port, 10) : 80,
      secretKey: master.services.media_proxy.secret_key,
      uploadRelay: {
        endpoint: trimTrailingSlash(uploadRelayConfig.endpoint),
        relaySecretBase64: uploadRelaySecretBase64,
        maxBodyBytes: uploadRelayConfig.max_body_bytes,
        tokenTtlSecs: uploadRelayConfig.token_ttl_secs,
        keepDirectCountries: uploadRelayConfig.keep_direct_countries
      },
      attachmentUrls: {
        secretsBase64: master.services.media_proxy.attachment_urls.secrets_base64
      }
    },
    geoip: geoipSourceConfig,
    proxy: {
      trust_client_ip_header: resolveTrustClientIpHeader(master.proxy),
      client_ip_header: Reflect.get(master.proxy, "client_ip_header") ?? "x-forwarded-for"
    },
    endpoints: {
      apiPublic: master.endpoints.api,
      apiPublicDiscovery: master.services.api.discovery_public_endpoint || master.endpoints.api,
      apiTransportDiscovery: master.services.api.discovery_transport_endpoint || null,
      apiClient: master.endpoints.api_client,
      webApp: master.endpoints.app,
      webAppOrigins: [.../* @__PURE__ */ new Set([new URL(master.endpoints.app).origin, ...master.services.api.app_origin_aliases])],
      gateway: master.endpoints.gateway,
      media: master.endpoints.media,
      marketing: master.endpoints.marketing,
      admin: master.endpoints.admin,
      invite: master.endpoints.invite,
      gift: master.endpoints.gift,
      staticCdn: master.endpoints.static_cdn
    },
    internal: {
      gatewayRpcAuthToken: master.services.gateway.rpc_auth_token ?? "",
      trustedCallers
    },
    hosts: {
      marketing: extractHostname(master.endpoints.marketing),
      unfurlIgnored: master.services.api.unfurl_ignored_hosts
    },
    s3: {
      endpoint: s3Config.endpoint,
      presignedUrlBase: s3Config.presigned_url_base,
      forcePathStyle: s3Config.force_path_style,
      region: s3Config.region,
      accessKeyId: s3Config.access_key_id,
      secretAccessKey: s3Config.secret_access_key,
      buckets: s3Buckets,
      storeId: s3Config.store_id ?? "primary",
      dualStoreEnabled: s3Config.dual_store_enabled ?? false,
      fallbackReadsEnabled: s3Config.fallback_reads_enabled ?? false,
      fallback: s3Config.fallback ? {
        storeId: s3Config.fallback.store_id,
        endpoint: s3Config.fallback.endpoint,
        presignedUrlBase: s3Config.fallback.presigned_url_base,
        forcePathStyle: s3Config.fallback.force_path_style ?? true,
        region: s3Config.fallback.region,
        accessKeyId: s3Config.fallback.access_key_id,
        secretAccessKey: s3Config.fallback.secret_access_key,
        bucketMap: s3Config.fallback.bucket_map
      } : void 0
    },
    email: {
      ...resolveEnvEmailSwitch(master.integrations.email),
      webhookSecret: master.integrations.email.webhook_secret ?? void 0,
      fromEmail: master.integrations.email.from_email,
      fromName: master.integrations.email.from_name,
      replyToEmail: master.integrations.email.reply_to_email,
      supportAlertEmail: master.integrations.email.support_alert_email?.trim() || null,
      appBaseUrl: resolveEmailAppBaseUrl(master),
      smtp: master.integrations.email.smtp ? toSmtpConfig(master.integrations.email.smtp) : void 0,
      outboxTemplates: master.integrations.email.outbox_templates ?? [],
      fallback: master.integrations.email.fallback ? {
        domains: master.integrations.email.fallback.domains,
        failover: master.integrations.email.fallback.failover ?? false,
        smtp: {
          ...toSmtpConfig(master.integrations.email.fallback.smtp),
          headers: master.integrations.email.fallback.smtp.headers
        }
      } : void 0
    },
    blocklistFeeds: {
      enabled: master.integrations.blocklist_feeds.enabled ?? !master.instance.self_hosted
    },
    breachedPasswordCheck: {
      enabled: master.integrations.breached_password_check.enabled ?? !master.instance.self_hosted
    },
    unfurl: {
      enabled: master.integrations.unfurl.enabled
    },
    voice: {
      enabled: master.integrations.voice.enabled,
      apiKey: master.integrations.voice.api_key,
      apiSecret: master.integrations.voice.api_secret,
      url: master.integrations.voice.url,
      internalUrl: master.integrations.voice.internal_url,
      bundled: master.integrations.voice.bundled ?? true,
      defaultRegion: master.integrations.voice.default_region,
      p2pStunUrls: master.integrations.voice.p2p_stun_urls,
      turnServers: master.integrations.voice.turn_servers ?? [],
      joinAllowPrivateEndpoints: master.integrations.voice.join_allow_private_endpoints ?? false,
      healthIntervalMs: master.integrations.voice.health_interval_ms ?? 15e3,
      participantSweepEnabled: master.integrations.voice.participant_sweep_enabled ?? true,
      participantSweepDryRun: master.integrations.voice.participant_sweep_dry_run ?? true,
      stageRelayUrl: master.integrations.voice.stage_relay_url,
      stageRelaySecret: master.integrations.voice.stage_relay_secret
    },
    stripe: {
      enabled: master.integrations.stripe.enabled,
      secretKey: master.integrations.stripe.secret_key,
      webhookSecret: master.integrations.stripe.webhook_secret,
      prices: master.integrations.stripe.prices,
      legacyPrices: master.integrations.stripe.legacy_prices,
      giftMaxQuantity: master.integrations.stripe.gift_max_quantity,
      defaultCurrency: master.integrations.stripe.default_currency,
      countryCurrencies: master.integrations.stripe.country_currencies,
      paymentMethods: master.integrations.stripe.payment_methods,
      automaticTax: master.integrations.stripe.automatic_tax,
      taxIdCollection: master.integrations.stripe.tax_id_collection,
      termsConsentRequired: master.integrations.stripe.terms_consent_required,
      adaptivePricing: master.integrations.stripe.adaptive_pricing,
      checkoutNotices: master.integrations.stripe.checkout_notices,
      billingEmails: master.integrations.stripe.billing_emails,
      sellerLine: master.integrations.stripe.seller_line,
      sellerAddress: master.integrations.stripe.seller_address,
      sellerDetails: master.integrations.stripe.seller_details,
      sellerEmail: master.integrations.stripe.seller_email,
      lifetimeGiftCodes: master.integrations.stripe.lifetime_gift_codes
    },
    cachePurge: {
      adapter: master.integrations.cache_purge.adapter,
      http: {
        endpoint: master.integrations.cache_purge.http.endpoint,
        token: master.integrations.cache_purge.http.token,
        timeoutMs: master.integrations.cache_purge.http.timeout_ms
      },
      controller: {
        endpoint: master.integrations.cache_purge.controller.endpoint,
        token: master.integrations.cache_purge.controller.token,
        timeoutMs: master.integrations.cache_purge.controller.timeout_ms
      }
    },
    clamav: {
      enabled: master.integrations.clamav.enabled,
      host: master.integrations.clamav.host,
      port: master.integrations.clamav.port,
      failOpen: master.integrations.clamav.fail_open
    },
    adminAccess: {
      sessionTokens: master.services.api.admin_access.session_tokens,
      apiKeyMaxDays: master.services.api.admin_access.api_key_max_days,
      serviceApiKeyIds: new Set(master.services.api.admin_access.service_api_key_ids)
    },
    admin: {
      oauthClientSecret: master.services.admin.oauth_client_secret,
      sessionTtlHours: master.services.admin.session_ttl_hours,
      sso: {
        issuer: master.services.admin.sso.issuer,
        clientId: master.services.admin.sso.client_id
      }
    },
    auth: {
      sudoModeSecret: master.auth.sudo_mode_secret,
      connectionInitiationSecret: master.auth.connection_initiation_secret,
      profilePseudonymSecret: master.auth.profile_pseudonym_secret,
      addressHashSecret: master.auth.address_hash_secret,
      ssoAllowPrivateAddresses: master.auth.sso_allow_private_addresses,
      sso: {
        enabled: master.auth.sso.enabled,
        enforced: master.auth.sso.enforced,
        autoProvision: master.auth.sso.auto_provision,
        issuer: master.auth.sso.issuer,
        clientId: master.auth.sso.client_id,
        clientSecret: master.auth.sso.client_secret,
        scope: master.auth.sso.scope,
        displayName: master.auth.sso.display_name,
        allowedDomains: master.auth.sso.allowed_domains
      },
      passkeys: {
        rpName: master.auth.passkeys.rp_name,
        rpId: master.auth.passkeys.rp_id,
        allowedOrigins: master.auth.passkeys.additional_allowed_origins
      },
      bluesky: master.auth.bluesky
    },
    klipy: {
      apiKey: master.integrations.klipy.api_key
    },
    youtube: {
      apiKey: master.integrations.youtube.api_key
    },
    instance: {
      selfHosted: master.instance.self_hosted,
      baseDomain: master.domain.base_domain,
      autoJoinInviteCode: master.instance.auto_join_invite_code,
      branding: {
        productName: master.instance.branding.product_name,
        premiumProductName: master.instance.branding.premium_product_name,
        premiumInfoUrl: master.instance.branding.premium_info_url,
        premiumUpiMandateDescription: master.instance.branding.premium_upi_mandate_description,
        iconUrl: master.instance.branding.icon_url,
        symbolUrl: master.instance.branding.symbol_url,
        logoUrl: master.instance.branding.logo_url,
        wordmarkUrl: master.instance.branding.wordmark_url,
        faviconUrl: master.instance.branding.favicon_url,
        faviconDarkUrl: master.instance.branding.favicon_dark_url,
        signInBackdropUrl: master.instance.branding.sign_in_backdrop_url,
        themeColor: master.instance.branding.theme_color,
        statusPageUrl: master.instance.branding.status_page_url,
        statusPageIncidentHistoryUrl: master.instance.branding.status_page_incident_history_url
      },
      setup: {
        configured: master.instance.setup.configured,
        token: resolveSetupToken(master),
        installMethod: resolveInstallMethod(master.instance.setup.install_method),
        command: master.instance.setup.command?.trim() || null
      },
      accountIdentity: master.instance.account_identity,
      tagStyle: master.instance.tag_style,
      agePolicy: buildAgePolicyConfig(master)
    },
    discovery: {
      enabled: master.discovery.enabled,
      minMemberCount: master.discovery.min_member_count
    },
    paymentDisputes: {
      closureEffectiveAt: parseOptionalIsoInstant(
        master.payment_disputes.closure_effective_at,
        "FLUXER_PAYMENT_DISPUTE_CLOSURE_EFFECTIVE_AT"
      )
    },
    dev: {
      relaxRegistrationRateLimits: master.dev.relax_registration_rate_limits,
      disableRateLimits: master.dev.disable_rate_limits,
      testModeEnabled: master.dev.test_mode_enabled,
      testHarnessToken: master.dev.test_harness_token,
      validateResponses: resolveValidateResponses(master)
    },
    presignedAttachmentUploadsEnabled: master.services.api.presigned_attachment_uploads_enabled ?? false,
    presignedHarvestDownloadsEnabled: storage.backend === "s3" && (master.services.api.presigned_harvest_downloads_enabled ?? true),
    attachmentDecayEnabled: master.attachment_decay_enabled,
    deletionGracePeriodHours: master.dev.test_mode_enabled ? 0.01 : master.deletion_grace_period_hours,
    inactivityDeletionThresholdDays: master.inactivity_deletion_threshold_days,
    reportRetention: {
      days: master.report_retention.days,
      dryRun: master.report_retention.dry_run
    },
    push: {
      publicVapidKey: master.auth.vapid.public_key
    },
    worker: {
      mode: apiWorkerConfig?.mode ?? "all_lanes",
      laneName: apiWorkerConfig?.lane,
      taskName: apiWorkerConfig?.task,
      enableCronScheduler: apiWorkerConfig?.enable_cron_scheduler,
      metricsPort: apiWorkerConfig?.metrics_port,
      embedded: apiWorkerConfig?.embedded ?? false,
      laneConcurrencyOverrides: {
        realtime: apiWorkerConfig?.lane_concurrency_overrides?.realtime,
        unfurl: apiWorkerConfig?.lane_concurrency_overrides?.unfurl,
        lifecycle: apiWorkerConfig?.lane_concurrency_overrides?.lifecycle,
        batch: apiWorkerConfig?.lane_concurrency_overrides?.batch,
        crosspost: apiWorkerConfig?.lane_concurrency_overrides?.crosspost,
        email: apiWorkerConfig?.lane_concurrency_overrides?.email
      }
    }
  };
}
function buildAPIServerOptions(config) {
  return {
    port: config.port,
    hostname: config.host,
    headersTimeoutMs: config.headersTimeoutMs,
    requestTimeoutMs: config.requestTimeoutMs
  };
}
var _config = null;
function initializeConfig(config) {
  if (_config !== null) {
    return;
  }
  _config = config;
}
function getConfig() {
  if (_config === null) {
    throw new Error("Config has not been initialized. Call initializeConfig() first.");
  }
  return _config;
}
var Config = new Proxy({}, {
  get(_target, prop) {
    if (_config === null) {
      throw new Error("Config has not been initialized. Call initializeConfig() first.");
    }
    return _config[prop];
  },
  set() {
    throw new Error("Cannot modify Config directly. Use initializeConfig() instead.");
  }
});

export {
  UNCATEGORIZED_FOLDER_ID,
  GuildFolderFlags,
  GuildFolderFlagsDescriptions,
  DEFAULT_GUILD_FOLDER_ICON,
  UserAuthenticatorTypes,
  UserPremiumTypes,
  PREMIUM_GRACE_PERIOD_DAYS,
  PREMIUM_PAYMENT_RECOVERY_GRACE_DAYS,
  UserFlags,
  UserFlagsDescriptions,
  PremiumFlags,
  PremiumFlagsDescriptions,
  PUBLIC_USER_FLAGS,
  stripHiddenProfileBadgeFlags,
  DELETED_USER_USERNAME,
  DELETED_USER_GLOBAL_NAME,
  DELETED_USER_DISCRIMINATOR,
  DELETED_USER_ID,
  PublicUserFlags,
  PublicUserFlagsDescriptions,
  ThemeTypes,
  StickerAnimationOptions,
  RenderSpoilers,
  UserExplicitContentFilterTypes,
  SensitiveMediaFilterLevel,
  FriendSourceFlags,
  FriendSourceFlagsDescriptions,
  IncomingCallFlags,
  IncomingCallFlagsDescriptions,
  GroupDmAddPermissionFlags,
  GroupDmAddPermissionFlagsDescriptions,
  ProfilePrivacyLevels,
  ProfileFieldPrivacyFlags,
  ProfileFieldPrivacyFlagsDescriptions,
  SMALL_GUILD_MEMBER_THRESHOLD,
  VOICE_ACTIVITY_SHARING_COOLDOWN_MS,
  UserNotificationSettings,
  RelationshipTypes,
  APIErrorCodes,
  normalizeIpString,
  parseIpAddress,
  canonicalizeIpAddress,
  isValidIp,
  maskIpForDisplay,
  getSameIpDecisionKey,
  isPublicIpAddress,
  isLoopbackIpAddress,
  getSubnet,
  ipToBytes,
  parseIpBanEntry,
  tryParseSingleIp,
  trimTrailingSlash,
  readEnvValue,
  parseUploadsTtlMs,
  loadConfig,
  isPlausibleDateOfBirth,
  isClearlyImpossibleDateOfBirth,
  getRegionalMinimumAge,
  InteractionTierModes,
  GuildJoinGates,
  DateOfBirthPolicies,
  LegacyDateOfBirthEnforcements,
  dateOfBirthPolicyFromLegacy,
  collectsDateOfBirth,
  IdentifierFirstModes,
  VerificationBases,
  EmailDeliveryModes,
  emailDeliveryFromLegacy,
  EmailDeliveryStates,
  EmailCodeAvailability,
  InstantAccountAvailability,
  RegistrationModes,
  CleanupModes,
  LastSessionCleanupModes,
  ClaimAccountNextSteps,
  AccountCleanupDefaults,
  InstanceMinimumAgeLimits,
  InstantAccountLimits,
  SmtpTlsModes,
  resolveSmtpTlsMode,
  smtpTlsModeFromSecure,
  AccountIdentityModes,
  DEFAULT_ACCOUNT_IDENTITY_MODE,
  TagStyles,
  AccountIdentityLockReasons,
  AccountIdentityDecisionSources,
  normalizeAccountIdentity,
  CustomBadgeTypes,
  CUSTOM_BADGES_PER_USER_CEILING,
  CUSTOM_BADGES_PER_GUILD_CEILING,
  DEFAULT_CUSTOM_BADGES_PER_USER,
  DEFAULT_CUSTOM_BADGES_PER_GUILD,
  DISCOVERY_GUILD_BADGE_LIMIT,
  CUSTOM_BADGE_PAGE_LIMIT_MAX,
  CUSTOM_BADGE_REORDER_IDS_MAX,
  BUILT_IN_GUILD_BADGE_KINDS,
  BUILT_IN_BADGE_KINDS,
  HIDEABLE_BUILT_IN_BADGE_KINDS,
  isHideableBuiltInBadgeKind,
  isReplaceableProfileBadgeKind,
  PREMIUM_PROFILE_BADGE_KINDS,
  customProfileBadgeKey,
  customBadgeIdFromProfileBadgeKey,
  isProfileBadgeKey,
  ValidationErrorCodes,
  isValidationErrorCode,
  AccountTiers,
  AccountVerificationNeeds,
  TierGatedActions,
  TierExemptions,
  LocalCredentialKinds,
  localCredentialKindOf,
  TierDenialErrors,
  PurchaseBlockedReasons,
  CaptchaProviders,
  schemaMetadata,
  withSchemaMetadata,
  withOpenApiType,
  withFieldDescription,
  normalizeString,
  Int64Type,
  UnsignedInt64Type,
  Int64StringType,
  UnsignedInt64StringType,
  SnowflakeStringType,
  HexString16Type,
  SnowflakeType,
  ColorType,
  Int32Type,
  NonNegativeSafeIntegerType,
  coerceNumberFromString,
  withStringLengthRangeValidation,
  createStringType,
  createUnboundedStringType,
  createNamedLiteral,
  createNamedLiteralUnion,
  createNamedStringLiteralUnion,
  createNamedObject,
  createFlexibleStringLiteralUnion,
  createInt32EnumType,
  createBitflagStringType,
  createBitflagInt32Type,
  AccountTierSchema,
  CaptchaProviderSchema,
  InstantAccountAvailabilitySchema,
  EmailDeliveryStateSchema,
  InteractionTierModeSchema,
  GuildJoinGateSchema,
  DateOfBirthPolicySchema,
  IdentifierFirstModeSchema,
  VerificationBasisSchema,
  EmailDeliveryModeSchema,
  CleanupModeSchema,
  LastSessionCleanupModeSchema,
  withBase64Binary,
  childBodyFieldPath,
  arrayItemBodyFieldPath,
  collectBodyFieldPaths,
  CalendarDateType,
  IsoTimestampStringType,
  QueryBooleanType,
  createQueryIntegerType,
  DateTimeType,
  setIsDevelopment,
  isFqdnHostname,
  isSingleLabelHostname,
  URLType,
  AttachmentURLType,
  AdminCustomBadgeResponse,
  AdminCustomBadgeSettingsResponse,
  UpdateCustomBadgeSettingsRequest,
  AdminCustomBadgeListQuery,
  AdminCustomBadgeListResponse,
  CreateCustomBadgeRequest,
  UpdateCustomBadgeRequest,
  CustomBadgeIdParam,
  CustomBadgeIdsType,
  UpdateUserCustomBadgesRequest,
  ReorderCustomBadgesRequest,
  MoveCustomBadgeRequest,
  CustomBadgeIdListResponse,
  BuiltInBadgeKindParam,
  ReplaceBuiltInBadgeImageRequest,
  HideableBuiltInBadgeKindParam,
  EXPERIMENT_BUCKET_RESOLUTION,
  ExperimentRolloutCountryCodesSchema,
  experimentBucket,
  experimentAudienceIncludes,
  experimentRolloutCountryIncludes,
  experimentActiveForUserOrGuild,
  DomainMigrationConfigSchema,
  DomainMigrationConfigUpdateRequest,
  DomainMigrationConfigResponse,
  DomainMigrationAssignmentResponse,
  resolveDomainMigrationAssignment,
  toDomainMigrationDiscovery,
  WebAuthnAuthenticationResponse,
  WebAuthnRegistrationResponse,
  WebAuthnRpIdQuery,
  ConnectionTypes,
  ConnectionVisibilityFlags,
  MAX_CONNECTIONS_PER_USER,
  CONNECTION_VERIFICATION_TOKEN_LENGTH,
  CONNECTION_INITIATION_TOKEN_EXPIRY_MS,
  MAX_CONNECTION_PROVIDERS,
  ConnectionResponse,
  ConnectionListResponse,
  ConnectionVerificationResponse,
  VerifyAndCreateConnectionRequest,
  CreateConnectionRequest,
  UpdateConnectionRequest,
  ReorderConnectionsRequest,
  ConnectionTypeParam,
  ASSET_FORMAT_POLICY,
  getPolicy,
  getExtensionWhitelist,
  formatAssetUploadExtensions,
  isExtensionAllowed,
  MAX_GUILDS_PREMIUM,
  MAX_GUILD_CHANNELS,
  MAX_CHANNEL_OVERRIDES,
  MAX_PUSH_SUBSCRIPTIONS_PER_USER,
  MAX_CHANNELS_PER_CATEGORY,
  VOICE_CHANNEL_BITRATE_MIN,
  VOICE_CHANNEL_BITRATE_DEFAULT,
  VOICE_CHANNEL_BITRATE_MAX_STANDARD,
  VOICE_CHANNEL_BITRATE_MAX,
  VOICE_CHANNEL_USER_LIMIT_MIN,
  VOICE_CHANNEL_USER_LIMIT_MAX,
  VOICE_CHANNEL_CONNECTION_LIMIT_DEFAULT,
  VOICE_CHANNEL_CONNECTION_LIMIT_MIN,
  VOICE_CHANNEL_CONNECTION_LIMIT_MAX,
  VOICE_P2P_MAX_PARTICIPANTS,
  CHANNEL_RATE_LIMIT_PER_USER_MIN,
  CHANNEL_RATE_LIMIT_PER_USER_MAX,
  CHANNEL_TOPIC_MIN_LENGTH,
  CHANNEL_TOPIC_MAX_LENGTH,
  RTC_REGION_ID_MIN_LENGTH,
  RTC_REGION_ID_MAX_LENGTH,
  MAX_GUILD_EMOJIS,
  MESSAGE_SEARCH_MAX_PAGE,
  MAX_GUILD_EMOJIS_ANIMATED,
  MAX_GUILD_EMOJIS_STATIC,
  MAX_GUILD_EMOJIS_ANIMATED_MORE_EMOJI,
  MAX_GUILD_EMOJIS_STATIC_MORE_EMOJI,
  MAX_GUILD_STICKERS,
  MAX_GUILD_STICKERS_MORE_STICKERS,
  MAX_GUILD_STICKER_TAGS,
  MAX_GUILD_EXPRESSION_SLOTS_UNLIMITED,
  MAX_GUILD_INVITES,
  MAX_GUILD_MEMBERS,
  MAX_GUILD_MEMBERS_VERY_LARGE_GUILD,
  MAX_INVITE_USES,
  MAX_INVITE_AGE_SECONDS,
  MAX_GUILD_ROLES,
  MAX_APPLICATIONS_PER_USER,
  MAX_APPLICATION_REDIRECT_URIS,
  MAX_WEBHOOKS_PER_CHANNEL,
  MAX_WEBHOOKS_PER_GUILD,
  MAX_MESSAGE_LENGTH_PREMIUM,
  MAX_MESSAGE_LENGTH_NON_PREMIUM,
  MAX_POLL_QUESTION_LENGTH,
  MAX_POLL_ANSWERS,
  MAX_POLL_ANSWER_LENGTH,
  MAX_POLL_VOTES_PER_ANSWER,
  MAX_POLL_DURATION_HOURS,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_EMBEDS_PER_MESSAGE,
  MAX_REACTIONS_PER_MESSAGE,
  MAX_USERS_PER_MESSAGE_REACTION,
  MAX_BIO_LENGTH,
  MAX_BIO_LENGTH_CEILING,
  AVATAR_MAX_SIZE,
  MAX_RELATIONSHIPS,
  MAX_GROUP_DM_RECIPIENTS,
  MAX_GROUP_DM_OTHER_RECIPIENTS,
  MAX_PRIVATE_CHANNELS_PER_USER,
  MAX_GROUP_DMS_PER_USER,
  MAX_BOOKMARKS_PREMIUM,
  MAX_BOOKMARKS_NON_PREMIUM,
  MAX_FAVORITE_MEMES_PREMIUM,
  MAX_FAVORITE_MEMES_NON_PREMIUM,
  MAX_FAVORITE_MEME_TAGS,
  MAX_VOICE_MESSAGE_DURATION,
  MAX_SCREEN_SHARE_BITRATE,
  MIN_SCREEN_SHARE_BITRATE_CEILING,
  MAX_SCREEN_SHARE_BITRATE_CEILING,
  MAX_SCREEN_SHARE_RESOLUTION,
  MAX_SCREEN_SHARE_RESOLUTION_CEILING,
  MAX_SCREEN_SHARE_FRAME_RATE,
  MAX_SCREEN_SHARE_FRAME_RATE_CEILING,
  MAX_CAMERA_RESOLUTION,
  MAX_CAMERA_RESOLUTION_CEILING,
  MAX_MEDIA_DURATION_SECONDS,
  EMOJI_MAX_SIZE,
  STICKER_MAX_SIZE,
  ATTACHMENT_MAX_SIZE_PREMIUM,
  ATTACHMENT_MAX_SIZE_NON_PREMIUM,
  ATTACHMENT_MAX_SIZE_BOT,
  BASE64_IMAGE_MAX_SIZE,
  ATTACHMENT_UPLOAD_CHUNK_THRESHOLD,
  ATTACHMENT_UPLOAD_MAX_CHUNKS,
  resolveAttachmentUploadPartSize,
  MIN_TEMP_BAN_DURATION_SECONDS,
  MAX_TEMP_BAN_DURATION_SECONDS,
  GuildVerificationLevel,
  getEffectiveGuildVerificationLevel,
  GuildMFALevel,
  getEffectiveGuildMfaLevel,
  GuildSplashCardAlignment,
  SystemChannelFlags,
  SystemChannelFlagsDescriptions,
  GuildOperations,
  GuildOperationsDescriptions,
  GuildMemberProfileFlags,
  GuildMemberProfileFlagsDescriptions,
  GuildExplicitContentFilterTypes,
  GuildNSFWLevel,
  normalizeLegacyNsfwLevel,
  ContentWarningLevel,
  CONTENT_WARNING_TEXT_MAX_LENGTH,
  MAX_SELF_ASSIGNABLE_ROLE_SECTIONS,
  MAX_SELF_ASSIGNABLE_ROLES_PER_SECTION,
  SELF_ASSIGNABLE_ROLE_SECTION_CONTENT_MAX_LENGTH,
  SELF_ASSIGNABLE_ROLE_DESCRIPTION_MAX_LENGTH,
  ROLES_PAGE_MENTION_TOKEN,
  ROLES_PAGE_MENTION_PLAIN_TEXT,
  SELF_ASSIGNABLE_ROLE_SECTION_AUDIT_KEYS,
  GuildFeatures,
  clampVoiceChannelBitrate,
  resolveVoiceChannelBitrate,
  JoinSourceTypes,
  GUILD_MEMBERS_REINDEX_AFTER_TIMESTAMP,
  GuildFolderIconSchema,
  StickerAnimationOptionsSchema,
  RenderSpoilersSchema,
  TimeFormatTypesSchema,
  TimestampFormatTypesSchema,
  UserNotificationSettingsSchema,
  RelationshipTypesSchema,
  UserPremiumTypesSchema,
  UserAuthenticatorTypesSchema,
  SensitiveMediaFilterLevelSchema,
  SensitiveMediaGuildFilterLevelSchema,
  MentionReplyPreferencesSchema,
  ProfilePrivacyLevelSchema,
  GuildMemberResponse,
  GuildBanResponse,
  GuildMemberListResponse,
  GuildBanListResponse,
  ChannelTypes,
  GUILD_TEXT_BASED_CHANNEL_TYPES,
  isGuildVoiceLikeChannelType,
  TEXT_BASED_CHANNEL_TYPES,
  ANNOUNCEMENT_CONVERTIBLE_CHANNEL_TYPES,
  CHANNEL_FOLLOW_TARGET_TYPES,
  WebhookTypes,
  AUTOMATIC_VOICE_REGION_ID,
  ChannelOverwriteTypes,
  InviteTypes,
  MessageTypes,
  isMessageTypeDeletable,
  MessageReferenceTypes,
  AllowedMentionParseTypes,
  MessageFlags,
  MessageFlagsDescriptions,
  SENDABLE_MESSAGE_FLAGS,
  MessageAttachmentFlags,
  MessageAttachmentFlagsDescriptions,
  EmbedMediaFlags,
  MessageEmbedTypes,
  Permissions,
  ALL_PERMISSIONS,
  DEFAULT_PERMISSIONS,
  CHANNEL_REINDEX_AFTER_TIMESTAMP,
  THREAD_CHANNEL_TYPES,
  PUBLIC_THREAD_CHANNEL_TYPES,
  THREAD_ONLY_CHANNEL_TYPES,
  TEXT_THREAD_PARENT_CHANNEL_TYPES,
  THREAD_PARENT_CHANNEL_TYPES,
  WEBHOOK_CHANNEL_TYPES,
  THREAD_FEATURE_CHANNEL_TYPES,
  publicThreadTypeFor,
  resolveTextThreadType,
  ServerMessageFlags,
  THREAD_MESSAGE_FLAG_MASK,
  ChannelFlags,
  settableChannelFlags,
  ThreadMemberFlags,
  isValidThreadMemberSettingsFlags,
  ReadStateFlags,
  CHANNEL_OVERRIDE_FLAG_MASK,
  ForumLayoutTypes,
  ForumSortOrderTypes,
  ForumTagSettings,
  THREAD_AUTO_ARCHIVE_DURATIONS,
  DEFAULT_THREAD_AUTO_ARCHIVE_DURATION,
  THREAD_NAME_MIN_LENGTH,
  THREAD_NAME_MAX_LENGTH,
  FORUM_TOPIC_MAX_LENGTH,
  MAX_FORUM_TAGS_PER_CHANNEL,
  FORUM_TAG_NAME_MAX_LENGTH,
  MAX_APPLIED_TAGS_PER_THREAD,
  MAX_THREAD_MEMBERS,
  THREAD_MEMBER_COUNT_DISPLAY_CAP,
  THREAD_MEMBER_IDS_PREVIEW_SIZE,
  MAX_ACTIVE_THREADS_PER_GUILD,
  MAX_PINNED_THREADS_PER_FORUM,
  MAX_ROLE_MENTION_THREAD_ADDS,
  THREAD_ARCHIVED_LIST_MIN_LIMIT,
  THREAD_ARCHIVED_LIST_MAX_LIMIT,
  THREAD_ARCHIVED_LIST_DEFAULT_LIMIT,
  THREAD_SEARCH_MIN_LIMIT,
  THREAD_SEARCH_MAX_LIMIT,
  THREAD_SEARCH_MAX_OFFSET,
  THREAD_SEARCH_NAME_MAX_LENGTH,
  THREAD_SEARCH_MAX_TAGS,
  POST_DATA_MAX_IDS,
  FORUM_UNREADS_MAX_THREADS,
  FORUM_UNREAD_COUNT_CAP,
  MAX_THREAD_ARCHIVES_PER_SWEEP_TICK,
  THREAD_SCOPE_MAX,
  SEARCH_INDEX_ENQUEUE_MAX,
  THREAD_RATE_LIMIT_PER_USER_MAX,
  ThreadMemberResponse,
  ThreadParentSettingsRpcResponse,
  ThreadMemberRpcResponse,
  ChannelTypeSchema,
  ChannelOverwriteTypeSchema,
  ChannelNameType,
  GeneralChannelNameType,
  VanityURLCodeType,
  AuditLogReasonType,
  GuildVerificationLevelSchema,
  GuildVerificationLevelInputSchema,
  GuildMFALevelSchema,
  GuildExplicitContentFilterSchema,
  DefaultMessageNotificationsSchema,
  NSFWLevelSchema,
  ContentWarningLevelSchema,
  SplashCardAlignmentSchema,
  JoinSourceTypeSchema,
  PermissionStringType,
  RtcRegionResponse,
  ChannelSlowmodeStateResponse,
  TypingCooldownResponse,
  CallEligibilityResponse,
  ChannelResponse,
  ThreadChannelResponse,
  ChannelNicknameOverrides,
  ChannelPartialResponse,
  ChannelListResponse,
  RtcRegionListResponse,
  MessageEmbedResponse,
  POLLS_CLIENT_FEATURE,
  POLL_RESULT_EMBED_TYPE,
  POLL_FINALIZE_GRACE_MS,
  POLL_CHANNEL_TYPES,
  PollCreateRequest,
  PollVoteRequest,
  MessagePollResponse,
  MessageReferenceTypeSchema,
  AllowedMentionParseTypeSchema,
  hasVisibleContent,
  MessageResponseSchema,
  ChannelPinsResponse,
  ReactionUsersListResponse,
  PollAnswerVotersResponse,
  ReactionUsersPageResponse,
  MessageSearchResponse,
  MessageListResponse,
  BulkMessageFetchResponse,
  MessagePurgeResponse,
  HiddenProfileBadgesType,
  ProfileBadgePreviewRequest,
  ProfileBadgePreviewResponse,
  AdminProfileBadgeResponse,
  Locales,
  AllLocales,
  resolveFormattingLocale,
  LocaleSchema,
  RegionalFormatSchema,
  UserPartialResponse,
  UserPrivateResponse,
  UserUpdateResponse,
  EmailChangeStartResponse,
  EmailChangeVerifyOriginalResponse,
  EmailChangeRequestNewResponse,
  PasswordChangeStartResponse,
  PasswordChangeVerifyResponse,
  PasswordChangeCompleteResponse,
  UserPasswordUpdateResponse,
  UserAccountDeleteResponse,
  RecoveryKitStatusResponse,
  RecoveryKitCreateResponse,
  CustomStatusResponse,
  UserSettingsResponse,
  UserGuildSettingsResponse,
  RelationshipResponse,
  SavedMessageEntryListResponse,
  EmailTokenResponse,
  UserTagCheckResponse,
  UserProfileFullResponse,
  UserNotesRecordResponse,
  UserNoteResponse,
  RegisterMobileDeviceResponse,
  MobileDevicesListResponse,
  PreloadMessagesResponse,
  PushSubscribeResponse,
  PushSubscriptionsListResponse,
  BulkIgnoreFriendRequestsResponse,
  RelationshipListResponse,
  EmailType,
  EmailBlocklistEntryType,
  DiscriminatorType,
  UsernameType,
  GlobalNameType,
  PasswordType,
  WebhookNameType,
  DateOfBirthUpdateRequest,
  DateOfBirthUpdateResponse,
  ClaimAccountRequest,
  ClaimAccountResponse,
  EmailVerificationCodeResponse,
  EmailVerificationConfirmRequest,
  SudoEmailCodeResponse,
  RegisterRequest,
  UsernameInstanceRegisterRequest,
  UsernameSuggestionsRequest,
  UsernameAvailabilityQuery,
  LoginRequest,
  UsernameInstanceLoginRequest,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  ResetPasswordTokenParam,
  ValidateResetPasswordTokenResponse,
  EmailRevertRequest,
  VerifyEmailRequest,
  SudoVerificationSchema,
  SsoStatusResponse,
  SsoStartResponse,
  AuthTokenWithUserIdResponse,
  AuthLoginResponse,
  SsoCompleteResponse,
  RecoverAccountRequest,
  RecoverAccountResponse,
  AuthRegisterSuccessResponse,
  AuthRegisterResponse,
  AuthSessionsResponse,
  WebAuthnAuthenticationOptionsResponse,
  UsernameSuggestionsResponse,
  UsernameAvailabilityResponse,
  HandoffInitiateRequest,
  HandoffInitiateResponse,
  HandoffInfoResponse,
  HandoffStatusResponse,
  SsoStartRequest,
  SsoCompleteRequest,
  MfaTotpRequest,
  MfaTicketRequest,
  AuthorizeIpRequest,
  SignInLinkRequest,
  IpAuthorizationPollQuery,
  IpAuthorizationPollResponse,
  WebAuthnAuthenticateRequest,
  WebAuthnMfaRequest,
  HandoffCompleteRequest,
  HandoffCodeParam,
  HandoffCompleteResponse,
  HandoffStatusRequest,
  HandoffCancelRequest,
  EnableMfaTotpRequest,
  DisableTotpRequest,
  MfaBackupCodesRequest,
  MfaBackupCodesResponse,
  MfaBackupCodesChallengeStartResponse,
  MfaBackupCodesChallengeResendRequest,
  MfaBackupCodesChallengeVerifyRequest,
  MfaBackupCodesChallengeVerifyResponse,
  MfaBackupCodesChallengeRegenerateRequest,
  WebAuthnCredentialResponse,
  WebAuthnCredentialListResponse,
  WebAuthnChallengeResponse,
  WebAuthnRegisterRequest,
  WebAuthnCredentialUpdateRequest,
  WebAuthnTwoFactorRequest,
  WebAuthnTwoFactorResponse,
  SudoMfaMethodsResponse,
  LogoutAuthSessionsWithVerificationRequest,
  IdentifyRequest,
  IdentifyResponse,
  EmailCodeSendRequest,
  EmailCodeSendResponse,
  EmailCodeVerifyRequest,
  EmailCodeVerifyResponse,
  AccountHandoffRequest,
  AccountHandoffResponse,
  AccountHandoffRedeemRequest,
  CaptchaChallengeResponse,
  AccountIdentityLockReasonSchema,
  InstanceAppPublicSchema,
  AccountIdentityModeSchema,
  TagStyleSchema,
  InstanceRegistrationModeSchema,
  InstanceRegistrationSchema,
  InstanceNoticeSchema,
  InstanceBadgesQuery,
  InstanceBadgesResponse,
  WellKnownFluxerResponse,
  InstanceAccountIdentityUpdateRequest,
  InstanceSetupTokenCheckRequest,
  InstanceAccountIdentityResponse,
  BACKGROUND_READ_TIMEOUT_MS,
  getLoadedCassandraDriver,
  initCassandra,
  shutdownCassandra,
  getClient,
  getSerialConsistency,
  nextWriteTimestamp,
  ensureGeoipDatabaseOnStartup,
  buildAPIConfigFromMaster,
  buildAPIServerOptions,
  initializeConfig,
  getConfig,
  Config
};
//# sourceMappingURL=chunk-M6QTSQZG.js.map
