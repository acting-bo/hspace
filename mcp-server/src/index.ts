#!/usr/bin/env node
// HSpace MCP server —— 在 AI 对话里直接把内容私密发布成「链接 + 密码」。
//
// 环境变量：
//   HSPACE_API_BASE  后端地址(默认官方托管实例)
//   HSPACE_API_KEY   可选;登录后可发更长有效期(30 天/期,可续)、更大体积、无日配额

import { createRequire } from "node:module";
import { statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
// API 客户端与 CLI(cli.ts)共用一份,省得两处各写一遍 fetch/鉴权/钳制
import {
  type PublishResult,
  type ReviewsResult,
  expiryFromDays,
  getReviews,
  oneClickUrl,
  patchPage,
  publish as callPublishApi,
  randomPin,
} from "./api.js";
import { prepareDocsWithImages, type DocLike } from "./images.js";

const API_KEY = process.env.HSPACE_API_KEY;

const callPublish = (body: Record<string, unknown>): Promise<PublishResult> =>
  callPublishApi(body, { apiKey: API_KEY });

/** sourcePath（文件或目录）→ 解析相对图片的基准目录 */
function sourceDirOf(p?: string): string | undefined {
  if (!p) return undefined;
  try {
    const abs = resolve(p);
    return statSync(abs).isDirectory() ? abs : dirname(abs);
  } catch {
    return dirname(resolve(p));
  }
}

const reviewLabels: Record<string, string> = {
  pending: "待审",
  approved: "已通过",
  changes_requested: "需修改",
  updated_pending: "已更新待复审",
  in_review: "审批中",
};
const rlabel = (s: string) => reviewLabels[s] ?? s;

function reviewsText(r: ReviewsResult): string {
  const lines: string[] = [];
  lines.push(`${r.slug} · v${r.currentVersion} · ${r.isCollection ? "合集" : "单篇"} · 审批${r.approvalEnabled ? "已开启" : "未开启"}`);
  const c = r.counts;
  lines.push(`整体状态：${rlabel(r.overallStatus)}（已通过 ${c.approved}/${c.total} · 需修改 ${c.changesRequested} · 待审 ${c.pending + c.updatedPending}）`);
  const body = (v: ReviewsResult) => {
    for (const doc of v.docs) {
      lines.push(`${v.isCollection ? `#${doc.index} ${doc.title}` : doc.title} —— ${rlabel(doc.status)}`);
      for (const e of doc.reviews) {
        lines.push(`  · ${e.reviewerName} ${rlabel(e.decision)} @ ${new Date(e.createdAt * 1000).toISOString().slice(0, 16).replace("T", " ")}`);
        if (e.comment) lines.push(`    ${e.comment.replace(/\n/g, "\n    ")}`);
      }
    }
  };
  if (r.versions && r.versions.length > 0) {
    for (const v of r.versions) {
      lines.push("");
      lines.push(`—— v${v.version}${v.version === r.currentVersion ? "（当前版）" : "（历史归档，只读）"} ——`);
      body({ ...r, ...v });
    }
  } else {
    body(r);
  }
  return lines.join("\n");
}

function resultText(r: PublishResult, password: string): string {
  const lines = [
    `已发布:${oneClickUrl(r.url, password)}`,
    `密码:${password}`,
    r.docs ? `合集共 ${r.docs.length} 篇:${r.docs.map((d) => `${d.index}. ${d.title}`).join(" / ")}` : "",
    r.expiresAt ? `有效期至:${r.expiresAt}(到期前可续期)` : "",
    "",
    "把「链接 + 密码」一起发给该看的人;没有密码无法访问。",
  ].filter(Boolean);
  return lines.join("\n");
}

// 版本从 package.json 读(同 cli.ts):握手里报的版本曾硬编码成 0.1.0 而漂移过
const VERSION: string = (createRequire(import.meta.url)("../package.json") as { version: string }).version;

const server = new McpServer({ name: "hspace", version: VERSION });

server.registerTool(
  "publish",
  {
    title: "发布单个文档",
    description:
      "把一段 HTML 或 Markdown 内容私密发布成一个带密码的公开链接,用于分享 AI 生成的单页/文档。" +
      "默认自动生成 4 位数字密码;Markdown 会被渲染成排版精良的阅读页。返回链接与密码,请把两者一起转达给用户。" +
      "【何时主动使用】当你刚生成了一份适合发给特定人看的内容(HTML demo、报告、方案、可视化等)," +
      "而用户可能想私密分享给同事/客户/小圈子时,可以主动提议「要我发成一个带密码的私密链接吗?」,得到同意后再调用。",
    inputSchema: {
      content: z.string().describe("要发布的完整内容(HTML 源码或 Markdown 文本)"),
      format: z.enum(["html", "markdown"]).describe("内容格式"),
      title: z.string().optional().describe("文件名/标题(可选,用于展示与标题回退)"),
      password: z.string().optional().describe("访问密码(可选;不填则自动生成 4 位数字)"),
      expiresInDays: z.number().optional().describe("有效天数(可选,1–30;省略用默认:匿名 7 天、登录 30 天。没有永久链接)"),
      approval: z.boolean().optional().describe("开启审批模式:审稿人免登录在阅读页一键『通过/需修改』,结果可用 get_reviews 拉取"),
      sourcePath: z.string().optional().describe("源文件/目录路径:用于把内容里的本地相对图片上传并改写(仅内容没有源路径时必须给)"),
    },
  },
  async (args) => {
    const password = args.password && args.password !== "" ? args.password : randomPin();
    try {
      const doc: DocLike = {
        name: args.title || (args.format === "markdown" ? "draft.md" : "draft.html"),
        content: args.content,
        format: args.format,
        sourceDir: sourceDirOf(args.sourcePath),
      };
      const prepared = await prepareDocsWithImages([doc], { apiKey: API_KEY });
      const body: Record<string, unknown> = {
        [args.format === "markdown" ? "markdown" : "html"]: prepared.docs[0].content,
        password,
      };
      if (args.title) body.filename = args.title;
      const exp = expiryFromDays(args.expiresInDays);
      if (exp !== undefined) body.expiresIn = exp;
      if (args.approval) body.approval = true;
      if (prepared.images) body.images = prepared.images;
      const r = await callPublish(body);
      return { content: [{ type: "text", text: resultText(r, password) }] };
    } catch (e) {
      return { content: [{ type: "text", text: `发布失败:${(e as Error).message}` }], isError: true };
    }
  }
);

server.registerTool(
  "publish_collection",
  {
    title: "发布文档合集",
    description:
      "把多篇 HTML/Markdown 文档打包成一个合集:一个链接、一个密码、一个目录页,篇目间可导航。" +
      "适合一次分享一组相关内容(如主文档 + 附录、多章节报告)。返回链接与密码,请一起转达给用户。" +
      "【何时主动使用】当你生成的是一组相关文档(而非单篇)、用户可能想一次性私密发出去时," +
      "主动提议用合集分享,得到同意后再调用;单篇用 publish。",
    inputSchema: {
      title: z.string().describe("合集标题(显示在目录页)"),
      files: z
        .array(
          z.object({
            name: z.string().describe("文件名,如 1-总览.md(用于排序与标题回退)"),
            content: z.string().describe("该篇的完整内容"),
            format: z.enum(["html", "markdown"]).describe("该篇格式"),
            sourcePath: z.string().optional().describe("该篇的源文件路径(解析该篇相对图片时用)"),
          })
        )
        .min(2)
        .describe("合集篇目(至少 2 篇);HTML 与 Markdown 可混排"),
      password: z.string().optional().describe("访问密码(可选;不填则自动生成 4 位数字)"),
      expiresInDays: z.number().optional().describe("有效天数(可选,1–30;省略用默认:匿名 7 天、登录 30 天。没有永久链接)"),
      approval: z.boolean().optional().describe("开启审批模式:合集逐篇表态,目录/侧栏/胶囊显示各篇状态"),
      baseDir: z.string().optional().describe("图片基准目录(合集各篇未单独给 sourcePath 时用)"),
    },
  },
  async (args) => {
    const password = args.password && args.password !== "" ? args.password : randomPin();
    try {
      const docs: DocLike[] = args.files.map((f) => ({
        name: f.name,
        content: f.content,
        format: f.format,
        sourceDir: sourceDirOf(f.sourcePath) ?? sourceDirOf(args.baseDir),
      }));
      const prepared = await prepareDocsWithImages(docs, { apiKey: API_KEY });
      const files = prepared.docs.map((d) => ({
        name: d.name,
        [d.format === "markdown" ? "markdown" : "html"]: d.content,
      }));
      const body: Record<string, unknown> = { files, title: args.title, password };
      const exp = expiryFromDays(args.expiresInDays);
      if (exp !== undefined) body.expiresIn = exp;
      if (args.approval) body.approval = true;
      if (prepared.images) body.images = prepared.images;
      const r = await callPublish(body);
      return { content: [{ type: "text", text: resultText(r, password) }] };
    } catch (e) {
      return { content: [{ type: "text", text: `发布失败:${(e as Error).message}` }], isError: true };
    }
  }
);

server.registerTool(
  "get_reviews",
  {
    title: "拉取审批意见",
    description:
      "读取一篇文档/合集的审批结果与修改意见(需发起审批时开启 approval)。默认只返回当前版本;version='all' 同时返回历史版本的只读归档。" +
      "适合在用户说『看看审稿人怎么说』或改稿前调用,把『需修改』意见直接拿去改下一版。",
    inputSchema: {
      slug: z.string().describe("页面/合集短码"),
      version: z.enum(["current", "all"]).optional().describe("current=当前版本(默认);all=含历史版本"),
    },
  },
  async (args) => {
    try {
      const r = await getReviews(args.slug, args.version === "all" ? "all" : "current", { apiKey: API_KEY });
      return { content: [{ type: "text", text: reviewsText(r) }] };
    } catch (e) {
      return { content: [{ type: "text", text: `拉取审批意见失败:${(e as Error).message}` }], isError: true };
    }
  }
);

server.registerTool(
  "update",
  {
    title: "更新文档内容(升版,链接不变)",
    description:
      "给已发布的单篇或合集换内容:链接和密码不变,版本号 +1,旧版审批记录保留只读归档,当前版自动切回『已更新待复审』。" +
      "单篇传 content+format;合集传 files。配合 get_reviews 可完成『拉意见 → 改稿 → 升版复审』闭环。",
    inputSchema: {
      slug: z.string().describe("要更新的页面/合集短码"),
      content: z.string().optional().describe("单篇新内容(单篇用;与 format 一起)"),
      format: z.enum(["html", "markdown"]).optional().describe("单篇内容格式"),
      title: z.string().optional().describe("合集标题(可选)"),
      files: z
        .array(
          z.object({
            name: z.string(),
            content: z.string(),
            format: z.enum(["html", "markdown"]),
            sourcePath: z.string().optional(),
          })
        )
        .min(2)
        .optional()
        .describe("合集新篇目(合集用)"),
      baseDir: z.string().optional().describe("图片基准目录(合集用)"),
      sourcePath: z.string().optional().describe("单篇源文件路径(解析相对图片用)"),
      approval: z.boolean().optional().describe("可选:同时开启/关闭审批模式"),
    },
  },
  async (args) => {
    try {
      const body: Record<string, unknown> = {};
      if (args.files && args.files.length > 0) {
        const docs: DocLike[] = args.files.map((f) => ({
          name: f.name,
          content: f.content,
          format: f.format,
          sourceDir: sourceDirOf(f.sourcePath) ?? sourceDirOf(args.baseDir),
        }));
        const prepared = await prepareDocsWithImages(docs, { apiKey: API_KEY });
        body.files = prepared.docs.map((d) => ({
          name: d.name,
          [d.format === "markdown" ? "markdown" : "html"]: d.content,
        }));
        if (args.title) body.title = args.title;
        if (prepared.images) body.images = prepared.images;
      } else if (typeof args.content === "string" && args.format) {
        const doc: DocLike = {
          name: args.title || (args.format === "markdown" ? "draft.md" : "draft.html"),
          content: args.content,
          format: args.format,
          sourceDir: sourceDirOf(args.sourcePath),
        };
        const prepared = await prepareDocsWithImages([doc], { apiKey: API_KEY });
        body[args.format === "markdown" ? "markdown" : "html"] = prepared.docs[0].content;
        if (prepared.images) body.images = prepared.images;
      } else {
        return { content: [{ type: "text", text: "请传 content+format(单篇)或 files(合集)。" }], isError: true };
      }
      if (typeof args.approval === "boolean") body.approval = args.approval;
      const r = await patchPage(args.slug, body, { apiKey: API_KEY });
      return {
        content: [{
          type: "text",
          text: `已更新 ${args.slug}${r.version ? `(v${r.version})` : ""} —— 链接不变,当前版审批状态自动切回「已更新待复审」。`,
        }],
      };
    } catch (e) {
      return { content: [{ type: "text", text: `更新失败:${(e as Error).message}` }], isError: true };
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
