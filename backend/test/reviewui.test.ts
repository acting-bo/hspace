import { describe, expect, it } from "vitest";
import {
  readingPage,
  tocPage,
  readerWidget,
  injectHtmlReview,
  injectCollectionNav,
  reviewErrorPage,
  type ReviewPageData,
} from "../src/html";

const baseReview = (over: Partial<ReviewPageData> = {}): ReviewPageData => ({
  version: 1,
  docIndex: 0,
  status: "pending",
  overallStatus: "pending",
  approved: 0,
  total: 1,
  changesRequested: 0,
  pending: 1,
  reviewer: { mode: "input" },
  entries: [],
  isCollection: false,
  ...over,
});

describe("Markdown 阅读页审批区", () => {
  it("公共链：渲染必填称呼输入框 + 同源表单 POST /__review", () => {
    const out = readingPage({ title: "T", articleHtml: "<p>x</p>", toc: [], review: baseReview() });
    expect(out).toContain('id="review"');
    expect(out).toContain('method="POST" action="/__review"');
    expect(out).toContain('<input type="hidden" name="doc" value="0">');
    expect(out).toContain('name="reviewer"');
    expect(out).toContain("required");
    expect(out).toContain('value="approved"');
    expect(out).toContain('value="changes_requested"');
    // 前端校验与 localStorage 记忆预填
    expect(out).toContain("hs-reviewer-name");
    expect(out).toContain("请填写你的称呼");
    expect(out).toContain("请填写修改意见");
  });

  it("每人一链有标签：只读身份、不出称呼输入框", () => {
    const out = readingPage({
      title: "T",
      articleHtml: "<p>x</p>",
      toc: [],
      review: baseReview({ reviewer: { mode: "grant", name: "张三" } }),
    });
    expect(out).toContain("以「张三」身份表态");
    expect(out).not.toContain('name="reviewer"');
  });

  it("已有表态明细与提交成功提示；称呼/意见严格转义", () => {
    const out = readingPage({
      title: "T",
      articleHtml: "<p>x</p>",
      toc: [],
      review: baseReview({
        docIndex: 2,
        isCollection: true,
        status: "changes_requested",
        entries: [
          {
            name: '<script>alert(1)</script>',
            decision: "changes_requested",
            comment: "<img src=x onerror=alert(1)>",
            at: 1_700_000_000,
          },
        ],
        reviewed: "changes_requested",
      }),
    });
    expect(out).toContain("已提交：需修改");
    expect(out).not.toContain("<script>alert(1)</script>");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).not.toContain("<img src=x onerror=alert(1)>");
    expect(out).toContain('name="doc" value="2"');
  });

  it("未传 review 时不含任何审批 UI", () => {
    const out = readingPage({ title: "T", articleHtml: "<p>x</p>", toc: [] });
    expect(out).not.toContain('id="review"');
    expect(out).not.toContain("/__review");
  });
});

describe("合集目录页审批进度", () => {
  it("顶部汇总 + 逐篇状态徽标", () => {
    const docs = [
      { index: 1, title: "一", status: "approved" },
      { index: 2, title: "二", status: "changes_requested" },
      { index: 3, title: "三", status: "pending" },
    ];
    const out = tocPage("教程", docs, "3 篇 · 2026-01-01 分享", undefined, {
      overallStatus: "changes_requested",
      approved: 1,
      total: 3,
      changesRequested: 1,
      pending: 1,
    });
    expect(out).toContain("审批进度：需修改");
    expect(out).toContain("已通过 1/3");
    expect(out).toContain('<span class="st approved"></span>');
    expect(out).toContain('<span class="st changes_requested"></span>');
    expect(out).toContain('<span class="st pending"></span>');
  });
});

describe("HTML 篇目 Shadow DOM 审批入口", () => {
  const review = {
    version: 2,
    docIndex: 1,
    status: "updated_pending",
    overallStatus: "updated_pending",
    approved: 0,
    total: 1,
    changesRequested: 0,
    pending: 1,
    reviewer: { mode: "input" as const },
    entries: [],
    isCollection: true,
  };

  it("readerWidget 注入 Shadow DOM 表单与审批段", () => {
    const out = readerWidget({
      nav: { collectionTitle: "教程", docs: [{ index: 1, title: "一", status: "pending" }, { index: 2, title: "二" }], current: 1 },
      toc: [],
      prefs: false,
      review,
    });
    expect(out).toContain("attachShadow");
    expect(out).toContain('id=\\"hrf\\"');
    expect(out).toContain('action=\\"/__review\\"');
    expect(out).toContain('name=\\"doc\\" value=\\"1\\"');
    expect(out).toContain('name=\\"reviewer\\"');
    expect(out).toContain("hs-reviewer-name");
    // 胶囊状态点跟随当前篇
    expect(out).toContain('class=\\"dot pending\\"');
  });

  it("单篇裸 HTML 开启审批：保留原文、插入表态入口", () => {
    const html = "<!doctype html><html><body><h1>原页面</h1></body></html>";
    const out = injectHtmlReview(html, { ...review, isCollection: false, docIndex: 0 });
    expect(out.startsWith("<!doctype html><html><body><h1>原页面</h1>")).toBe(true);
    expect(out).toContain('id=\\"hrf\\"');
    expect(out).toContain("审阅表态");
  });

  it("合集 HTML 篇目：审批配置随 injectCollectionNav 一起注入", () => {
    const html = "<html><body>hi</body></html>";
    const nav = { collectionTitle: "教程", docs: [{ index: 1, title: "一", status: "approved" }, { index: 2, title: "二" }], current: 2 };
    const out = injectCollectionNav(html, nav, { ...review, docIndex: 2, status: "pending" });
    expect(out).toContain('id=\\"hrf\\"');
    expect(out).toContain('<script');
  });
});

describe("表态校验失败页", () => {
  it("错误信息与返回链接均转义，保留返回上一页按钮", () => {
    const out = reviewErrorPage('<script>alert(1)</script>', '/2?x="><script>');
    expect(out).not.toContain("<script>alert(1)</script>");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("返回上一页（保留已填内容）");
  });
});

describe("内联脚本语法", () => {
  const scriptsOf = (html: string) =>
    [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);

  it("审批阅读页与 HTML 表态入口的内联脚本均可编译", () => {
    const md = readingPage({
      title: "T",
      articleHtml: "<p>x</p>",
      toc: [],
      review: baseReview({ isCollection: true, docIndex: 1 }),
    });
    const html = injectHtmlReview(
      "<!doctype html><html><body>x</body></html>",
      {
        version: 1,
        docIndex: 0,
        status: "pending",
        overallStatus: "pending",
        approved: 0,
        total: 1,
        changesRequested: 0,
        pending: 1,
        reviewer: { mode: "input" },
        entries: [],
        isCollection: false,
      },
    );
    const err = reviewErrorPage("err", "/");
    for (const body of [md, html, err]) {
      const scripts = scriptsOf(body);
      expect(scripts.length).toBeGreaterThan(0);
      for (const s of scripts) expect(() => new Function(s)).not.toThrow();
    }
  });
});
