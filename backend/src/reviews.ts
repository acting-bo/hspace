// 审批表态聚合（纯函数，便于单测）—— 规则见 docs/approval-mvp-prd.md §4.2。

export type Decision = "approved" | "changes_requested";
export type DocStatus = "pending" | "approved" | "changes_requested" | "updated_pending";
export type OverallStatus = "pending" | "approved" | "changes_requested" | "in_review" | "updated_pending";

export interface ReviewRow {
  id: string;
  slug: string;
  page_version: number;
  doc_index: number;
  doc_title: string | null;
  grant_id: string | null;
  reviewer_name: string;
  decision: Decision;
  comment: string | null;
  created_at: number;
  /** SQLite rowid：同一秒内多次表态（如改判）按写入顺序定先后 */
  seq?: number;
}

export interface DocInfo {
  index: number; // 0=单篇；1..N=合集篇目
  title: string;
}

export interface ReviewDocSummary {
  index: number;
  title: string;
  status: DocStatus;
  reviews: ReviewRow[];
}

export interface ReviewCounts {
  total: number;
  approved: number;
  changesRequested: number;
  pending: number;
  updatedPending: number;
}

export interface ReviewVersionSummary {
  version: number;
  overallStatus: OverallStatus;
  counts: ReviewCounts;
  docs: ReviewDocSummary[];
}

/** 同一审稿人的去重键：每人一链按 grant_id，公共链按称呼（小写 trim） */
export function reviewerKey(r: Pick<ReviewRow, "grant_id" | "reviewer_name">): string {
  return r.grant_id ? `g:${r.grant_id}` : `n:${r.reviewer_name.trim().toLowerCase()}`;
}

/** 每位审稿人的最新一条表态（按时间升序取最后一条） */
export function latestPerReviewer(rows: ReviewRow[]): ReviewRow[] {
  const sorted = [...rows].sort(compareReviewOrder);
  const map = new Map<string, ReviewRow>();
  for (const r of sorted) map.set(reviewerKey(r), r);
  return [...map.values()].sort(compareReviewOrder);
}

/** 表态先后：优先 created_at，同秒按 rowid（append-only 保序） */
export function compareReviewOrder(a: ReviewRow, b: ReviewRow): number {
  return (
    a.created_at - b.created_at ||
    (a.seq ?? 0) - (b.seq ?? 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/**
 * 聚合某一版本的审批状态。
 * @param rows 该 slug 的所有审批记录（含历史版本）
 * @param docs 该版本的篇目清单（单篇为 [{index:0,title}]）
 */
export function aggregateVersion(
  version: number,
  docs: DocInfo[],
  rows: ReviewRow[],
): ReviewVersionSummary {
  const versionRows = rows.filter((r) => r.page_version === version);
  const hasHistory = version > 1 && rows.some((r) => r.page_version < version);

  const docSummaries: ReviewDocSummary[] = docs.map((doc) => {
    const docRows = versionRows
      .filter((r) => r.doc_index === doc.index)
      .sort(compareReviewOrder);
    const latest = latestPerReviewer(docRows);
    let status: DocStatus;
    if (latest.length === 0) {
      status = hasHistory ? "updated_pending" : "pending";
    } else if (latest.some((r) => r.decision === "changes_requested")) {
      status = "changes_requested";
    } else {
      status = "approved";
    }
    return { index: doc.index, title: doc.title, status, reviews: latest };
  });

  const counts: ReviewCounts = {
    total: docs.length,
    approved: docSummaries.filter((d) => d.status === "approved").length,
    changesRequested: docSummaries.filter((d) => d.status === "changes_requested").length,
    pending: docSummaries.filter((d) => d.status === "pending").length,
    updatedPending: docSummaries.filter((d) => d.status === "updated_pending").length,
  };

  let overallStatus: OverallStatus;
  if (counts.changesRequested > 0) overallStatus = "changes_requested";
  else if (counts.approved > 0 && counts.approved === docs.length) overallStatus = "approved";
  else if (counts.approved > 0) overallStatus = "in_review";
  else if (hasHistory) overallStatus = "updated_pending";
  else overallStatus = "pending";

  return { version, overallStatus, counts, docs: docSummaries };
}

export const REVIEW_STATUS_LABELS: Record<string, string> = {
  pending: "待审",
  approved: "已通过",
  changes_requested: "需修改",
  updated_pending: "已更新待复审",
  in_review: "审批中",
};

export function reviewStatusLabel(s: string): string {
  return REVIEW_STATUS_LABELS[s] ?? s;
}
