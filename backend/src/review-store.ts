// 审批数据的读写辅助（Worker 与 console 共用；纯查询，聚合规则见 reviews.ts）。
import type { Env } from "./index";
import {
  aggregateVersion,
  type DocInfo,
  type OverallStatus,
  type ReviewDocSummary,
  type ReviewRow,
  type ReviewVersionSummary,
} from "./reviews";

export interface PageRef {
  slug: string;
  object_key: string;
  filename: string | null;
  version: number;
}

/** API 输出用的 camelCase 表态记录 */
export interface ReviewEntry {
  id: string;
  pageVersion: number;
  docIndex: number;
  docTitle: string | null;
  grantId: string | null;
  reviewerName: string;
  decision: "approved" | "changes_requested";
  comment: string | null;
  createdAt: number;
}

export interface ReviewDocSummaryApi {
  index: number;
  title: string;
  status: ReviewDocSummary["status"];
  reviews: ReviewEntry[];
}

export interface ReviewVersionSummaryApi {
  version: number;
  overallStatus: OverallStatus;
  counts: ReviewVersionSummary["counts"];
  docs: ReviewDocSummaryApi[];
}

export interface CompactReviewSummary {
  overallStatus: OverallStatus;
  approved: number;
  changesRequested: number;
  pending: number;
  total: number;
}

/** 按字符（码点）截断，避免拆开 emoji / 代理对 */
export function truncChars(s: string, max: number): string {
  const chars = [...s];
  return chars.length > max ? chars.slice(0, max).join("") : s;
}

export function toReviewEntry(r: ReviewRow): ReviewEntry {
  return {
    id: r.id,
    pageVersion: r.page_version,
    docIndex: r.doc_index,
    docTitle: r.doc_title,
    grantId: r.grant_id,
    reviewerName: r.reviewer_name,
    decision: r.decision,
    comment: r.comment,
    createdAt: r.created_at,
  };
}

export function toVersionSummary(s: ReviewVersionSummary): ReviewVersionSummaryApi {
  return {
    version: s.version,
    overallStatus: s.overallStatus,
    counts: s.counts,
    docs: s.docs.map((d) => ({
      index: d.index,
      title: d.title,
      status: d.status,
      reviews: d.reviews.map(toReviewEntry),
    })),
  };
}

export function compactSummary(s: ReviewVersionSummary): CompactReviewSummary {
  return {
    overallStatus: s.overallStatus,
    approved: s.counts.approved,
    changesRequested: s.counts.changesRequested,
    pending: s.counts.pending + s.counts.updatedPending,
    total: s.counts.total,
  };
}

export async function loadReviewRows(env: Env, slug: string): Promise<ReviewRow[]> {
  const { results } = await env.DB.prepare(
    "SELECT rowid AS seq, * FROM reviews WHERE slug = ? ORDER BY created_at ASC, seq ASC"
  )
    .bind(slug)
    .all<ReviewRow>();
  return results ?? [];
}

export async function loadVersionRows(
  env: Env,
  slug: string,
): Promise<{ version: number; object_key: string }[]> {
  const { results } = await env.DB.prepare(
    "SELECT version, object_key FROM versions WHERE slug = ? ORDER BY version DESC"
  )
    .bind(slug)
    .all<{ version: number; object_key: string }>();
  return results ?? [];
}

function titleFromMd(text: string, fallback: string): string {
  const m = text.match(/^#\s+(.+)$/m);
  if (m) return m[1].replace(/[*_`~\[\]]/g, "").trim().slice(0, 120);
  return fallback.replace(/\.(md|markdown)$/i, "");
}

function titleFromHtml(text: string, fallback: string): string {
  const m = text.match(/<title>([^<]*)<\/title>/i);
  if (m && m[1].trim()) return m[1].trim().slice(0, 120);
  return fallback.replace(/\.(html?|md|markdown)$/i, "");
}

/** 从对象 key 反推该版本的篇目清单（合集读 index.json；单篇读标题） */
export async function loadDocsForObjectKey(
  env: Env,
  page: PageRef,
  objectKey: string,
): Promise<DocInfo[]> {
  if (objectKey.endsWith("/index.json")) {
    const obj = await env.BUCKET.get(objectKey);
    if (!obj) return [];
    try {
      const index = JSON.parse(await obj.text()) as { docs?: { title?: string }[] };
      return (index.docs ?? []).map((d, i) => ({
        index: i + 1,
        title: (d.title || `第 ${i + 1} 篇`).slice(0, 200),
      }));
    } catch {
      return [];
    }
  }
  const fallback = page.filename || page.slug;
  if (objectKey.endsWith(".md")) {
    const obj = await env.BUCKET.get(objectKey);
    const text = obj ? await obj.text() : "";
    return [{ index: 0, title: titleFromMd(text, fallback) }];
  }
  if (objectKey.endsWith(".html")) {
    const obj = await env.BUCKET.get(objectKey);
    const text = obj ? await obj.text() : "";
    return [{ index: 0, title: titleFromHtml(text, fallback) }];
  }
  return [{ index: 0, title: fallback }];
}

export function loadCurrentDocs(env: Env, page: PageRef): Promise<DocInfo[]> {
  return loadDocsForObjectKey(env, page, page.object_key);
}

export async function currentReviewSummary(
  env: Env,
  page: PageRef,
): Promise<{ docs: DocInfo[]; rows: ReviewRow[]; summary: ReviewVersionSummary }> {
  const docs = await loadCurrentDocs(env, page);
  const rows = await loadReviewRows(env, page.slug);
  return { docs, rows, summary: aggregateVersion(page.version, docs, rows) };
}
