import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import {
  fitImage,
  findImageRefs,
  imageMime,
  isLocalImageRef,
  resolveLocalImagePath,
  prepareDocsWithImages,
} from "../src/images.js";

describe("image refs", () => {
  it("识别 Markdown 与 HTML 图片引用位置", () => {
    const md = "前文\n![图](./a.png)\n正文 ![x](images/b%20c.png \"标题\")\n";
    const refs = findImageRefs(md, "markdown");
    expect(refs.map((r) => r.url)).toEqual(["./a.png", "images/b%20c.png"]);
    for (const r of refs) expect(md.slice(r.start, r.end)).toBe(r.url);

    const html = `<p>hi</p><img src="pic.png" alt="x"><img src='sub/b.png'><img src=/c.png>`;
    expect(findImageRefs(html, "html").map((r) => r.url)).toEqual(["pic.png", "sub/b.png", "/c.png"]);
  });

  it("外链 / data URL / 站内图片不算本地图片", () => {
    for (const u of [
      "https://example.com/a.png",
      "http://example.com/a.png",
      "//cdn.example.com/a.png",
      "data:image/png;base64,AAAA",
      "/images/already123",
    ]) {
      expect(isLocalImageRef(u)).toBe(false);
    }
    expect(isLocalImageRef("./a.png")).toBe(true);
    expect(isLocalImageRef("images/%E4%B8%AD.png?x=1#frag")).toBe(true);
  });

  it("解析相对路径：解码 URL、去 query/hash、支持带空格；拒绝越界与绝对路径", () => {
    const base = "/tmp/project/docs";
    expect(resolveLocalImagePath("./img/a.png", base)).toBe("/tmp/project/docs/img/a.png");
    expect(resolveLocalImagePath("img/my%20pic.png?raw=1#top", base)).toBe("/tmp/project/docs/img/my pic.png");
    expect(resolveLocalImagePath("<img/a.png>", base)).toBe("/tmp/project/docs/img/a.png");
    expect(resolveLocalImagePath("../secret.png", base)).toBeNull();
    expect(resolveLocalImagePath("../../etc/passwd", base)).toBeNull();
    expect(resolveLocalImagePath("/etc/passwd", base)).toBeNull();
  });
});

describe("image mime + compression", () => {
  it("按魔数识别四种格式，伪造扩展名按内容判断", async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    const jpg = await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 255, g: 0, b: 0 } } }).jpeg().toBuffer();
    const webp = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).webp().toBuffer();
    const gif = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).gif().toBuffer();
    expect(imageMime(new Uint8Array(png))).toBe("image/png");
    expect(imageMime(new Uint8Array(jpg))).toBe("image/jpeg");
    expect(imageMime(new Uint8Array(webp))).toBe("image/webp");
    expect(imageMime(new Uint8Array(gif))).toBe("image/gif");
    expect(imageMime(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });

  it("不超过上限时原样返回", async () => {
    const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer());
    expect(await fitImage(png, "image/png", 1_000_000)).toBe(png);
  });

  it("超限图片压缩到上限内，保留透明通道与格式", async () => {
    // 随机噪点 PNG 体积大、难压缩
    const w = 320, h = 320;
    const raw = Buffer.alloc(w * h * 4);
    for (let i = 0; i < raw.length; i += 4) {
      raw[i] = Math.floor(Math.random() * 256);
      raw[i + 1] = Math.floor(Math.random() * 256);
      raw[i + 2] = Math.floor(Math.random() * 256);
      raw[i + 3] = 200;
    }
    const big = await sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
    const fitted = await fitImage(new Uint8Array(big), "image/png", Math.floor(big.length / 2));
    expect(fitted.length).toBeLessThanOrEqual(Math.floor(big.length / 2));
    const meta = await sharp(fitted).metadata();
    expect(meta.format).toBe("png");
    expect(meta.hasAlpha).toBe(true);
  });

  it("压不进上限时明确报错（不静默丢帧/换格式）", async () => {
    const png = new Uint8Array(await sharp({ create: { width: 16, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer());
    await expect(fitImage(png, "image/png", 1)).rejects.toThrow(/超过上限/);
  });
});

describe("prepareDocsWithImages", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hspace-img-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("没有本地图片时不创建会话、原样返回", async () => {
    const docs = [{ name: "a.md", content: "# A\n\n![x](https://example.com/x.png)", format: "markdown" as const, sourceDir: dir }];
    const r = await prepareDocsWithImages(docs, {});
    expect(r.docs).toEqual(docs);
    expect(r.images).toBeUndefined();
  });

  it("有本地图片但没有基准目录时给出可操作错误", async () => {
    const docs = [{ name: "a.md", content: "![x](a.png)", format: "markdown" as const }];
    await expect(prepareDocsWithImages(docs, {})).rejects.toThrow(/--base-dir|sourcePath/);
  });

  it("引用的图片不存在 / 格式不支持 / 越界路径都给明确错误", async () => {
    const md = (p: string) => [{ name: "a.md", content: `![x](${p})`, format: "markdown" as const, sourceDir: dir }];
    await expect(prepareDocsWithImages(md("./missing.png"), {})).rejects.toThrow(/不存在/);
    writeFileSync(join(dir, "fake.png"), "not an image");
    await expect(prepareDocsWithImages(md("./fake.png"), {})).rejects.toThrow(/不支持的图片格式/);
    mkdirSync(join(dir, "sub"));
    const outside = mkdtempSync(join(tmpdir(), "hspace-out-"));
    writeFileSync(join(outside, "out.png"), Buffer.alloc(16));
    await expect(prepareDocsWithImages(md("../" + outside.split("/").pop() + "/out.png"), {})).rejects.toThrow(/不合法/);
    rmSync(outside, { recursive: true, force: true });
  });
});
