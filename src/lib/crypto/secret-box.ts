import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { encryptionKey } from '../env';

/**
 * Authenticated encryption for third-party credentials at rest.
 *
 * Used for Jira API tokens: we must be able to read them back to call the
 * API, so they cannot be hashed, but a database dump must not hand over
 * everyone's Jira access. AES-256-GCM gives confidentiality plus tamper
 * detection - a modified ciphertext fails to decrypt rather than silently
 * returning garbage.
 *
 * Stored format: `v1.<iv>.<authTag>.<ciphertext>`, all base64url. The version
 * prefix means the algorithm can be rotated later without guessing.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96 bits, the standard nonce size for GCM
const VERSION = 'v1';

// Validated on use, not at startup: an instance that never connects a
// tracker needs no key. See encryptionKey() in ../env.
const key = encryptionKey;

export function encryptSecret(plainText: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key(), iv);

  const ciphertext = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    VERSION,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

export function decryptSecret(payload: string): string {
  const [version, ivPart, tagPart, dataPart] = payload.split('.');

  if (version !== VERSION || !ivPart || !tagPart || !dataPart) {
    throw new Error('Stored secret is not in a recognised format');
  }

  const decipher = createDecipheriv(ALGORITHM, key(), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));

  return Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

/** Display form for a stored credential, e.g. `••••••••abcd`. */
export function maskSecret(plainText: string): string {
  const visible = plainText.slice(-4);
  return `${'•'.repeat(8)}${visible}`;
}
