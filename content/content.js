const DEFAULT_SETTINGS = {
  enabled: true,
  tagEveryone: true,
  tagByComment: true,
  tagByGender: true,
  maleTag: "不明所以嘉豪",
  maleTagColor: "#FFFFFF",
  maleTagBg: "#00AEEC",
  femaleTag: "不明所以嘉欣",
  femaleTagColor: "#FFFFFF",
  femaleTagBg: "#FF6699",
  showDefaultTag: true,
  defaultTag: "嘉豪",
  defaultTagColor: "#9499A0",
  defaultTagBg: "#F1F2F3",
  fetchProfile: true,
  requestInterval: 300,
  rules: [],
  uidTags: {}
};

const CARD_API = "https://api.bilibili.com/x/web-interface/card";

const BILI_FONT =
  '-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",Arial,sans-serif';

let settings = { ...DEFAULT_SETTINGS };
const profileCache = new Map();
const profileQueue = [];
const pendingUidFetches = new Map();
let profileProcessing = false;

function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
      settings = { ...DEFAULT_SETTINGS, ...stored };
      if (settings.tagEveryone === undefined) settings.tagEveryone = true;
      if (settings.tagByGender === undefined) settings.tagByGender = true;
      if (settings.tagByComment === undefined) settings.tagByComment = true;
      if (settings.fetchProfile === undefined) settings.fetchProfile = true;
      if (String(settings.defaultTagBg || "").includes("rgba(136")) {
        settings.defaultTagColor = DEFAULT_SETTINGS.defaultTagColor;
        settings.defaultTagBg = DEFAULT_SETTINGS.defaultTagBg;
      }
      if (!Array.isArray(settings.rules)) settings.rules = DEFAULT_SETTINGS.rules;
      if (!settings.uidTags || typeof settings.uidTags !== "object") settings.uidTags = {};
      if (settings.maleTag === "嘉豪") settings.maleTag = DEFAULT_SETTINGS.maleTag;
      if (settings.femaleTag === "嘉欣") settings.femaleTag = DEFAULT_SETTINGS.femaleTag;
      resolve(settings);
    });
  });
}

function walkShadowRoots(root, callback) {
  if (!root) return;
  callback(root);
  root.querySelectorAll("*").forEach((el) => {
    if (el.shadowRoot) walkShadowRoots(el.shadowRoot, callback);
  });
}

function queryDeep(root, matcher) {
  if (!root) return null;
  for (const el of root.querySelectorAll("*")) {
    if (matcher(el)) return el;
  }
  for (const el of root.querySelectorAll("*")) {
    if (el.shadowRoot) {
      const found = queryDeep(el.shadowRoot, matcher);
      if (found) return found;
    }
  }
  return null;
}

function hasExistingTag(hostEl) {
  if (!hostEl) return false;
  let found = false;
  walkShadowRoots(hostEl.shadowRoot, (root) => {
    if (root.querySelector("[data-ij-tagged]")) found = true;
  });
  return found;
}

function extractUidFromUserInfo(el) {
  try {
    const sr = el.shadowRoot;
    if (!sr) return null;
    const nameDiv = sr.querySelector("#user-name[data-user-profile-id]");
    if (nameDiv) return nameDiv.getAttribute("data-user-profile-id");
    const link = sr.querySelector("#user-name > a, #user-name a, a[href*='space.bilibili.com']");
    if (!link) return null;
    const href = link.getAttribute("href") || "";
    const match = href.match(/space\.bilibili\.com\/(\d+)/) || href.match(/\/(\d+)\/?$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function extractNameFromUserInfo(el) {
  try {
    const sr = el.shadowRoot;
    if (!sr) return "";
    const link = sr.querySelector("#user-name > a, #user-name a, a[href*='space.bilibili.com']");
    return link ? (link.textContent || "").trim() : "";
  } catch {
    return "";
  }
}

function extractCommentText(hostEl) {
  try {
    const data = hostEl.__data;
    const fromData = data?.content?.message || data?.message || "";
    if (fromData) return String(fromData).trim();

    const sr = hostEl.shadowRoot;
    if (!sr) return "";
    const richText = sr.querySelector(
      "#content bili-rich-text, #main #content bili-rich-text, #body #content bili-rich-text"
    );
    if (!richText?.shadowRoot) return "";
    const contents = richText.shadowRoot.querySelector("#contents, p#contents");
    return contents ? (contents.textContent || "").trim() : "";
  } catch {
    return "";
  }
}

function getJiahaoColor(index) {
  if (index < 20) return "#00AEEC";
  if (index < 40) return "#E6A23C";
  if (index < 60) return "#7B6CBF";
  if (index < 80) return "#FF6699";
  return "#6C5CE7";
}

function applyGenderToJiahaoTag(tag, sex) {
  if (!tag || normalizeSex(sex) !== "女") return tag;
  return {
    ...tag,
    name: tag.name.replace(/嘉豪/g, "嘉欣"),
    bg: settings.femaleTagBg || "#FF6699"
  };
}

function matchJiahaoLabel(text, sex) {
  if (!text || typeof JIAHAO_MAP === "undefined" || settings.tagByComment === false) return null;
  const haystack = text.toLowerCase();
  for (let i = 0; i < JIAHAO_MAP.length; i++) {
    const item = JIAHAO_MAP[i];
    for (const kw of item.keywords) {
      if (haystack.includes(String(kw).toLowerCase())) {
        return applyGenderToJiahaoTag({
          id: `jiahao-${i}`,
          name: item.label,
          color: "#FFFFFF",
          bg: getJiahaoColor(i),
          variant: "solid"
        }, sex);
      }
    }
  }
  return null;
}

function extractFromCommentData(el) {
  try {
    const data = el.__data;
    if (!data) return null;
    const member = data.member || data.reply_control?.member || data.content?.member;
    const message = (data.content?.message || data.message || "").trim();
    if (!member && !message) return null;
    return {
      uid: member ? String(member.mid || "") : "",
      name: member?.uname || "",
      sign: member?.sign || "",
      sex: member?.sex || "",
      message
    };
  } catch {
    return null;
  }
}

function extractFromThread(threadEl) {
  try {
    const sr = threadEl.shadowRoot;
    if (!sr) return null;
    const comment = sr.querySelector("bili-comment-renderer#comment");
    if (!comment) return null;
    const csr = comment.shadowRoot;
    if (!csr) return null;
    const userInfo = csr.querySelector("#header > bili-comment-user-info, #header bili-comment-user-info");
    if (!userInfo) return null;
    const fromData = extractFromCommentData(comment);
    const uid = fromData?.uid || extractUidFromUserInfo(userInfo);
    if (!uid) return null;
    return {
      uid,
      name: fromData?.name || extractNameFromUserInfo(userInfo),
      sign: fromData?.sign || "",
      sex: fromData?.sex || "",
      commentText: extractCommentText(comment) || fromData?.message || "",
      userInfoEl: userInfo,
      hostEl: comment,
      hostShadowRoot: csr
    };
  } catch {
    return null;
  }
}

function extractFromReply(replyEl) {
  try {
    const sr = replyEl.shadowRoot;
    if (!sr) return null;
    const userInfo = sr.querySelector(
      "bili-comment-user-info, #body > #main > #header > bili-comment-user-info, #body #header bili-comment-user-info"
    );
    if (!userInfo) return null;
    const fromData = extractFromCommentData(replyEl);
    const avatar = sr.querySelector(
      "#body > a#user-avatar[data-user-profile-id], a#user-avatar[data-user-profile-id]"
    );
    const nameDiv = userInfo.shadowRoot?.querySelector("#user-name[data-user-profile-id]");
    const uid =
      fromData?.uid ||
      (avatar && avatar.getAttribute("data-user-profile-id")) ||
      (nameDiv && nameDiv.getAttribute("data-user-profile-id")) ||
      extractUidFromUserInfo(userInfo);
    if (!uid) return null;
    return {
      uid,
      name: fromData?.name || extractNameFromUserInfo(userInfo),
      sign: fromData?.sign || "",
      sex: fromData?.sex || "",
      commentText: extractCommentText(replyEl) || fromData?.message || "",
      userInfoEl: userInfo,
      hostEl: replyEl,
      hostShadowRoot: sr
    };
  } catch {
    return null;
  }
}

function matchRules(info) {
  const tags = [];
  const text = `${info.name} ${info.sign}`.toLowerCase();

  for (const rule of settings.rules) {
    if (!rule.enabled) continue;
    const keywords = rule.keywords || [];
    for (const kw of keywords) {
      if (text.includes(String(kw).toLowerCase())) {
        tags.push(rule);
        break;
      }
    }
  }

  const uidTag = settings.uidTags[info.uid];
  if (uidTag) {
    tags.push({
      id: `uid-${info.uid}`,
      name: uidTag.name || uidTag,
      color: uidTag.color || "#5477cc",
      bg: uidTag.bg || "rgba(84,119,204,0.25)"
    });
  }

  return tags;
}

function normalizeSex(sex) {
  if (sex === 1 || sex === "1") return "男";
  if (sex === 2 || sex === "2") return "女";
  const value = String(sex || "").trim();
  if (value === "男" || value.toLowerCase() === "male") return "男";
  if (value === "女" || value.toLowerCase() === "female") return "女";
  return "";
}

function resolveTags(info) {
  const tags = matchRules(info);
  if (tags.length) {
    return tags.map((tag) => ({ ...tag, variant: tag.variant || "solid" }));
  }

  const jiahaoTag = matchJiahaoLabel(info.commentText || "", info.sex);
  if (jiahaoTag) return [jiahaoTag];

  if (!(settings.tagEveryone || settings.showDefaultTag)) return [];

  if (settings.tagByGender !== false) {
    const sex = normalizeSex(info.sex);
    if (sex === "女") return [makeGenderTag("女")];
    return [makeGenderTag("男")];
  }

  return [makeGenderTag("男")];
}

function makeGenderTag(sex) {
  const normalized = normalizeSex(sex);
  if (normalized === "男") {
    return {
      id: "male",
      name: settings.maleTag || "不明所以嘉豪",
      color: settings.maleTagColor || "#FFFFFF",
      bg: settings.maleTagBg || "#00AEEC",
      variant: "solid"
    };
  }
  if (normalized === "女") {
    return {
      id: "female",
      name: settings.femaleTag || "不明所以嘉欣",
      color: settings.femaleTagColor || "#FFFFFF",
      bg: settings.femaleTagBg || "#FF6699",
      variant: "solid"
    };
  }
  return null;
}

function isDarkComment(hostEl) {
  let node = hostEl;
  for (let i = 0; i < 6 && node; i++) {
    const sr = node.shadowRoot || node;
    const body = sr.querySelector?.("#body") || (node.id === "body" ? node : null);
    if (body) {
      const cls = body.className || "";
      if (cls.includes("dark")) return true;
      if (cls.includes("light")) return false;
    }
    node = node.getRootNode?.()?.host || node.parentElement || node.parentNode;
  }
  return document.documentElement.classList.contains("dark") ||
    document.body.classList.contains("dark");
}

function getTagStyle(tag, hostEl) {
  const dark = isDarkComment(hostEl);
  const variant = tag.variant || (tag.id === "default" ? "soft" : "solid");
  const base = [
    "display:inline-flex",
    "align-items:center",
    "justify-content:center",
    "box-sizing:border-box",
    "height:14px",
    "padding:0 4px",
    "margin:0",
    "font-size:10px",
    "font-weight:400",
    "line-height:14px",
    "border-radius:2px",
    "white-space:nowrap",
    "vertical-align:middle",
    "flex-shrink:0",
    `font-family:${BILI_FONT}`
  ];

  if (variant === "soft") {
    return base.concat([
      `color:${dark ? "#9499A0" : (tag.color || "#9499A0")}`,
      `background:${dark ? "rgba(255,255,255,0.08)" : (tag.bg || "#F1F2F3")}`,
      `border:0.5px solid ${dark ? "rgba(255,255,255,0.12)" : "transparent"}`
    ]).join(";");
  }

  const bg = tag.bg || "#FF6699";
  const solidBg = bg.startsWith("rgba") ? "#FF6699" : bg;
  return base.concat([
    "color:#FFFFFF",
    `background:${solidBg}`,
    "border:none"
  ]).join(";");
}

function createTagElement(tag, hostEl) {
  const span = document.createElement("span");
  span.textContent = tag.name;
  span.title = tag.name;
  span.setAttribute("data-ij-tag", tag.id || tag.name);
  span.style.cssText = getTagStyle(tag, hostEl);
  return span;
}

function createTagContainer(tags, hostEl) {
  const wrap = document.createElement("span");
  wrap.setAttribute("data-ij-tagged", "true");
  wrap.style.cssText = [
    "display:inline-flex",
    "align-items:center",
    "gap:4px",
    "margin-left:4px",
    "vertical-align:middle",
    "height:14px"
  ].join(";");
  for (const tag of tags) {
    wrap.appendChild(createTagElement(tag, hostEl));
  }
  return wrap;
}

function findLevelAnchor(userInfoEl) {
  const sr = userInfoEl?.shadowRoot;
  if (!sr) return null;

  const infoLevel = sr.querySelector("#info #user-level, #user-level");
  if (infoLevel) return infoLevel;

  const directSelectors = [
    "bili-comment-user-level",
    "#level",
    "[class*='user-level']",
    "[class*='level-icon']"
  ];

  for (const selector of directSelectors) {
    const el = sr.querySelector(selector);
    if (el) return el;
    const deep = queryDeep(sr, (node) => node.matches?.(selector));
    if (deep) return deep;
  }

  const lvNode = queryDeep(sr, (node) => {
    const text = (node.textContent || "").trim();
    return /^LV\d+$/i.test(text) && text.length <= 5;
  });
  if (lvNode) return lvNode;

  return sr.querySelector("#user-name, .user-name, [id*='user-name']");
}

function removeTagsFromHost(hostEl) {
  walkShadowRoots(hostEl.shadowRoot, (root) => {
    root.querySelectorAll("[data-ij-tagged]").forEach((el) => el.remove());
  });
}

function insertTags(info, tags) {
  if (!tags.length || !info?.userInfoEl) return false;

  const userInfoEl = info.userInfoEl;
  const hostEl = info.hostEl;
  const sr = userInfoEl.shadowRoot;

  if (sr?.querySelector("[data-ij-tagged]")) return true;

  const container = createTagContainer(tags, hostEl);

  const levelAnchor = findLevelAnchor(userInfoEl);
  if (levelAnchor) {
    levelAnchor.insertAdjacentElement("afterend", container);
    return true;
  }

  const header = info.hostShadowRoot?.querySelector(
    "#header, #body > #main > #header, #main > #header"
  );
  if (header && userInfoEl.parentElement === header) {
    userInfoEl.insertAdjacentElement("afterend", container);
    return true;
  }

  if (sr) {
    const nameRow = sr.querySelector("#user-name, .user-name");
    if (nameRow) {
      nameRow.appendChild(container);
      return true;
    }
  }

  return false;
}

async function fetchProfile(uid) {
  const uidStr = String(uid);
  if (profileCache.has(uidStr)) return profileCache.get(uidStr);
  if (pendingUidFetches.has(uidStr)) return pendingUidFetches.get(uidStr);

  const task = (async () => {
    try {
      const url = `${CARD_API}?mid=${encodeURIComponent(uidStr)}&photo=true&web_location=333.788`;
      const res = await fetch(url, {
        credentials: "include",
        referrer: "https://www.bilibili.com/"
      });
      const json = await res.json();
      const card = json?.data?.card;
      if (json.code === 0 && card) {
        const profile = {
          name: card.name || "",
          sign: card.sign || "",
          sex: card.sex || ""
        };
        profileCache.set(uidStr, profile);
        return profile;
      }
    } catch {
      /* ignore */
    }
    profileCache.set(uidStr, null);
    return null;
  })();

  pendingUidFetches.set(uidStr, task);
  try {
    return await task;
  } finally {
    pendingUidFetches.delete(uidStr);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processProfileQueue() {
  profileProcessing = true;
  while (profileQueue.length > 0) {
    const item = profileQueue.shift();
    if (!item?.hostEl?.isConnected) continue;

    let info = { ...item.info };
    const profile = await fetchProfile(info.uid);
    if (profile) {
      info.name = info.name || profile.name;
      info.sign = info.sign || profile.sign;
      info.sex = profile.sex || info.sex;
    }
    await sleep(settings.requestInterval);

    const tags = resolveTags(info);
    if (!tags.length) continue;

    if (hasExistingTag(item.hostEl)) removeTagsFromHost(item.hostEl);
    insertTags(info, tags);
  }
  profileProcessing = false;
}

function enqueueCardFetch(hostEl, info) {
  const uid = String(info.uid);
  profileQueue.push({ hostEl, info: { ...info, uid }, uid });
  if (!profileProcessing) processProfileQueue();
}

function applyTags(info) {
  const tags = resolveTags(info);
  if (!tags.length) return false;
  return insertTags(info, tags);
}

function processComment(hostEl, info) {
  if (!info || !settings.enabled) return false;
  if (hasExistingTag(hostEl)) return true;

  const uid = String(info.uid);
  const cached = profileCache.get(uid);
  if (cached) {
    info = {
      ...info,
      name: info.name || cached.name,
      sign: info.sign || cached.sign,
      sex: cached.sex || info.sex
    };
  }

  const commentMatched = !!matchJiahaoLabel(info.commentText || "");
  if (commentMatched) {
    const applied = applyTags(info);
    if (
      settings.fetchProfile !== false &&
      !normalizeSex(info.sex) &&
      !profileCache.has(uid)
    ) {
      enqueueCardFetch(hostEl, info);
    }
    return applied;
  }

  if (settings.tagByGender && settings.fetchProfile !== false && !profileCache.has(uid)) {
    enqueueCardFetch(hostEl, info);
    return false;
  }

  return applyTags(info);
}

function extractWithRetry(extractor, el, retries = 10) {
  if (hasExistingTag(el)) return;

  const info = extractor(el);
  if (!info) {
    if (retries > 0) {
      setTimeout(() => extractWithRetry(extractor, el, retries - 1), 500);
    }
    return;
  }

  if (!processComment(el, info) && retries > 0) {
    setTimeout(() => extractWithRetry(extractor, el, retries - 1), 500);
  }
}

const replyObservers = new WeakSet();

function scanReplyElements(repliesEl) {
  const rsr = repliesEl.shadowRoot;
  if (!rsr) return;
  rsr.querySelectorAll("bili-comment-reply-renderer").forEach((el) => {
    extractWithRetry(extractFromReply, el);
  });
}

function observeReplies(thread) {
  if (replyObservers.has(thread)) return;
  replyObservers.add(thread);

  const bind = () => {
    const tsr = thread.shadowRoot;
    if (!tsr) return;
    const replies = tsr.querySelector(
      "#replies > bili-comment-replies-renderer, #replies bili-comment-replies-renderer"
    );
    if (!replies || replies.dataset.ijObserved) return;
    replies.dataset.ijObserved = "true";

    const scan = () => scanReplyElements(replies);
    scan();

    const obs = new MutationObserver(scan);
    obs.observe(replies, { childList: true, subtree: true });

    const bindShadow = () => {
      if (!replies.shadowRoot) return;
      obs.observe(replies.shadowRoot, { childList: true, subtree: true });
      scan();
    };

    bindShadow();
    if (!replies.shadowRoot) {
      const waitObs = new MutationObserver(bindShadow);
      waitObs.observe(replies, { childList: true });
    }
  };

  bind();
  const tsr = thread.shadowRoot;
  if (tsr) {
    const threadObs = new MutationObserver(bind);
    threadObs.observe(tsr, { childList: true, subtree: true });
  }
}

function scanComments() {
  if (!settings.enabled) return;

  const comments = document.querySelector("bili-comments");
  if (!comments?.shadowRoot) return;

  const feed = comments.shadowRoot.querySelector("#feed");
  if (!feed) return;

  feed.querySelectorAll("bili-comment-thread-renderer").forEach((thread) => {
    extractWithRetry(extractFromThread, thread);
    observeReplies(thread);
  });
}

function observeComments() {
  const comments = document.querySelector("bili-comments");
  if (!comments) return;

  const sr = comments.shadowRoot;
  if (!sr) {
    setTimeout(observeComments, 300);
    return;
  }

  const feed = sr.querySelector("#feed");
  if (!feed) {
    const ro = new MutationObserver(() => {
      if (sr.querySelector("#feed")) {
        ro.disconnect();
        observeComments();
      }
    });
    ro.observe(sr, { childList: true, subtree: true });
    return;
  }

  const obs = new MutationObserver(() => scanComments());
  obs.observe(feed, { childList: true, subtree: true });
  scanComments();
}

function waitForComments() {
  if (document.querySelector("bili-comments")) {
    observeComments();
    return;
  }
  setTimeout(waitForComments, 300);
}

function clearAllTags() {
  walkShadowRoots(document, (root) => {
    root.querySelectorAll("[data-ij-tagged]").forEach((el) => el.remove());
  });
  profileCache.clear();
  profileQueue.length = 0;
  pendingUidFetches.clear();
}

async function init() {
  if (window.__IDENTIFY_JIAHAO_LOADED__) return;
  window.__IDENTIFY_JIAHAO_LOADED__ = true;

  await loadSettings();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    loadSettings().then(() => {
      clearAllTags();
      scanComments();
    });
  });

  if (document.readyState === "complete") {
    waitForComments();
  } else {
    window.addEventListener("load", waitForComments);
  }
}

init();
