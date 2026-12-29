import { describe, expect, it } from "vitest";
import { validateImage } from "../src/image";

describe("image validation", () => {
  it.each([
    ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ["image/jpeg", [0xff, 0xd8, 0xff]],
    ["image/gif", [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]],
    ["image/webp", [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]],
  ])("recognizes %s", (mime, signature) => {
    expect(validateImage(new Uint8Array(signature), mime, 100)).toEqual({ mime });
  });

  it("rejects mismatched MIME, truncated signatures and oversize input", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(validateImage(png, "image/jpeg", 100)).toEqual({ error: "invalid_image_type" });
    expect(validateImage(png.slice(0, 4), "image/png", 100)).toEqual({ error: "invalid_image_type" });
    expect(validateImage(png, "image/png", 7)).toEqual({ error: "image_too_large" });
  });
});
