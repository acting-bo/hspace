import { describe, expect, it } from "vitest";
import {
  aggregateVersion,
  latestPerReviewer,
  reviewerKey,
  reviewStatusLabel,
  type DocInfo,
  type ReviewRow,
} from "../src/reviews";
import { compactSummary, toReviewEntry, toVersionSummary, truncChars } from "../src/review-store";

const docs3: DocInfo[] = [
  { index: 1, title: "第一篇" },
  { index: 2, title: "第二篇" },
  { index: 3, title: "第三篇" },
];

let seq = 0;
function row(p: Partial<ReviewRow> & { decision: ReviewRow["decision"] }): ReviewRow {
  seq += 1;
  return {
    id: `r${String(seq).padStart(3, "0")}`,
    slug: "abc1234",
    page_version: 1,
    doc_index: 1,
    doc_title: "第一篇",
    grant_id: null,
    reviewer_name: "张三",
    comment: null,
    created_at: 1_000 + seq,
    ...p,
  };
}

describe("审稿人去重", () => {
  it("每人一链按 grant_id、公共链按小写去空格称呼", () => {
    expect(reviewerKey({ grant_id: "g1", reviewer_name: "甲" })).toBe("g:g1");
    expect(reviewerKey({ grant_id: null, reviewer_name: "  Lance " })).toBe("n:lance");
  });

  it("同一审稿人取最新一条，不同审稿人各自保留最新", () => {
    const rows = [
      row({ id: "a", reviewer_name: "Lance", decision: "changes_requested", created_at: 10 }),
      row({ id: "b", reviewer_name: "lance ", decision: "approved", created_at: 20 }),
      row({ id: "c", reviewer_name: "Maya", decision: "changes_requested", created_at: 15 }),
    ];
    const latest = latestPerReviewer(rows);
    expect(latest.map((r) => r.id).sort()).toEqual(["b", "c"]);
    expect(latest.find((r) => r.id === "b")?.decision).toBe("approved");
  });

  it("同一 grant 跨称呼仍按 grant 去重", () => {
    const rows = [
      row({ id: "a", grant_id: "g1", reviewer_name: "旧名字", decision: "changes_requested", created_at: 10 }),
      row({ id: "b", grant_id: "g1", reviewer_name: "新名字", decision: "approved", created_at: 20 }),
    ];
    expect(latestPerReviewer(rows).map((r) => r.id)).toEqual(["b"]);
  });

  it("同一秒内多次表态（改判）按 rowid 定先后，不靠随机 id", () => {
    const rows = [
      row({ id: "zzz", reviewer_name: "A", decision: "approved", created_at: 100, seq: 2 }),
      row({ id: "aaa", reviewer_name: "A", decision: "changes_requested", created_at: 100, seq: 1 }),
    ];
    const latest = latestPerReviewer(rows);
    expect(latest).toHaveLength(1);
    expect(latest[0].decision).toBe("approved");
  });
});

describe("单篇聚合", () => {
  const single: DocInfo[] = [{ index: 0, title: "单篇" }];

  it("无表态 → pending；有历史版本且当前版无表态 → updated_pending", () => {
    expect(aggregateVersion(1, single, []).overallStatus).toBe("pending");
    const v1 = row({ page_version: 1, doc_index: 0, decision: "changes_requested" });
    const v2 = aggregateVersion(2, single, [v1]);
    expect(v2.overallStatus).toBe("updated_pending");
    expect(v2.docs[0].status).toBe("updated_pending");
    expect(v2.counts.updatedPending).toBe(1);
  });

  it("approve 后为 approved；改判按最新一条", () => {
    const rows = [
      row({ page_version: 1, doc_index: 0, reviewer_name: "A", decision: "changes_requested", created_at: 10 }),
      row({ page_version: 1, doc_index: 0, reviewer_name: "A", decision: "approved", created_at: 20 }),
    ];
    const s = aggregateVersion(1, single, rows);
    expect(s.docs[0].status).toBe("approved");
    expect(s.overallStatus).toBe("approved");
    // 聚合只保留每人最新一条；历史明细仍在原表
    expect(s.docs[0].reviews).toHaveLength(1);
    expect(s.docs[0].reviews[0].decision).toBe("approved");
  });

  it("木桶原则：一人通过、一人打回 → changes_requested", () => {
    const rows = [
      row({ page_version: 1, doc_index: 0, reviewer_name: "A", decision: "approved", created_at: 10 }),
      row({ page_version: 1, doc_index: 0, reviewer_name: "B", decision: "changes_requested", created_at: 20 }),
    ];
    const s = aggregateVersion(1, single, rows);
    expect(s.docs[0].status).toBe("changes_requested");
    expect(s.overallStatus).toBe("changes_requested");
  });
});

describe("合集聚合", () => {
  it("1 通过 / 1 需修改 / 1 待审 → 整体需修改，计数准确", () => {
    const rows = [
      row({ doc_index: 1, reviewer_name: "A", decision: "approved" }),
      row({ doc_index: 2, reviewer_name: "A", decision: "changes_requested", comment: "第二段重写" }),
    ];
    const s = aggregateVersion(1, docs3, rows);
    expect(s.docs.map((d) => d.status)).toEqual(["approved", "changes_requested", "pending"]);
    expect(s.counts).toEqual({ total: 3, approved: 1, changesRequested: 1, pending: 1, updatedPending: 0 });
    expect(s.overallStatus).toBe("changes_requested");
  });

  it("部分通过 → in_review；全部通过 → approved", () => {
    const some = aggregateVersion(1, docs3, [row({ doc_index: 1, decision: "approved" })]);
    expect(some.overallStatus).toBe("in_review");

    const all = aggregateVersion(1, docs3, [
      row({ doc_index: 1, decision: "approved" }),
      row({ doc_index: 2, decision: "approved" }),
      row({ doc_index: 3, decision: "approved" }),
    ]);
    expect(all.overallStatus).toBe("approved");
  });

  it("合集升版：旧版记录归档，当前版全部切回 updated_pending", () => {
    const v1Rows = [
      row({ page_version: 1, doc_index: 1, decision: "approved" }),
      row({ page_version: 1, doc_index: 2, decision: "changes_requested" }),
    ];
    const v2 = aggregateVersion(2, docs3, v1Rows);
    expect(v2.docs.map((d) => d.status)).toEqual(["updated_pending", "updated_pending", "updated_pending"]);
    expect(v2.overallStatus).toBe("updated_pending");
    // v1 历史版本自身聚合不变
    const v1 = aggregateVersion(1, docs3, v1Rows);
    expect(v1.docs[0].status).toBe("approved");
    expect(v1.docs[1].status).toBe("changes_requested");
  });

  it("升版后当前版提交一条通过 → 该篇 approved，其余仍 updated_pending，整体 in_review", () => {
    const rows = [
      row({ page_version: 1, doc_index: 1, decision: "changes_requested" }),
      row({ page_version: 2, doc_index: 1, decision: "approved" }),
    ];
    const s = aggregateVersion(2, docs3, rows);
    expect(s.docs.map((d) => d.status)).toEqual(["approved", "updated_pending", "updated_pending"]);
    expect(s.counts.updatedPending).toBe(2);
    expect(s.overallStatus).toBe("in_review");
  });

  it("状态中文标签", () => {
    expect(reviewStatusLabel("pending")).toBe("待审");
    expect(reviewStatusLabel("approved")).toBe("已通过");
    expect(reviewStatusLabel("changes_requested")).toBe("需修改");
    expect(reviewStatusLabel("updated_pending")).toBe("已更新待复审");
    expect(reviewStatusLabel("in_review")).toBe("审批中");
  });
});

describe("API 形态转换", () => {
  it("toReviewEntry / toVersionSummary / compactSummary", () => {
    const r = row({ doc_index: 1, decision: "changes_requested", comment: "改一下" });
    const entry = toReviewEntry(r);
    expect(entry).toMatchObject({
      id: r.id,
      pageVersion: 1,
      docIndex: 1,
      reviewerName: "张三",
      decision: "changes_requested",
      comment: "改一下",
    });
    const s = aggregateVersion(1, docs3, [r]);
    const api = toVersionSummary(s);
    expect(api.docs[0].reviews[0].reviewerName).toBe("张三");
    expect(compactSummary(s)).toEqual({
      overallStatus: "changes_requested",
      approved: 0,
      changesRequested: 1,
      pending: 2,
      total: 3,
    });
  });

  it("truncChars 按码点截断，不拆开 emoji", () => {
    expect(truncChars("ab😀cd", 3)).toBe("ab😀");
    expect(truncChars("short", 50)).toBe("short");
  });
});
