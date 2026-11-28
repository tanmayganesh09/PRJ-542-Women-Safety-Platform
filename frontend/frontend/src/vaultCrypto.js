/**
 * PRJ 542 Encrypted Evidence Vault Cryptographic Engine
 * Uses Web Crypto API (AES-GCM 256-bit + PBKDF2 SHA-256).
 * Operates strictly on native ArrayBuffers to eliminate Base64 stack overflow.
 */

// Generate a random 16-byte salt
export function generateSalt() {
  const salt = new Uint8Array(16);
  window.crypto.getRandomValues(salt);
  return salt;
}

// Derive a Key Encryption Key (KEK) from user 4-digit PIN using PBKDF2
export async function deriveKeyFromPin(pin, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey', 'deriveBits']
  );

  return await window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt,
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true, // Extractable so it can wrap/unwrap the data key
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt']
  );
}

// Generate or derive the 256-bit AES-GCM Master Data Key
export async function generateMasterDataKey() {
  return await window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

// Wrap and export master data key for persistence in IndexedDB vault_auth
export async function wrapKey(masterKey, kek) {
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(iv);

  const wrappedKeyBuffer = await window.crypto.subtle.wrapKey(
    'raw',
    masterKey,
    kek,
    { name: 'AES-GCM', iv: iv }
  );

  return {
    wrappedKey: wrappedKeyBuffer,
    iv: iv
  };
}

// Unwrap master data key from IndexedDB vault_auth using user PIN
export async function unwrapKey(wrappedKeyBuffer, iv, kek) {
  return await window.crypto.subtle.unwrapKey(
    'raw',
    wrappedKeyBuffer,
    kek,
    { name: 'AES-GCM', iv: iv },
    { name: 'AES-GCM', length: 256 },
    false, // Data key in volatile RAM is non-extractable
    ['encrypt', 'decrypt']
  );
}

// Encrypt a video Blob or ArrayBuffer chunk with the master key
export async function encryptVideoChunk(blobOrBuffer, masterKey) {
  let arrayBuffer;
  let mimeType = 'video/webm';

  if (blobOrBuffer instanceof Blob) {
    arrayBuffer = await blobOrBuffer.arrayBuffer();
    mimeType = blobOrBuffer.type || 'video/webm';
  } else {
    arrayBuffer = blobOrBuffer;
  }

  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(iv);

  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv },
    masterKey,
    arrayBuffer
  );

  return {
    ciphertext, // Native ArrayBuffer
    iv,         // Uint8Array(12)
    mimeType,
    size: arrayBuffer.byteLength
  };
}

// Decrypt an encrypted chunk ArrayBuffer back into a playable Blob
export async function decryptVideoChunk(ciphertext, iv, mimeType, masterKey) {
  const decrypted = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv },
    masterKey,
    ciphertext
  );

  return new Blob([decrypted], { type: mimeType || 'video/webm' });
}
