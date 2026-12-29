import { describe, expect, it } from "vitest";
import { serveConsole } from "../src/console";
import { signSession } from "../src/crypto";

type Row = Record<string, unknown>;

/** 极简 D1/R2 假实现：按 SQL 片段回放固定数据，验证 console 服务端渲染与汇总接线 */
function fakeEnv(pages: Row[], reviews: Row[], indexJson: unknown) {
  const db = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...b: unknown[]) {
          binds = b;
          return stmt;
        },
        async first() {
          if (sql.includes("FROM users")) return { github_login: "lancedev" };
          if (sql.includes("FROM api_keys")) return { created_at: 1_700_000_000 };
          return null;
        },
        async all() {
          if (sql.includes("FROM pages WHERE owner_id")) return { results: pages };
          if (sql.includes("FROM saves")) return { results: [] };
          if (sql.includes("FROM reviews")) {
            const slug = binds[0];
            return { results: reviews.filter((r) => r.slug === slug) };
          }
          return { results: [] };
        },
        async run() {
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
    async batch() {
      return [];
    },
  };
  const bucket = {
    async get() {
      return { text: async () => JSON.stringify(indexJson) };
    },
  };
  return {
    DB: db,
    BUCKET: bucket,
    RATELIMIT: { get: async () => null, put: async () => {} },
    SESSION_SECRET: "test-session-secret",
    COOKIE_SIGNING_SECRET: "test-cookie-secret",
    SAVE_MAX: "200",
    ANON_MAX_HITS: "10000",
    USERCONTENT_DOMAIN: "zhanjian.space",
  } as never;
}

async function signedInRequest() {
  const cookie = await signSession("test-session-secret", "gh:1", Math.floor(Date.now() / 1000) + 3600);
  return new Request("https://hspace.zhanjian.space/console", {
    headers: { cookie: `__Host-hs_sess=${cookie}` },
  });
}

describe("console 审批汇总", () => {
  const pages = [
    {
      slug: "coll1",
      filename: "审稿合集<script>alert(1)</script>",
      created_at: 1_700_000_000,
      expires_at: null,
      hits: 3,
      protected: 1,
      object_key: "pages/coll1/index.json",
      version: 1,
      approval_enabled: 1,
    },
    {
      slug: "plain1",
      filename: "普通稿",
      created_at: 1_700_000_000,
      expires_at: null,
      hits: 0,
      protected: 0,
      object_key: "pages/plain1.md",
      version: 1,
      approval_enabled: 0,
    },
  ];
  const reviews = [
    { id: "r1", seq: 1, slug: "coll1", page_version: 1, doc_index: 1, doc_title: "一", grant_id: null, reviewer_name: "Lance", decision: "approved", comment: null, created_at: 1_700_000_100 },
    { id: "r2", seq: 2, slug: "coll1", page_version: 1, doc_index: 2, doc_title: "二", grant_id: null, reviewer_name: "Maya", decision: "changes_requested", comment: "改第二段", created_at: 1_700_000_200 },
  ];
  const indexJson = {
    title: "审稿合集",
    docs: [
      { name: "1.md", title: "一", ext: "md" },
      { name: "2.md", title: "二", ext: "md" },
    ],
  };

  it("渲染审批徽标、摘要、Reviews 按钮与开关按钮（含 XSS 转义）", async () => {
    const env = fakeEnv(pages, reviews, indexJson);
    const res = await serveConsole(
      new URL("https://hspace.zhanjian.space/console"),
      await signedInRequest(),
      env,
      { waitUntil: () => {} } as never,
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    // 审批页：有 Reviews 按钮、开关按钮、列表行摘要（1/2 通过 + 1 需修改）
    expect(html).toContain('data-act="reviews"');
    expect(html).toContain('data-act="approval">Approval: on');
    expect(html).toContain('class="apmeta"><span class="st changes_requested"></span>1/2 approved · 1 changes requested');
    // 普通页：Approval: off
    expect(html).toContain('data-act="approval">Approval: off');
    // 审核面板 JS 与复制按钮逻辑已注入
    expect(html).toContain("function loadReviews");
    expect(html).toContain("Copy changes (Markdown)");
    // 内联脚本语法必须合法（new Function 只编译、不执行）
    const script = html.slice(html.indexOf("<script>") + "<script>".length, html.lastIndexOf("</script>"));
    expect(script.length).toBeGreaterThan(100);
    expect(() => new Function(script)).not.toThrow();
    // 用户输入的文件名被转义，不产生可执行脚本
    expect(html).not.toContain("审稿合集<script>alert(1)</script>");
    expect(html).toContain("审稿合集&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
