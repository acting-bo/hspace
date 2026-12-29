// 内嵌页面模板：密码页 / Markdown 阅读页 / 合集目录页 / 锁定页 / 404

import type { TocItem } from "./render";
import { reviewStatusLabel } from "./reviews";

// 站点 favicon(32px PNG 内联,所有模板共用)
export const FAVICON_LINK = '<link rel="icon" type="image/png" href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAByklEQVR4AexWvU4CQRCevcJYWKiFBQIac4mNUFCZQOIRa30BY0KIlS+hFL6CFYkk8gRqayCRwooCCpuLUf5ipQ2Vhjt3Vvay7t0eF+MFQm7Dx87Mfjvz5QMuaDDlFQmYTQficd1YT+i1WEK3Y0n93O9r4vACcL36eDpgEajZAAbgsuEMh2AoA8U5PDykXBSPYVC4BGBT+fKvIeIhHSimGFsa/AiHYMslINi1/2NFAiIH5tuB10LuoFPItShsihbm8u/H14HMygJwdAs5QwY/E/f9tcU9xitmjwjADR2YosBXCvN+MbuNCYdSwMnWElxmVh3YwJ6O+IR0IJ7z+GJn2WBci1T5EHG3LO1QzJUCmh+fIi+02FfA7v0bnDbfGah9eRn8TNzLz8MS4xFy7KV6NPq6E+tKAZyETiASlUZdBtZllF+GwHhXD1X6UaDd7XGvNuab149P45xtEwUw1h/fNiqN22SlkaYgFGnM5VahCpCHeeWRgMiB2XNAs6AO8iJQkkuY0weOizvomL7/ovGeCJcDvZ5ZB2EgDlE17XfNPOciT7MhLzYPErsE4CUcOOiaBMGGYFEBzkUeE6/gqcqeAlTkMOrzL2CSa98AAAD//6djUEEAAAAGSURBVAMASMzLQVmiCxsAAAAASUVORK5CYII=">';

// 落地页:各页页脚的品牌署名指向这里(增长闭环,新标签打开)
const LANDING = "https://hspace.zhanjian.space";
// 页脚署名带来源标记,落地页据此显示「你是被分享过来的?」引导并统计飞轮流入
const FOOT_HREF = LANDING + "?ref=shared";
// 统一页脚署名:密码页 / 阅读页 / 目录页 / 合集导航 / 404 一律用英文 slogan(品牌 tagline)
const FOOT_SIG = "HSpace · Ship to one, not to all.";

/**
 * 「保存这份稿」入口:阅读页/目录页页脚渲染,指向 hspace console 的收藏流(带签名 save 令牌)。
 * 读者点击 → 登录(若未登录)→ 收藏进自己账号。token 为空则不渲染(如无法归因的场景)。
 */
function saveLink(token?: string): string {
  if (!token) return "";
  // 令牌含 base64 的 +//=,必须 URL 编码,否则 query 解析把 + 变空格导致验签失败
  return `<a class="save" href="${LANDING}/console?save=${encodeURIComponent(token)}" target="_blank" rel="noopener">＋ 保存这份稿</a><span class="sep">·</span>`;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface NavDoc {
  index: number;
  title: string;
  /** 审批状态（开启审批时由 servePage 填入） */
  status?: string;
}
export interface CollectionNav {
  collectionTitle: string;
  docs: NavDoc[];
  current: number; // 1-based
}

export interface ReviewPageData {
  version: number;
  docIndex: number;
  status: string;
  overallStatus: string;
  approved: number;
  total: number;
  changesRequested: number;
  pending: number;
  reviewer: { mode: "grant"; name: string } | { mode: "input" };
  entries: { name: string; decision: string; comment: string | null; at: number }[];
  reviewed?: string | null;
  isCollection: boolean;
}

export interface HtmlReviewConfig {
  version: number;
  docIndex: number;
  status: string;
  overallStatus: string;
  approved: number;
  total: number;
  changesRequested: number;
  pending: number;
  reviewer: { mode: "grant"; name: string } | { mode: "input" };
  entries: { name: string; decision: string; comment: string | null; at: number }[];
  isCollection: boolean;
}

/** 品牌标记(白 H + 橙,置于墨色圆角砖上) */
const BRAND_MARK = `<svg viewBox="0 0 64 64" width="28" height="28" aria-hidden="true">
  <rect x="9" y="8" width="11" height="48" rx="5.5" fill="#fff"/>
  <rect x="30" y="8" width="11" height="48" rx="5.5" fill="#fff"/>
  <rect x="13" y="29.5" width="35" height="5" rx="2.5" fill="#F0784F"/>
  <circle cx="51" cy="32" r="6" fill="#F0784F"/>
</svg>`;

/**
 * 一键链接:从 URL fragment `#p=…` 预填密码。只预填不提交(见 decisions-log)。
 * 预填后必须摘掉 input 的 autofocus —— 它的候选刷新发生在内联脚本之后的渲染时机,
 * 不摘就可能把焦点从「查看内容」抢回已填满的密码框(iOS 上还会顺带弹出键盘)。
 */
export const PW_AUTOFILL_JS = `(function(){try{
  var h=location.hash;if(!h)return;
  var m=/(?:^|[#&])p=([^&]*)/.exec(h);if(!m||!m[1])return;
  var v=m[1];try{v=decodeURIComponent(v)}catch(e){}
  if(v.length>128)return;
  var i=document.querySelector('input[name=password]');if(!i)return;
  i.value=v;
  i.removeAttribute('autofocus');
  try{history.replaceState(null,'',location.href.split('#')[0])}catch(e){}
  var b=document.querySelector('button[type=submit]');if(b&&b.focus)b.focus({preventScroll:true});
}catch(e){}})();`;

/**
 * 密码门 —— 接收方唯一的品牌触点。私密、可信、亮暗自适应、移动端友好。
 * action="" → 提交到当前 URL；成功后服务端 303 跳回同一路径,深链得以保留。
 */
export function passwordPage(error = false, lang: "en" | "zh" = "en", expiresAt: number | null = null): string {
  const t = lang === "zh"
    ? { title: "输入密码 · HSpace", h1: "有人给你分享了内容", sub: "输入访问密码即可查看",
        ph: "访问密码", aria: "访问密码", btn: "查看内容", err: "密码不正确，请重试", until: "有效期至" }
    : { title: "Enter password · HSpace", h1: "Someone shared this with you", sub: "Enter the password to view it",
        ph: "Password", aria: "Password", btn: "View content", err: "Wrong password — try again", until: "Available until" };
  const expLine = expiresAt
    ? `\n  <div class="exp">${t.until} ${new Date(expiresAt * 1000).toISOString().slice(0, 10)}</div>`
    : "";
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8">${FAVICON_LINK}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${t.title}</title>
<style>
  :root{--bg:#f4f2ef;--fg:#1d1d1f;--muted:#6e6e73;--accent:#E2603C;--card:#fff;
        --field:#f7f6f4;--border:#e3e0db;--ring:rgba(226,96,60,.18);--ink:#1A1D24}
  @media(prefers-color-scheme:dark){:root{--bg:#141519;--fg:#e8e6e3;--muted:#8b8b90;--accent:#F0784F;
        --card:#212329;--field:#191b20;--border:#31343b;--ring:rgba(240,120,79,.22);--ink:#1A1D24}}
  *{box-sizing:border-box}
  html,body{height:100%}
  body{margin:0;background:var(--bg);color:var(--fg);-webkit-font-smoothing:antialiased;
       display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;
       font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
       background-image:radial-gradient(120% 90% at 50% -10%,var(--ring),transparent 60%)}
  .card{background:var(--card);width:100%;max-width:360px;padding:34px 30px 28px;border-radius:20px;
        border:1px solid var(--border);box-shadow:0 12px 40px rgba(0,0,0,.10);
        animation:rise .45s cubic-bezier(.16,1,.3,1) both}
  @keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
  .tile{width:52px;height:52px;border-radius:14px;background:var(--ink);
        display:flex;align-items:center;justify-content:center;margin:0 auto 18px;
        box-shadow:0 6px 18px rgba(26,29,36,.28)}
  h1{font-size:19px;font-weight:680;letter-spacing:-.01em;margin:0 0 6px;text-align:center}
  .sub{font-size:13.5px;color:var(--muted);text-align:center;margin:0 0 22px}
  .field{position:relative;display:flex;align-items:center}
  .field .lk{position:absolute;left:14px;font-size:15px;opacity:.55;pointer-events:none}
  input{width:100%;box-sizing:border-box;padding:13px 14px 13px 40px;border-radius:12px;
        border:1.5px solid var(--border);background:var(--field);color:var(--fg);
        font-size:16px;letter-spacing:.02em;transition:border-color .15s,box-shadow .15s}
  input::placeholder{color:var(--muted);letter-spacing:0}
  input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 4px var(--ring)}
  button{width:100%;margin-top:14px;padding:13px;border:0;border-radius:12px;background:var(--accent);
         color:#fff;font-size:15.5px;font-weight:650;cursor:pointer;transition:filter .15s,transform .05s}
  button:hover{filter:brightness(1.05)}
  button:active{transform:translateY(1px)}
  .err{color:var(--accent);font-size:13px;margin:12px 0 0;text-align:center;font-weight:550}
  .foot{color:var(--muted);font-size:12px;display:flex;align-items:center;gap:6px}
  .foot .dot{width:6px;height:6px;border-radius:50%;background:var(--accent);display:inline-block}
  .foot a{color:var(--muted);text-decoration:none}
  .foot a:hover{color:var(--accent)}
  .exp{color:var(--muted);font-size:11px;opacity:.55;letter-spacing:.02em;margin-top:-8px}
  .shake{animation:shake .4s}
  @keyframes shake{10%,90%{transform:translateX(-1px)}30%,70%{transform:translateX(-4px)}50%{transform:translateX(4px)}}
  @media(prefers-reduced-motion:reduce){.card,.shake{animation:none}}
</style></head>
<body>
  <form class="card${error ? " shake" : ""}" method="POST" action="" autocomplete="off">
    <div class="tile">${BRAND_MARK}</div>
    <h1>${t.h1}</h1>
    <p class="sub">${t.sub}</p>
    <div class="field">
      <span class="lk">🔒</span>
      <input type="password" name="password" placeholder="${t.ph}" autofocus required
             autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
             aria-label="${t.aria}">
    </div>
    <button type="submit">${t.btn}</button>
    ${error ? `<p class="err" role="alert">${t.err}</p>` : ""}
  </form>
  ${error ? "" : `<script>${PW_AUTOFILL_JS}</script>`}
  <div class="foot"><span class="dot"></span><a href="${FOOT_HREF}" target="_blank" rel="noopener">${FOOT_SIG}</a></div>${expLine}
</body></html>`;
}

const BASE_CSS = `
  :root{--bg:#faf9f7;--fg:#1d1d1f;--muted:#6e6e73;--accent:#E2603C;--soft:#f2f0ed;--border:#e5e2dd;--panel:#f4f2ef}
  @media(prefers-color-scheme:dark){:root{--bg:#17181c;--fg:#e8e6e3;--muted:#8b8b90;--accent:#F0784F;--soft:#22242a;--border:#2e3036;--panel:#1c1e23}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--fg);-webkit-font-smoothing:antialiased;
       font:17px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
  a{color:var(--accent);text-decoration:none}
  main{max-width:var(--reading-width,42rem);font-size:var(--reading-size,17px);margin:0 auto;padding:56px 24px 40px}
  html{scroll-behavior:smooth}
  @media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
  h1,h2,h3,h4{line-height:1.35;margin:2em 0 .7em;font-weight:700;letter-spacing:-.01em}
  h1{font-size:1.85em;margin-top:0}
  h2{font-size:1.4em;padding-bottom:.3em;border-bottom:1px solid var(--border)}
  h3{font-size:1.15em}
  p{margin:1em 0}
  main a{border-bottom:1px solid transparent}
  main a:hover{border-bottom-color:var(--accent)}
  strong{font-weight:650}
  code{background:var(--soft);padding:.15em .45em;border-radius:5px;font-size:.88em;
       font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Courier New",monospace}
  pre{background:var(--soft);padding:16px 20px;border-radius:10px;overflow-x:auto;line-height:1.6}
  pre code{background:none;padding:0;font-size:.86em}
  blockquote{margin:1.4em 0;padding:.05em 1.2em;border-left:3px solid var(--accent);color:var(--muted)}
  blockquote p{margin:.6em 0}
  ul,ol{padding-left:1.5em;margin:1em 0}
  li{margin:.35em 0}
  table{border-collapse:collapse;margin:1.4em 0;display:block;overflow-x:auto;max-width:100%}
  th,td{border:1px solid var(--border);padding:8px 14px;text-align:left}
  th{background:var(--soft);font-weight:650}
  img{max-width:100%;border-radius:8px}
  hr{border:0;border-top:1px solid var(--border);margin:2.5em 0}
  footer{max-width:42rem;margin:0 auto;padding:8px 24px 48px;color:var(--muted);font-size:12.5px}
  footer .dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--accent);margin-right:7px;vertical-align:1px}
  footer a{color:var(--muted);border-bottom:none}
  footer a:hover{color:var(--accent)}
  footer .save{color:var(--accent);font-weight:600}
  footer .sep{margin:0 8px;opacity:.45}
  /* 合集侧栏与导航 */
  .side{display:none}
  .crumb{font-size:13.5px;color:var(--muted);margin:-24px 0 32px;padding-bottom:16px;border-bottom:1px solid var(--border)}
  .crumb a{border-bottom:none}
  .crumb .sep{margin:0 8px;opacity:.5}
  .pn{display:flex;gap:12px;margin:40px 0 0;padding-top:24px;border-top:1px solid var(--border)}
  .pn a{flex:1;border:1px solid var(--border);border-radius:10px;padding:12px 16px;display:block;transition:border-color .15s}
  .pn a:hover{border-color:var(--accent)}
  .pn .dir{font-size:12px;color:var(--muted);margin-bottom:3px}
  .pn .t{font-size:14.5px;color:var(--fg);font-weight:600}
  .pn .next{text-align:right}
  @media(min-width:1100px){
    .has-side .side{display:flex;flex-direction:column;position:fixed;top:0;left:0;bottom:0;width:264px;overflow-y:auto;
         border-right:1px solid var(--border);background:var(--panel);padding:32px 16px}
    .has-side .wrap{padding-left:264px}
    .side .ct{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);padding:0 12px;margin-bottom:12px}
    .side ol{list-style:none;padding:0;margin:0}
    .side li{margin:1px 0}
    .side a{display:flex;gap:10px;padding:9px 12px;border-radius:8px;color:var(--fg);font-size:14px;line-height:1.4;border-left:3px solid transparent}
    .side a:hover{background:var(--soft)}
    .side a.on{background:var(--soft);border-left-color:var(--accent);font-weight:600}
    .side .n{color:var(--muted);font-variant-numeric:tabular-nums;font-size:12.5px;padding-top:1px}
    .side a.on .n{color:var(--accent)}
    .side .stoc{margin-top:18px}
    .side .stoc a{display:block;padding:6px 12px;border-radius:8px;color:var(--muted);font-size:13px;line-height:1.4;text-decoration:none;border-left:3px solid transparent}
    .side .stoc a:hover{background:var(--soft);color:var(--fg)}
    .side .stoc a.l3{padding-left:24px}
    .side .stoc a.l4{padding-left:36px;font-size:12.5px}
    .side .prefs{margin-top:auto;padding-top:18px}
    .side .prefs .seg{display:flex;gap:6px;margin:6px 0 0}
    .side .prefs .seg button{flex:1;padding:6px 0;border:1px solid var(--border);background:var(--bg);color:var(--fg);border-radius:8px;cursor:pointer;font:inherit;font-size:13px}
    .side .prefs .seg button:hover{border-color:var(--accent)}
    .side .prefs .seg button.on{background:var(--accent);border-color:var(--accent);color:#fff}
  }
  /* 标题锚点 */
  h2,h3,h4{position:relative}
  .anchor{position:absolute;left:-.9em;opacity:0;text-decoration:none;color:var(--muted);font-weight:400;padding-right:.2em}
  h2:hover .anchor,h3:hover .anchor,h4:hover .anchor{opacity:.5}
  .anchor:hover{opacity:1;color:var(--accent);border-bottom:none}
  @media(max-width:640px){.anchor{display:none}}
  /* 代码块 chrome(由 JS 包裹注入) */
  .cb-wrap{position:relative;margin:1.2em 0}
  .cb-wrap pre{margin:0}
  .cb-bar{position:absolute;top:0;right:0;display:flex;align-items:center;gap:8px;padding:6px 10px;font-size:11.5px;color:var(--muted)}
  .cb-lang{text-transform:uppercase;letter-spacing:.04em}
  .cb-copy{cursor:pointer;background:none;border:0;color:var(--muted);font:inherit;font-size:11.5px;padding:2px 6px;border-radius:5px}
  .cb-copy:hover{color:var(--accent);background:var(--bg)}
  /* 阅读进度条 */
  .progress{position:fixed;top:0;left:0;right:0;height:2px;z-index:60;background:transparent;pointer-events:none}
  .progress>i{display:block;height:100%;width:0;background:var(--accent);transition:width .1s linear}
  @media(prefers-reduced-motion:reduce){.progress>i{transition:none}}
  /* 图片 lightbox */
  main img{cursor:zoom-in}
  .lb{position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.82);display:none;align-items:center;justify-content:center;cursor:zoom-out}
  .lb.open{display:flex}
  .lb img{max-width:92vw;max-height:92vh;border-radius:8px}
  /* highlight.js 双主题(CSS 变量,跟随 prefers-color-scheme) */
  .hljs{color:var(--fg);background:transparent}
  .hljs-comment,.hljs-quote{color:var(--muted);font-style:italic}
  .hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-section,.hljs-link{color:#c0392b}
  .hljs-string,.hljs-attr,.hljs-template-tag,.hljs-addition{color:#2e7d32}
  .hljs-number,.hljs-built_in,.hljs-type,.hljs-meta{color:#8e5cd9}
  .hljs-title,.hljs-name{color:#1565c0}
  .hljs-attribute,.hljs-variable,.hljs-deletion{color:#b9530f}
  @media(prefers-color-scheme:dark){
    .hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-section,.hljs-link{color:#ff6b6b}
    .hljs-string,.hljs-attr,.hljs-template-tag,.hljs-addition{color:#7ec699}
    .hljs-number,.hljs-built_in,.hljs-type,.hljs-meta{color:#c58af9}
    .hljs-title,.hljs-name{color:#6c9eff}
    .hljs-attribute,.hljs-variable,.hljs-deletion{color:#e0955f}
  }
  /* 审批状态与表态区 */
  .st{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none;background:#b9b9c0;vertical-align:middle}
  .st.approved{background:#2e9e5b}
  .st.changes_requested{background:#d9534f}
  .st.updated_pending{background:#3b82f6}
  .st.in_review{background:#d99b00}
  .review{margin:44px 0 0;padding:20px 22px;border:1px solid var(--border);border-radius:14px;background:var(--soft)}
  .rv-hd{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline;justify-content:space-between}
  .rv-t{font-weight:700;font-size:15px}
  .rv-meta{color:var(--muted);font-size:13px}
  .rv-ok{margin:12px 0 0;padding:9px 12px;border-radius:9px;background:rgba(46,158,91,.14);color:#217a45;font-size:14px}
  @media(prefers-color-scheme:dark){.rv-ok{color:#7ec699}}
  .rv-list{list-style:none;padding:0;margin:14px 0 0;display:flex;flex-direction:column;gap:8px}
  .rv-list li{font-size:13.5px;line-height:1.55;margin:0;padding:8px 12px;background:var(--bg);border:1px solid var(--border);border-radius:9px}
  .rv-cmt{margin-top:3px;color:var(--muted);white-space:pre-wrap;word-break:break-word}
  .rv-form{margin-top:16px;display:flex;flex-direction:column;gap:9px}
  .rv-lb{font-size:13px;font-weight:600;color:var(--muted);display:flex;flex-direction:column;gap:5px}
  .rv-in,.rv-form textarea{width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid var(--border);border-radius:10px;background:var(--bg);color:var(--fg);font:inherit;font-size:14.5px}
  .rv-form textarea{min-height:86px;resize:vertical}
  .rv-in:focus,.rv-form textarea:focus{outline:none;border-color:var(--accent)}
  .rv-id{font-size:13.5px;color:var(--fg)}
  .rv-acts{display:flex;gap:10px;margin-top:2px}
  .rv-btn{flex:1;padding:10px 14px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--fg);font:inherit;font-weight:650;font-size:14.5px;cursor:pointer}
  .rv-btn.ok{background:#2e9e5b;border-color:#2e9e5b;color:#fff}
  .rv-btn.no{background:#d9534f;border-color:#d9534f;color:#fff}
  .rv-btn:disabled{opacity:.6;cursor:default}
  .rv-err{color:#d9534f;font-size:13px}
  .side a .st{margin-right:7px}
  .row .st{margin-right:4px}
  /* 打印 */
  @media print{
    .progress,#hspace-nav-host,footer,.crumb,.pn,.side,.review{display:none!important}
    .wrap{padding:0!important}
    main{max-width:none;padding:0}
    pre,code{white-space:pre-wrap;word-break:break-word}
    a{color:inherit}
  }
`;

function sidebar(o: { nav?: CollectionNav; toc: TocItem[]; prefs: boolean }): string {
  const { nav, toc, prefs } = o;
  const docs = nav
    ? `<div class="ct">${esc(nav.collectionTitle)}</div><ol>` +
      nav.docs
        .map(
          (d) =>
            `<li><a class="${d.index === nav.current ? "on" : ""}" href="/${d.index}"><span class="n">${d.index}</span>` +
            (d.status ? `<span class="st ${d.status}" title="${esc(reviewStatusLabel(d.status))}" aria-label="${esc(reviewStatusLabel(d.status))}"></span>` : "") +
            `<span>${esc(d.title)}</span></a></li>`,
        )
        .join("") +
      `</ol>`
    : "";
  const tocBlock =
    toc.length >= 3
      ? `<div class="stoc"><div class="ct">本篇目录</div>` +
        toc.map((t) => `<a class="l${t.level}" href="#${t.slug}">${esc(t.text)}</a>`).join("") +
        `</div>`
      : "";
  const prefsBlock = prefs
    ? `<div class="prefs"><div class="ct">显示</div>` +
      `<div class="seg" data-k="size"><button data-size="s">小</button><button data-size="m">中</button><button data-size="l">大</button></div>` +
      `<div class="seg" data-k="width"><button data-width="n">窄</button><button data-width="m">中</button><button data-width="w">宽</button></div></div>`
    : "";
  return `<nav class="side">${docs}${tocBlock}${prefsBlock}</nav>`;
}

function prevNext(nav: CollectionNav): string {
  const prev = nav.docs.find(d => d.index === nav.current - 1);
  const next = nav.docs.find(d => d.index === nav.current + 1);
  if (!prev && !next) return "";
  const left = prev
    ? `<a href="/${prev.index}"><div class="dir">← 上一篇</div><div class="t">${prev.status ? `<span class="st ${prev.status}"></span>` : ""}${esc(prev.title)}</div></a>`
    : `<span style="flex:1"></span>`;
  const right = next
    ? `<a class="next" href="/${next.index}"><div class="dir">下一篇 →</div><div class="t">${next.status ? `<span class="st ${next.status}"></span>` : ""}${esc(next.title)}</div></a>`
    : `<span style="flex:1"></span>`;
  return `<nav class="pn">${left}${right}</nav>`;
}

function fmtReviewTime(epoch: number): string {
  return new Date(epoch * 1000).toISOString().slice(0, 16).replace("T", " ");
}

/** Markdown 阅读页底部的审批表态区（自包含内联样式；提交走同源原生表单 POST /__review） */
function reviewBlock(rv: ReviewPageData): string {
  const summary = rv.isCollection
    ? `已通过 ${rv.approved}/${rv.total} · 需修改 ${rv.changesRequested} · 待审 ${rv.pending}`
    : `当前版本 v${rv.version}`;
  const reviewed = rv.reviewed === "approved" || rv.reviewed === "changes_requested"
    ? `<div class="rv-ok" role="status">已提交：${reviewStatusLabel(rv.reviewed)}。${rv.isCollection ? "可以继续翻到下一篇审阅。" : ""}</div>`
    : "";
  const entries = rv.entries.length > 0
    ? `<ul class="rv-list">` + rv.entries.map((e) => (
        `<li><span class="st ${e.decision}" aria-hidden="true"></span><b>${esc(e.name)}</b> · ${esc(reviewStatusLabel(e.decision))} · ${fmtReviewTime(e.at)}` +
        (e.comment ? `<div class="rv-cmt">${esc(e.comment)}</div>` : "") +
        `</li>`
      )).join("") + `</ul>`
    : "";
  const identity = rv.reviewer.mode === "grant"
    ? `<div class="rv-id">以「${esc(rv.reviewer.name)}」身份表态</div>`
    : `<label class="rv-lb" for="rv-name">你的称呼（必填）<input class="rv-in" id="rv-name" name="reviewer" maxlength="50" required placeholder="例如：张三 / 设计评审" autocomplete="off"></label>`;
  return `<section class="review" id="review" aria-label="审批表态">
  <div class="rv-hd">
    <div class="rv-t">审批 · v${rv.version} · <span class="rv-st"><span class="st ${rv.status}"></span> ${esc(reviewStatusLabel(rv.status))}</span></div>
    <div class="rv-meta">${esc(summary)}</div>
  </div>
  ${reviewed}
  ${entries}
  <form class="rv-form" id="review-form" method="POST" action="/__review">
    <input type="hidden" name="doc" value="${rv.docIndex}">
    ${identity}
    <label class="rv-lb" for="rv-comment">意见 / 修改建议</label>
    <textarea id="rv-comment" name="comment" maxlength="2000" rows="3" placeholder="「需修改」时请写清楚哪里要改（必填）；「通过」可留空"></textarea>
    <div class="rv-err" id="rv-err" role="alert" hidden></div>
    <div class="rv-acts">
      <button type="submit" name="decision" value="approved" class="rv-btn ok">通过</button>
      <button type="submit" name="decision" value="changes_requested" class="rv-btn no">需修改</button>
    </div>
  </form>
</section>`;
}

const REVIEW_FORM_JS =
  `(function(){try{var f=document.getElementById('review-form');if(!f)return;` +
  `var ni=f.querySelector('input[name=reviewer]'),ta=f.querySelector('textarea[name=comment]'),err=document.getElementById('rv-err');` +
  `if(ni&&ni.type!=='hidden'){try{var sv=localStorage.getItem('hs-reviewer-name');if(sv&&!ni.value)ni.value=sv;}catch(e){}}` +
  `function show(m){if(err){err.textContent=m;err.hidden=false;}}` +
  `f.addEventListener('submit',function(e){var d=e.submitter?e.submitter.value:'';` +
  `if(ni&&ni.type!=='hidden'){var nm=ni.value.trim();if(!nm){e.preventDefault();show('请填写你的称呼');ni.focus();return;}try{localStorage.setItem('hs-reviewer-name',nm);}catch(_){}}` +
  `if(d==='changes_requested'&&(!ta||!ta.value.trim())){e.preventDefault();show('请填写修改意见');if(ta)ta.focus();return;}` +
  `f.querySelectorAll('button').forEach(function(b){b.disabled=true;});});` +
  `}catch(e){}})();`;

/** Markdown 阅读页;nav 时渲染合集导航;updatedAt 非空显示"更新于";saveToken 非空出「保存这份稿」 */
export function readingPage(o: {
  title: string;
  articleHtml: string;
  toc: TocItem[];
  nav?: CollectionNav;
  updatedAt?: number | null;
  saveToken?: string;
  review?: ReviewPageData;
}): string {
  const { title, articleHtml, toc, nav, updatedAt, saveToken, review } = o;
  const pageTitle = nav ? `${title} · ${nav.collectionTitle}` : title;
  const crumb = nav
    ? `<div class="crumb"><a href="/">← 目录</a><span class="sep">·</span>${esc(nav.collectionTitle)}</div>`
    : "";
  const upd = updatedAt ? ` · 更新于 ${new Date(updatedAt * 1000).toISOString().slice(0, 10)}` : "";
  // 偏好早应用(防止字号/宽度切换时的闪烁):在 body 渲染前读 localStorage 设 :root 变量
  const earlyPrefs =
    `<script>(function(){try{var SZ={s:'16px',m:'17px',l:'19px'},WD={n:'34rem',m:'42rem',w:'52rem'};` +
    `window.__hsSZ=SZ;window.__hsWD=WD;` +
    `var s=localStorage.getItem('hs-size'),w=localStorage.getItem('hs-width');var r=document.documentElement;` +
    `if(SZ[s])r.style.setProperty('--reading-size',SZ[s]);if(WD[w])r.style.setProperty('--reading-width',WD[w]);}catch(e){}})();</script>`;
  // 页面级交互:进度条 / 代码块 chrome+复制 / 锚点复制 / 图片 lightbox
  const pageJs =
    `<script>(function(){try{` +
    `var pi=document.querySelector('.progress>i');` +
    `if(pi)addEventListener('scroll',function(){var d=document.documentElement;var m=d.scrollHeight-d.clientHeight;pi.style.width=(m>0?(d.scrollTop/m*100):0)+'%';},{passive:true});` +
    `document.querySelectorAll('main pre').forEach(function(pre){var code=pre.querySelector('code');if(!code)return;` +
    `var mm=(code.className||'').match(/language-([\\w-]+)/);` +
    `var w=document.createElement('div');w.className='cb-wrap';pre.parentNode.insertBefore(w,pre);w.appendChild(pre);` +
    `var bar=document.createElement('div');bar.className='cb-bar';if(mm)bar.innerHTML='\\u003cspan class="cb-lang"\\u003e'+mm[1]+'\\u003c/span\\u003e';` +
    `if(navigator.clipboard){var b=document.createElement('button');b.type='button';b.className='cb-copy';b.textContent='复制';` +
    `b.addEventListener('click',function(){navigator.clipboard.writeText(code.textContent).then(function(){b.textContent='已复制';setTimeout(function(){b.textContent='复制'},1200)})});bar.appendChild(b);}` +
    `w.appendChild(bar);});` +
    `document.querySelectorAll('.anchor').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var u=location.href.split('#')[0]+a.getAttribute('href');history.replaceState(null,'',u);navigator.clipboard&&navigator.clipboard.writeText(u);})});` +
    `var lb=document.createElement('div');lb.className='lb';var li=document.createElement('img');lb.appendChild(li);document.body.appendChild(lb);` +
    `document.querySelectorAll('main img').forEach(function(img){img.addEventListener('click',function(){li.src=img.src;lb.classList.add('open')})});` +
    `lb.addEventListener('click',function(){lb.classList.remove('open')});` +
    `addEventListener('keydown',function(e){if(e.key==='Escape')lb.classList.remove('open')});` +
    `var SZ=window.__hsSZ||{s:'16px',m:'17px',l:'19px'},WD=window.__hsWD||{n:'34rem',m:'42rem',w:'52rem'};` +
    `function smark(k,v){document.querySelectorAll('.side .seg[data-k="'+k+'"] button').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-'+k)===v)})}` +
    `var cs=localStorage.getItem('hs-size')||'m',cw=localStorage.getItem('hs-width')||'m';smark('size',cs);smark('width',cw);` +
    `document.querySelectorAll('.side .seg[data-k="size"] button').forEach(function(b){b.addEventListener('click',function(){var v=b.getAttribute('data-size');localStorage.setItem('hs-size',v);document.documentElement.style.setProperty('--reading-size',SZ[v]);smark('size',v)})});` +
    `document.querySelectorAll('.side .seg[data-k="width"] button').forEach(function(b){b.addEventListener('click',function(){var v=b.getAttribute('data-width');localStorage.setItem('hs-width',v);document.documentElement.style.setProperty('--reading-width',WD[v]);smark('width',v)})});` +
    `}catch(e){}})();</script>`;
  const showSide = !!nav || toc.length >= 3;
  const widget = readerWidget({ nav, toc, prefs: true, deskHidden: true });
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">${FAVICON_LINK}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title>
<style>${BASE_CSS}</style>${earlyPrefs}</head>
<body class="${showSide ? "has-side" : ""}">
  ${showSide ? sidebar({ nav, toc, prefs: true }) : ""}
  <div class="progress"><i></i></div>
  <div class="wrap">
    <main>${crumb}${articleHtml}${review ? reviewBlock(review) : ""}${nav ? prevNext(nav) : ""}</main>
    <footer>${saveLink(saveToken)}<span class="dot"></span><a href="${FOOT_HREF}" target="_blank" rel="noopener">${FOOT_SIG}</a>${upd}</footer>
  </div>
  ${widget}${pageJs}${review ? `<script>${REVIEW_FORM_JS}</script>` : ""}
</body></html>`;
}

/** 合集目录页;saveToken 非空时页脚出「保存这份稿」;review 时展示审批进度与逐篇状态 */
export function tocPage(
  collectionTitle: string,
  docs: NavDoc[],
  meta: string,
  saveToken?: string,
  review?: { overallStatus: string; approved: number; total: number; changesRequested: number; pending: number },
): string {
  const rows = docs.map(d =>
    `<a class="row" href="/${d.index}"><span class="n">${d.index}</span><span class="t">${esc(d.title)}</span>` +
    (d.status ? `<span class="rowst"><span class="st ${d.status}"></span>${esc(reviewStatusLabel(d.status))}</span>` : "") +
    `<span class="arw">→</span></a>`
  ).join("");
  const reviewLine = review
    ? `<div class="meta rvmeta">审批进度：${esc(reviewStatusLabel(review.overallStatus))} · 已通过 ${review.approved}/${review.total} · 需修改 ${review.changesRequested} · 待审 ${review.pending}</div>`
    : "";
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">${FAVICON_LINK}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(collectionTitle)}</title>
<style>${BASE_CSS}
  .meta{color:var(--muted);font-size:13.5px;margin:-16px 0 28px}
  .rvmeta{margin-top:-20px}
  .rowst{font-size:12.5px;color:var(--muted);display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
  .list{margin:0;border-top:1px solid var(--border)}
  .row{display:flex;align-items:center;gap:16px;padding:16px 6px;border-bottom:1px solid var(--border);color:var(--fg);min-height:48px}
  .row:hover{color:var(--accent)}
  .row .n{color:var(--muted);font-variant-numeric:tabular-nums;font-size:14px;min-width:1.4em}
  .row:hover .n{color:var(--accent)}
  .row .t{flex:1;font-size:16.5px;font-weight:500;line-height:1.4}
  .row .arw{opacity:0;color:var(--accent);transition:opacity .15s}
  .row:hover .arw{opacity:1}
</style></head>
<body>
  <main>
    <h1>${esc(collectionTitle)}</h1>
    <div class="meta">${esc(meta)}</div>
    ${reviewLine}
    <div class="list">${rows}</div>
  </main>
  <footer>${saveLink(saveToken)}<span class="dot"></span><a href="${FOOT_HREF}" target="_blank" rel="noopener">${FOOT_SIG}</a></footer>
</body></html>`;
}

/**
 * 统一悬浮控制器(左下角胶囊 + Shadow DOM 面板):合集篇目 + 当前篇 TOC + 阅读偏好。
 * 用 Shadow DOM 与页面彻底样式隔离;只往 body 追加一个宿主 + 一段 IIFE。
 * prefs 段的按钮通过设置 :root 的 --reading-size/--reading-width 变量并写 localStorage 生效
 * (仅对我们的阅读模板有效,裸 html 篇目传 prefs:false)。
 * 合集(篇数 ≥ 2)时胶囊为三段式 `‹ | ● 目录 · n/N | ›`:左右箭头是原生超链接直跳相邻篇,
 * 首尾篇用置灰占位(同等宽度,不隐藏)防止连续翻页时胶囊宽度跳动;单篇仍为单按钮胶囊。
 */
export function readerWidget(opts: {
  nav?: CollectionNav;
  toc: TocItem[];
  prefs: boolean;
  deskHidden?: boolean;
  review?: HtmlReviewConfig;
}): string {
  const { nav, toc, prefs, deskHidden, review } = opts;
  const isCollection = !!nav && nav.docs.length >= 2;
  const pos = nav ? ` · ${nav.current}/${nav.docs.length}` : "";
  const title = nav ? esc(nav.collectionTitle) : (review ? "审阅表态" : "阅读工具");
  // 胶囊标签:合集显示「目录 · n/N」,独立单篇(仅偏好/无篇目)显示「阅读工具」;纯审批页显示「审阅表态」
  const pillLabel = nav ? `目录${pos}` : (review ? "审阅表态" : "阅读工具");
  const curDocStatus = nav ? nav.docs.find((d) => d.index === nav.current)?.status : review?.status;

  // 相邻篇(仅在合集且篇数 ≥ 2 时启用;首尾篇分别缺省为置灰占位)
  const prevDoc = isCollection ? nav!.docs.find((d) => d.index === nav!.current - 1) : undefined;
  const nextDoc = isCollection ? nav!.docs.find((d) => d.index === nav!.current + 1) : undefined;
  const prevLabel = prevDoc ? `上一篇：${esc(prevDoc.title)}` : "已是第一篇";
  const nextLabel = nextDoc ? `下一篇：${esc(nextDoc.title)}` : "已是最后一篇";
  const prevNav = prevDoc
    ? `<a class="navbtn prev" href="/${prevDoc.index}" title="${prevLabel}" aria-label="${prevLabel}">‹</a>`
    : `<span class="navbtn prev off" aria-disabled="true" title="${prevLabel}" aria-label="${prevLabel}">‹</span>`;
  const nextNav = nextDoc
    ? `<a class="navbtn next" href="/${nextDoc.index}" title="${nextLabel}" aria-label="${nextLabel}">›</a>`
    : `<span class="navbtn next off" aria-disabled="true" title="${nextLabel}" aria-label="${nextLabel}">›</span>`;

  const docsSection = nav
    ? `<div class="sec"><div class="lb">合集</div>` +
      nav.docs
        .map(
          (d) =>
            `<a class="doc${d.index === nav.current ? " on" : ""}" href="/${d.index}">` +
            (d.status ? `<span class="st ${d.status}" title="${esc(reviewStatusLabel(d.status))}"></span>` : "") +
            `<i>${d.index}</i><span>${esc(d.title)}</span></a>`,
        )
        .join("") +
      `</div>`
    : "";

  const reviewSection = review
    ? `<div class="sec rvsec"><div class="lb">审阅 · v${review.version} · ${esc(reviewStatusLabel(review.status))}</div>` +
      (review.isCollection
        ? `<div class="rvsum">已通过 ${review.approved}/${review.total} · 需修改 ${review.changesRequested} · 待审 ${review.pending}</div>`
        : "") +
      (review.entries.length > 0
        ? `<div class="rvent">` + review.entries.map((e) =>
            `<div class="rvrow"><b>${esc(e.name)}</b> · ${esc(reviewStatusLabel(e.decision))}` +
            (e.comment ? `<div class="rvc">${esc(e.comment)}</div>` : "") +
            `</div>`
          ).join("") + `</div>`
        : "") +
      `<form class="rvform" id="hrf" method="POST" action="/__review">` +
      `<input type="hidden" name="doc" value="${review.docIndex}">` +
      (review.reviewer.mode === "grant"
        ? `<div class="rvid">以「${esc(review.reviewer.name)}」身份表态</div>`
        : `<input class="rvin" id="hrn" name="reviewer" maxlength="50" required placeholder="你的称呼（必填）" autocomplete="off">`) +
      `<textarea class="rvta" id="hrt" name="comment" maxlength="2000" rows="3" placeholder="「需修改」请写清哪里要改（必填）；「通过」可留空"></textarea>` +
      `<div class="rverr" id="hre" role="alert" hidden></div>` +
      `<div class="rvbtns"><button type="submit" name="decision" value="approved" class="rvb ok">通过</button>` +
      `<button type="submit" name="decision" value="changes_requested" class="rvb no">需修改</button></div>` +
      `</form></div>`
    : "";

  const tocSection =
    toc.length >= 3
      ? `<div class="sec"><div class="lb">目录</div>` +
        toc
          .map(
            (t) =>
              `<a class="toc l${t.level}" href="#${t.slug}"><span>${esc(t.text)}</span></a>`,
          )
          .join("") +
        `</div>`
      : "";

  const prefsSection = prefs
    ? `<div class="sec"><div class="lb">字号</div><div class="seg" data-k="size">` +
      `<button data-size="s">小</button><button data-size="m">中</button><button data-size="l">大</button></div>` +
      `<div class="lb">宽度</div><div class="seg" data-k="width">` +
      `<button data-width="n">窄</button><button data-width="m">中</button><button data-width="w">宽</button></div></div>`
    : "";

  const deskHide = deskHidden ? "@media(min-width:1100px){.pill,.panel{display:none!important}}" : "";

  const markup =
    `<style>
      :host{all:initial}
      *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB",sans-serif}
      .pill{position:fixed;left:16px;bottom:16px;bottom:max(16px, env(safe-area-inset-bottom));z-index:2147483647;display:inline-flex;align-items:center;gap:8px;
            padding:9px 14px;background:#1A1D24;color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:999px;
            box-shadow:0 4px 18px rgba(0,0,0,.32);cursor:pointer;font-size:13px;font-weight:600;line-height:1}
      .pill .dot{width:7px;height:7px;border-radius:50%;background:#F0784F}
      .pill .dot.approved{background:#2e9e5b}.pill .dot.changes_requested{background:#d9534f}
      .pill .dot.updated_pending{background:#3b82f6}.pill .dot.in_review{background:#d99b00}
      .pill.nav{gap:0;padding:0;height:38px;align-items:stretch;overflow:hidden;cursor:default}
      .pill.nav .navbtn{display:inline-flex;align-items:center;justify-content:center;min-width:36px;padding:0 6px;
            color:#fff;text-decoration:none;font-size:19px;font-weight:700;line-height:1;cursor:pointer}
      .pill.nav .navbtn:hover{background:rgba(255,255,255,.12)}
      .pill.nav .navbtn.off{opacity:.3;cursor:default}
      .pill.nav .navbtn.off:hover{background:none}
      .pill.nav .sep{width:1px;flex:none;align-self:stretch;background:rgba(255,255,255,.14)}
      .pill.nav .mid{display:inline-flex;align-items:center;gap:8px;height:100%;padding:0 12px;border:0;background:transparent;
            color:inherit;font:inherit;cursor:pointer}
      .pill.nav .mid:hover{background:rgba(255,255,255,.12)}
      .panel{position:fixed;left:16px;bottom:64px;bottom:calc(max(16px, env(safe-area-inset-bottom)) + 48px);z-index:2147483647;width:280px;max-width:calc(100vw - 32px);
             background:#fff;color:#1d1d1f;border:1px solid #e5e2dd;border-radius:14px;overflow:hidden;
             box-shadow:0 16px 44px rgba(0,0,0,.24);display:none;animation:pop .16s ease-out}
      .panel.open{display:block}
      @keyframes pop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
      .hd{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e5e2dd;font-weight:700;font-size:13px}
      .hd .t{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .hd .x{cursor:pointer;color:#6e6e73;font-size:16px;line-height:1}
      .body{max-height:min(60vh,420px);overflow-y:auto;padding:6px}
      .sec{padding:4px 4px 8px}
      .sec+.sec{border-top:1px solid #eee}
      .lb{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#8b8b90;padding:8px 8px 4px}
      .doc,.toc{display:flex;gap:10px;align-items:baseline;padding:8px 10px;border-radius:8px;color:#1d1d1f;
           text-decoration:none;font-size:13.5px;line-height:1.4;border-left:3px solid transparent}
      .doc:hover,.toc:hover{background:#f2f0ed}
      .doc.on{background:#f2f0ed;border-left-color:#E2603C;font-weight:600}
      .doc i{color:#8b8b90;font-style:normal;font-size:12px;font-variant-numeric:tabular-nums}
      .st{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none;background:#b9b9c0}
      .st.approved{background:#2e9e5b}.st.changes_requested{background:#d9534f}
      .st.updated_pending{background:#3b82f6}.st.in_review{background:#d99b00}
      .rvsec .lb{margin-top:6px}
      .rvsum{font-size:12px;color:#8b8b90;padding:0 8px 4px}
      .rvent{margin:4px 8px 8px;display:flex;flex-direction:column;gap:6px}
      .rvrow{font-size:12.5px;line-height:1.45;background:#f2f0ed;border-radius:7px;padding:6px 8px;word-break:break-word}
      .rvc{color:#6e6e73;white-space:pre-wrap;margin-top:2px}
      .rvform{display:flex;flex-direction:column;gap:6px;padding:4px 8px 10px}
      .rvin,.rvta{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid #e5e2dd;border-radius:7px;background:#fff;color:#1d1d1f;font:inherit;font-size:12.5px}
      .rvta{min-height:64px;resize:vertical}
      .rvid{font-size:12.5px;color:#1d1d1f}
      .rvbtns{display:flex;gap:6px}
      .rvb{flex:1;padding:7px 0;border-radius:7px;border:0;font:inherit;font-weight:650;font-size:12.5px;cursor:pointer}
      .rvb.ok{background:#2e9e5b;color:#fff}.rvb.no{background:#d9534f;color:#fff}
      .rvb:disabled{opacity:.6}
      .rverr{color:#d9534f;font-size:12px}
      .toc.l3{padding-left:22px;font-size:13px}.toc.l4{padding-left:34px;font-size:12.5px;color:#6e6e73}
      .seg{display:flex;gap:6px;padding:4px 8px 8px}
      .seg button{flex:1;padding:7px 0;border:1px solid #e5e2dd;background:#fff;border-radius:8px;cursor:pointer;font-size:13px;color:#1d1d1f}
      .seg button:hover{border-color:#E2603C}
      .seg button.on{background:#E2603C;border-color:#E2603C;color:#fff}
      .brand{display:block;text-align:center;padding:8px;font-size:11.5px;color:#8b8b90;text-decoration:none;border-top:1px solid #e5e2dd}
      .brand:hover{color:#E2603C}
      @media(prefers-color-scheme:dark){
        .panel{background:#22242a;color:#e8e6e3;border-color:#2e3036}
        .hd{border-color:#2e3036}.hd .x{color:#8b8b90}.sec+.sec{border-color:#2e3036}.brand{border-color:#2e3036}
        .doc,.toc{color:#e8e6e3}.doc:hover,.toc:hover,.doc.on{background:#2a2d34}
        .rvrow{background:#2a2d34}.rvin,.rvta{background:#2a2d34;border-color:#2e3036;color:#e8e6e3}.rvc{color:#8b8b90}.rvid{color:#e8e6e3}.rvsum{color:#8b8b90}
        .toc.l4{color:#8b8b90}
        .seg button{background:#2a2d34;border-color:#2e3036;color:#e8e6e3}.seg button.on{background:#F0784F;border-color:#F0784F;color:#17181c}
      }
      @media(prefers-reduced-motion:reduce){.panel{animation:none}}
      ${deskHide}
    </style>
    ${
      isCollection
        ? `<div class="pill nav" role="group" aria-label="篇目导航">` +
          `${prevNav}<span class="sep" aria-hidden="true"></span>` +
          `<button class="mid" id="p" type="button" aria-label="打开目录" aria-expanded="false"><span class="dot${curDocStatus ? " " + curDocStatus : ""}"></span>${pillLabel}</button>` +
          `<span class="sep" aria-hidden="true"></span>${nextNav}</div>`
        : `<button class="pill" id="p" type="button" aria-label="打开阅读工具"><span class="dot${curDocStatus ? " " + curDocStatus : ""}"></span>${pillLabel}</button>`
    }
    <div class="panel" id="n" role="dialog" aria-label="阅读工具">
      <div class="hd"><span class="t">${title}</span><span class="x" id="x" aria-label="关闭">×</span></div>
      <div class="body">${docsSection}${reviewSection}${tocSection}${prefsSection}</div>
      <a class="brand" href="${FOOT_HREF}" target="_blank" rel="noopener">${FOOT_SIG}</a>
    </div>`;

  const json = JSON.stringify(markup).replace(/</g, "\\u003c");
  return (
    `<div id="hspace-nav-host"></div><script>(function(){try{` +
    `var h=document.getElementById('hspace-nav-host');var r=h.attachShadow({mode:'open'});r.innerHTML=${json};` +
    `var p=r.getElementById('p'),n=r.getElementById('n'),x=r.getElementById('x');` +
    `p.addEventListener('click',function(){n.classList.toggle('open');if(p.setAttribute)p.setAttribute('aria-expanded',n.classList.contains('open')?'true':'false')});` +
    `x.addEventListener('click',function(){n.classList.remove('open');if(p.setAttribute)p.setAttribute('aria-expanded','false')});` +
    // TOC 点击后收起面板(锚点跳转由 href 原生完成)
    `r.querySelectorAll('.toc').forEach(function(a){a.addEventListener('click',function(){n.classList.remove('open')})});` +
    // 偏好:读 localStorage 高亮当前档;点击写入并设置 :root 变量
    `var SZ={s:'16px',m:'17px',l:'19px'},WD={n:'34rem',m:'42rem',w:'52rem'};` +
    `function mark(k,v){r.querySelectorAll('.seg[data-k=\"'+k+'\"] button').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-'+k)===v)})}` +
    `var cs=localStorage.getItem('hs-size')||'m',cw=localStorage.getItem('hs-width')||'m';mark('size',cs);mark('width',cw);` +
    `r.querySelectorAll('.seg[data-k=\"size\"] button').forEach(function(b){b.addEventListener('click',function(){var v=b.getAttribute('data-size');localStorage.setItem('hs-size',v);document.documentElement.style.setProperty('--reading-size',SZ[v]);mark('size',v)})});` +
    `r.querySelectorAll('.seg[data-k=\"width\"] button').forEach(function(b){b.addEventListener('click',function(){var v=b.getAttribute('data-width');localStorage.setItem('hs-width',v);document.documentElement.style.setProperty('--reading-width',WD[v]);mark('width',v)})});` +
    // 审批表态表单(Shadow DOM 内):称呼本地记忆 + 「需修改」必填校验 + 提交中禁用
    `var rf=r.getElementById('hrf');if(rf){` +
    `var rn=r.getElementById('hrn'),rt=r.getElementById('hrt'),rerr=r.getElementById('hre');` +
    `function rshow(m){if(rerr){rerr.textContent=m;rerr.hidden=false;}}` +
    `try{if(rn){var sv=localStorage.getItem('hs-reviewer-name');if(sv&&!rn.value)rn.value=sv;}}catch(e){}` +
    `rf.addEventListener('submit',function(e){var d=e.submitter?e.submitter.value:'';` +
    `if(rn){var nm=rn.value.trim();if(!nm){e.preventDefault();rshow('请填写你的称呼');rn.focus();return;}try{localStorage.setItem('hs-reviewer-name',nm);}catch(_){}}` +
    `if(d==='changes_requested'&&(!rt||!rt.value.trim())){e.preventDefault();rshow('请填写修改意见');if(rt)rt.focus();return;}` +
    `rf.querySelectorAll('button').forEach(function(b){b.disabled=true;});});` +
    `try{var q=new URLSearchParams(location.search).get('reviewed');` +
    `if(q==='approved'||q==='changes_requested'){var t=document.createElement('div');t.textContent='已提交：'+(q==='approved'?'通过':'需修改');` +
    `t.style.cssText='position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483647;background:#1A1D24;color:#fff;padding:9px 16px;border-radius:999px;font:600 13px -apple-system,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3)';` +
    `document.body.appendChild(t);setTimeout(function(){t.remove()},4000);}}catch(e){}}` +
    `}catch(e){var a=document.createElement('a');a.href='/';a.textContent='\\u2190 目录';` +
    `a.style.cssText='position:fixed;left:16px;bottom:16px;z-index:2147483647;background:#1A1D24;color:#fff;padding:9px 14px;border-radius:999px;text-decoration:none;font:600 13px sans-serif';` +
    `document.body.appendChild(a);}})();</script>`
  );
}

/** 把合集悬浮导航注入 html 篇目:插到最后一个 </body> 前,缺失则追加 */
export function injectCollectionNav(html: string, nav: CollectionNav, review?: HtmlReviewConfig): string {
  const w = readerWidget({ nav, toc: [], prefs: false, review });
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i === -1 ? html + w : html.slice(0, i) + w + html.slice(i);
}

/** 单篇裸 HTML 开启审批时注入 Shadow DOM 表态入口 */
export function injectHtmlReview(html: string, review: HtmlReviewConfig): string {
  const w = readerWidget({ toc: [], prefs: false, review });
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i === -1 ? html + w : html.slice(0, i) + w + html.slice(i);
}

/** 阅读页表态校验失败（空称呼/空修改意见等）：保留用户可返回重填，不丢已填内容 */
export function reviewErrorPage(message: string, backHref: string): string {
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">${FAVICON_LINK}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>提交未成功 · HSpace</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#17181c;color:#e8e6e3;
       font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;padding:24px}
  .card{max-width:420px;background:#212329;border:1px solid #31343b;border-radius:16px;padding:24px 26px;text-align:center}
  h1{font-size:18px;margin:0 0 8px}p{color:#a9a9af;margin:0 0 18px}
  a{display:inline-block;padding:10px 18px;border-radius:10px;background:#F0784F;color:#fff;text-decoration:none;font-weight:650}
  button{display:block;width:100%;margin-top:10px;padding:10px;border-radius:10px;border:1px solid #31343b;background:transparent;color:#e8e6e3;font:inherit;cursor:pointer}
</style></head>
<body><div class="card"><h1>提交未成功</h1><p>${esc(message)}</p>
<a href="${esc(backHref)}">返回阅读页</a>
<button type="button" id="bk">返回上一页（保留已填内容）</button></div>
<script>document.getElementById('bk').onclick=function(){history.back()};</script>
</body></html>`;
}

export function lockedPage(): string {
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>尝试次数过多</title>
<style>body{font-family:sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#17181c;color:#888;text-align:center}</style>
</head><body><div><h1>⏳ 尝试次数过多</h1><p>密码错误次数过多，请 15 分钟后再试。</p></div></body></html>`;
}

export function notFoundPage(): string {
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">${FAVICON_LINK}<title>页面不存在</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;display:flex;flex-direction:column;gap:14px;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#17181c;color:#888;text-align:center}
a{color:#8b8b90;text-decoration:none;font-size:13px}a:hover{color:#F0784F}</style>
</head><body><div><h1>404</h1><p>该页面不存在、已删除或已过期。</p></div>
<a href="${FOOT_HREF}" target="_blank" rel="noopener">${FOOT_SIG}</a></body></html>`;
}
