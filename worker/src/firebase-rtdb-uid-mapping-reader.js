const ROLE_NODES = Object.freeze({
  driver: new Set(["drivers"]),
  serviceprovider: new Set(["serviceProviders"]),
  manager: new Set(["partners"]),
  worker: new Set(["partners"])
});

function encodeSegment(value) {
  return Array.from(new TextEncoder().encode(value), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function validIdentity({ role, legacyNode, legacyKey, phone }) {
  return typeof role === "string" &&
    Object.hasOwn(ROLE_NODES, role) &&
    ROLE_NODES[role].has(legacyNode) &&
    typeof legacyKey === "string" && legacyKey.length > 0 && legacyKey.length <= 256 &&
    typeof phone === "string" && /^\d{10}$/.test(phone);
}

/**
 * Creates a read-only adapter for a server-owned RTDB UID index.
 *
 * readRecord(path) must use a server-authenticated Firebase Admin/privileged
 * transport. It must never be exposed to browser callers. This module does
 * not create mappings, grant access, or carry credentials.
 *
 * Canonical schema:
 * authUidMappings/{role}/{legacyNode}/{hex(UTF8(legacyKey))}
 *
 * The record must repeat and match the full identity tuple. Provisioning must
 * enforce uniqueness and write this index only from a trusted migration path.
 */
export function createFirebaseRtdbUidMappingReader({ readRecord }) {
  if (typeof readRecord !== "function") {
    throw new TypeError("A trusted server-side RTDB reader is required.");
  }

  return async function readUidMappings(identity) {
    if (!identity || typeof identity !== "object" || !validIdentity(identity)) {
      throw new TypeError("The legacy identity is not valid for the UID index.");
    }

    const path = [
      "authUidMappings",
      identity.role,
      identity.legacyNode,
      encodeSegment(identity.legacyKey)
    ].join("/");

    const record = await readRecord(path);
    if (record === null || record === undefined) return [];
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      throw new TypeError("The UID index record is malformed.");
    }

    if (record.role !== identity.role ||
        record.legacyNode !== identity.legacyNode ||
        record.legacyKey !== identity.legacyKey ||
        record.phone !== identity.phone ||
        typeof record.uid !== "string" ||
        record.uid.length < 1 ||
        record.uid.length > 128 ||
        /[\u0000-\u0020\u007f]/.test(record.uid)) {
      throw new TypeError("The UID index record does not match the requested identity.");
    }

    return [Object.freeze({
      role: record.role,
      legacyNode: record.legacyNode,
      legacyKey: record.legacyKey,
      phone: record.phone,
      uid: record.uid
    })];
  };
}
