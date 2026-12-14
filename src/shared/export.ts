export const EXPORT_LINK_TTL_MS = 15 * 60_000;

type ExportLinkPayload = {
  v: 1;
  userId: string;
  attachmentId: string;
  exp: number;
};

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const normal = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normal.padEnd(Math.ceil(normal.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signExportLink(
  secret: string,
  userId: string,
  attachmentId: string,
  expiresAt: number,
): Promise<string> {
  const payload: ExportLinkPayload = {
    v: 1,
    userId,
    attachmentId,
    exp: expiresAt,
  };
  const encoded = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(encoded),
  );

  return `${encoded}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifyExportLink(
  secret: string,
  token: string,
  userId: string,
  now = Date.now(),
): Promise<{ attachmentId: string } | null> {
  const [encoded, signatureValue] = token.split(".");

  if (!encoded || !signatureValue) {
    return null;
  }

  let payload: ExportLinkPayload;

  try {
    payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(encoded)),
    ) as ExportLinkPayload;
  } catch {
    return null;
  }

  if (
    payload.v !== 1 ||
    payload.userId !== userId ||
    !payload.attachmentId ||
    typeof payload.exp !== "number" ||
    payload.exp <= now
  ) {
    return null;
  }

  try {
    const key = await hmacKey(secret);
    const signature = base64UrlDecode(signatureValue);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature.buffer as ArrayBuffer,
      new TextEncoder().encode(encoded),
    );

    return valid ? { attachmentId: payload.attachmentId } : null;
  } catch {
    return null;
  }
}
