import { createHmac, timingSafeEqual } from "node:crypto";
import type { Signer } from "./types.ts";

/**
 * Local test double: HMAC-SHA256 with an in-memory key.
 *
 * Production uses AWS KMS GenerateMac / VerifyMac (HMAC_SHA_256) with the key in
 * VANTAR_GRANT_KEY_ARN (B-007) behind this same `Signer` interface. That adapter is not
 * implemented here. Never use this signer with a real key outside tests.
 */
export function hmacTestSigner(key: Uint8Array, keyId = "FAKE-test-key-1"): Signer {
  if (key.length < 16) throw new Error("hmacTestSigner: key must be at least 16 bytes");
  const keyCopy = Uint8Array.from(key);
  const mac = (bytes: Uint8Array): Buffer => createHmac("sha256", keyCopy).update(bytes).digest();
  return {
    keyId,
    sign: (bytes) => Promise.resolve(new Uint8Array(mac(bytes))),
    verify: (bytes, given) => {
      const expected = mac(bytes);
      // Length check first: timingSafeEqual throws on unequal lengths.
      if (given.length !== expected.length) return Promise.resolve(false);
      return Promise.resolve(timingSafeEqual(expected, given));
    },
  };
}
