function denied(message) {
  const error = new Error(message);
  error.name = "FirebaseUidMappingError";
  error.status = 403;
  return error;
}

function validUid(value) {
  return typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 128 &&
    !/[\u0000-\u0020\u007f]/.test(value);
}

/**
 * Resolve a legacy account to a Firebase Auth UID using an independently
 * provisioned, server-owned mapping index.
 *
 * readUidMappings must query only a trusted server-side mapping store and
 * return all exact matches for the complete legacy identity tuple. It must
 * not derive a UID from a phone number, RTDB key, submitted role or record.
 *
 * No mapping is created or repaired here. Missing, duplicate, malformed,
 * mismatched or unreadable mappings fail closed.
 */
export function createFirebaseUidMappingResolver({ readUidMappings }) {
  if (typeof readUidMappings !== "function") {
    throw new TypeError("A trusted Firebase UID mapping reader is required.");
  }

  return async function resolveFirebaseUid({ role, legacyNode, legacyKey, phone }) {
    if (typeof role !== "string" || !/^[a-z][a-z0-9_-]{1,31}$/.test(role) ||
        typeof legacyNode !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(legacyNode) ||
        typeof legacyKey !== "string" || !legacyKey || legacyKey.length > 256 ||
        typeof phone !== "string" || !/^\d{10}$/.test(phone)) {
      throw denied("The legacy account identity is invalid.");
    }

    let mappings;
    try {
      mappings = await readUidMappings({ role, legacyNode, legacyKey, phone });
    } catch {
      throw denied("The Firebase UID mapping could not be checked.");
    }
    if (!Array.isArray(mappings) || mappings.length !== 1) {
      throw denied(Array.isArray(mappings) && mappings.length > 1
        ? "The Firebase UID mapping is ambiguous."
        : "No verified Firebase UID mapping was found.");
    }

    const mapping = mappings[0];
    if (!mapping || typeof mapping !== "object" || Array.isArray(mapping) ||
        mapping.role !== role ||
        mapping.legacyNode !== legacyNode ||
        mapping.legacyKey !== legacyKey ||
        mapping.phone !== phone ||
        !validUid(mapping.uid)) {
      throw denied("The Firebase UID mapping does not match the legacy account.");
    }

    return Object.freeze({ uid: mapping.uid, role });
  };
}
