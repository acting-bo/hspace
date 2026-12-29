// VS Code 插件端的图片直传：与 CLI/MCP 相同的解析/压缩/上传规则。
// 解析相对路径以源文件所在目录为基准（合集逐篇各自目录），不读取目录外文件。

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { ApiClient, ApiError } from "./api";

export type ImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

export class ImagesError extends Error {}

export interface ImageDoc {
  name: string;
  content: string;
  format: "markdown" | "html";
  baseDir?: string;
}

export interface ImageRef {
  start: number;
  end: number;
  url: string;
}

export interface AttachedImages {
  sessionId: string;
  token: string;
  ids: string[];
}

export function imageMime(bytes: Uint8Array): ImageMime | null {
  const startsWith = (sig: number[]) => sig.every((v, i) => bytes[i] === v);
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

export function findImageRefs(content: string, format: "markdown" | "html"): ImageRef[] {
  const refs: ImageRef[] = [];
  if (format === "markdown") {
    const re = /!\[[^\]]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/gd;
    for (const m of content.matchAll(re)) {
      const idx = (m as unknown as { indices?: Array<[number, number]> }).indices?.[1];
      if (idx) refs.push({ start: idx[0], end: idx[1], url: m[1] });
    }
  }
  const hre = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gid;
  for (const m of content.matchAll(hre)) {
    const indices = (m as unknown as { indices?: Array<[number, number] | undefined> }).indices;
    for (let g = 1; g <= 3; g++) {
      const idx = indices?.[g];
      if (idx) {
        refs.push({ start: idx[0], end: idx[1], url: m[g] });
        break;
      }
    }
  }
  return refs.sort((a, b) => a.start - b.start);
}

export function isLocalImageRef(raw: string): boolean {
  const u = raw.trim().replace(/^<|>$/g, "");
  if (!u) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u)) return false;
  if (u.startsWith("/images/")) return false;
  return true;
}

export function resolveLocalImagePath(raw: string, baseDir: string): string | null {
  let p = raw.trim().replace(/^<|>$/g, "");
  p = p.split("#")[0].split("?")[0];
  if (!p) return null;
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep */
  }
  if (isAbsolute(p)) return null;
  const root = resolve(baseDir);
  const abs = resolve(root, p);
  const rel = relative(root, abs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
  return abs;
}

const MAX_INPUT_BYTES = 100 * 1024 * 1024;
const MAX_INPUT_PIXELS = 100_000_000;

/** 可选加载 sharp（打包版插件不含原生依赖时，超限图片给明确错误而不是静默失败） */
function loadSharp(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require("sharp");
  } catch {
    return null;
  }
}

export async function fitImage(bytes: Uint8Array, mime: ImageMime, maxBytes: number): Promise<Uint8Array> {
  if (bytes.length <= maxBytes) return bytes;
  const sharp = loadSharp();
  if (!sharp) {
    throw new ImagesError(
      `图片超过单图上限（${Math.round(maxBytes / 1024)} KB），当前插件环境不支持自动压缩——请先压缩图片后再发布。`,
    );
  }
  let meta: { width?: number; height?: number; pageHeight?: number };
  try {
    meta = await sharp(Buffer.from(bytes), { animated: mime === "image/gif", limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" }).metadata();
  } catch (e) {
    throw new ImagesError(`图片无法解码:${(e as Error).message}`);
  }
  const w0 = meta.width ?? 0;
  const h0 = Math.max(1, meta.pageHeight ?? meta.height ?? 0);
  if (!w0 || w0 * h0 > MAX_INPUT_PIXELS) {
    throw new ImagesError(`图片像素过大（上限 ${MAX_INPUT_PIXELS} 像素），拒绝解码`);
  }
  const scales = [0.85, 0.7, 0.55, 0.4, 0.3, 0.2, 0.12];
  const qualities = mime === "image/png" ? [100] : [82, 72, 62, 52, 42];
  for (const scale of scales) {
    for (const quality of qualities) {
      try {
        let pipe = sharp(Buffer.from(bytes), { animated: mime === "image/gif", limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" })
          .rotate()
          .resize({ width: Math.max(1, Math.round(w0 * scale)), withoutEnlargement: true });
        if (mime === "image/jpeg") pipe = pipe.jpeg({ quality, mozjpeg: true });
        else if (mime === "image/png") pipe = pipe.png({ compressionLevel: 9, palette: true });
        else if (mime === "image/webp") pipe = pipe.webp({ quality });
        else pipe = pipe.gif({ effort: 3 });
        const out = await pipe.toBuffer();
        if (out.length <= maxBytes) return new Uint8Array(out);
      } catch {
        /* try smaller */
      }
    }
  }
  const kind = mime === "image/gif" ? "GIF 动画" : mime.replace("image/", "").toUpperCase();
  throw new ImagesError(`图片压缩后仍超过上限（${Math.round(maxBytes / 1024)} KB），无法在不丢帧/不换格式的前提下满足限制`);
}

interface ResolvedImage {
  absPath: string;
  relPath: string;
  bytes: Uint8Array;
  mime: ImageMime;
  refs: { docIndex: number; start: number; end: number }[];
}

function analyze(docs: ImageDoc[]): ResolvedImage[] {
  const byPath = new Map<string, ResolvedImage>();
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i];
    const refs = findImageRefs(doc.content, doc.format).filter((r) => isLocalImageRef(r.url));
    if (refs.length === 0) continue;
    if (!doc.baseDir) {
      throw new ImagesError(`文档「${doc.name}」包含本地图片引用，但没有可用的源文件目录。`);
    }
    for (const ref of refs) {
      const abs = resolveLocalImagePath(ref.url, doc.baseDir);
      if (!abs) {
        throw new ImagesError(`文档「${doc.name}」的图片路径 ${ref.url} 不合法：只允许源文件目录内的相对路径。`);
      }
      let existing = byPath.get(abs);
      if (!existing) {
        let st;
        try {
          st = statSync(abs);
        } catch {
          throw new ImagesError(`文档「${doc.name}」引用的图片不存在:${ref.url}`);
        }
        if (!st.isFile()) throw new ImagesError(`文档「${doc.name}」引用的不是文件:${ref.url}`);
        if (st.size > MAX_INPUT_BYTES) throw new ImagesError(`图片文件过大（上限 100 MB）:${ref.url}`);
        const bytes = new Uint8Array(readFileSync(abs));
        const mime = imageMime(bytes);
        if (!mime) throw new ImagesError(`不支持的图片格式（支持 PNG/JPEG/WebP/GIF，不收 SVG）:${ref.url}`);
        existing = { absPath: abs, relPath: relative(doc.baseDir, abs), bytes, mime, refs: [] };
        byPath.set(abs, existing);
      }
      existing.refs.push({ docIndex: i, start: ref.start, end: ref.end });
    }
  }
  return [...byPath.values()];
}

async function uploadWithRetry(
  client: ApiClient,
  sessionId: string,
  token: string,
  mime: string,
  bytes: Uint8Array,
  key: string,
): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await client.uploadImage(sessionId, token, mime, bytes, key);
      return r.id;
    } catch (e) {
      lastErr = e;
      const status = e instanceof ApiError ? e.status : 0;
      if (status >= 400 && status < 500 && status !== 429) break;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw new ImagesError(`图片上传失败:${lastErr instanceof Error ? lastErr.message : "network error"}`);
}

export async function prepareDocsWithImages(
  docs: ImageDoc[],
  client: ApiClient,
): Promise<{ docs: ImageDoc[]; images?: AttachedImages; uploaded: number }> {
  const images = analyze(docs);
  if (images.length === 0) return { docs, images: undefined, uploaded: 0 };

  const session = await client.createImageSession();
  const { maxImages, maxImageBytes, maxTotalBytes } = session.limits;
  if (images.length > maxImages) {
    throw new ImagesError(
      `本次发布引用了 ${images.length} 张图片，超过上限（${maxImages} 张）——登录后最多 100 张、单图 5 MB；匿名 10 张、单图 1 MB。`,
    );
  }

  const prepared: { img: ResolvedImage; bytes: Uint8Array }[] = [];
  let total = 0;
  for (const img of images) {
    let bytes = img.bytes;
    if (bytes.length > maxImageBytes) {
      try {
        bytes = await fitImage(bytes, img.mime, maxImageBytes);
      } catch (e) {
        throw new ImagesError(`图片「${img.relPath}」${(e as Error).message}`);
      }
    }
    total += bytes.length;
    prepared.push({ img, bytes });
  }
  if (total > maxTotalBytes) {
    throw new ImagesError(`图片总大小超过本次上传上限（${Math.round(maxTotalBytes / 1024 / 1024)} MB）。`);
  }

  const ids: string[] = new Array(prepared.length);
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const i = cursor++;
      if (i >= prepared.length) return;
      const { img, bytes } = prepared[i];
      const key = createHash("sha256").update(bytes).update(img.mime).digest("hex");
      ids[i] = await uploadWithRetry(client, session.sessionId, session.uploadToken, img.mime, bytes, key);
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  const idByPath = new Map<string, string>();
  prepared.forEach(({ img }, i) => idByPath.set(img.absPath, ids[i]));
  const rewritten = docs.map((doc, docIndex) => {
    const refs: { start: number; end: number; absPath: string }[] = [];
    for (const img of images) {
      for (const ref of img.refs) {
        if (ref.docIndex === docIndex) refs.push({ start: ref.start, end: ref.end, absPath: img.absPath });
      }
    }
    refs.sort((a, b) => b.start - a.start);
    let content = doc.content;
    for (const ref of refs) {
      content = content.slice(0, ref.start) + `/images/${idByPath.get(ref.absPath)!}` + content.slice(ref.end);
    }
    return { ...doc, content };
  });

  return { docs: rewritten, images: { sessionId: session.sessionId, token: session.uploadToken, ids }, uploaded: prepared.length };
}
