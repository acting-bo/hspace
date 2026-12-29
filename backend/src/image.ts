export type ImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

export function imageMime(bytes: Uint8Array): ImageMime | null {
  const startsWith = (signature: number[]) =>
    signature.every((value, index) => bytes[index] === value);

  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
      startsWith([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return "image/gif";
  if (bytes.length >= 12 && startsWith([0x52, 0x49, 0x46, 0x46]) &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  return null;
}

export function validateImage(bytes: Uint8Array, declaredMime: string, maxBytes: number):
  { mime: ImageMime } | { error: "image_too_large" | "invalid_image_type" } {
  if (bytes.length > maxBytes) return { error: "image_too_large" };
  const mime = imageMime(bytes);
  if (!mime || mime !== declaredMime.toLowerCase()) return { error: "invalid_image_type" };
  return { mime };
}

/** 文档里引用到的站内图片 id（md `![](/images/<id>)` 与 HTML `<img src="/images/<id>">`） */
export function referencedImageIds(content: string): string[] {
  const ids = new Set<string>();
  const md = /!\[[^\]]*\]\(\s*<?\/images\/([A-Za-z0-9_-]+)(?:[?#][^)\s>]*)?>?(?:\s+["'][^"']*["'])?\s*\)/g;
  const html = /<img\b[^>]*?\bsrc\s*=\s*(?:"\/images\/([A-Za-z0-9_-]+)[^"]*"|'\/images\/([A-Za-z0-9_-]+)[^']*'|\/images\/([A-Za-z0-9_-]+))/gi;
  let m: RegExpExecArray | null;
  while ((m = md.exec(content))) ids.add(m[1]);
  while ((m = html.exec(content))) ids.add(m[1] ?? m[2] ?? m[3]);
  return [...ids];
}

/** 文档里所有 `/images/<id>` 引用都必须来自本次上传会话，防止引用别人的图片 */
export function validateImageRefs(content: string, allowed: Set<string>): { ok: true } | { ok: false; id: string } {
  for (const id of referencedImageIds(content)) {
    if (!allowed.has(id)) return { ok: false, id };
  }
  return { ok: true };
}
