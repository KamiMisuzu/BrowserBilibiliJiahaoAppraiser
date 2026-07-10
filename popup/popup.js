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
  defaultTag: "路人",
  defaultTagColor: "#9499A0",
  defaultTagBg: "#F1F2F3",
  fetchProfile: true,
  requestInterval: 300,
  rules: [],
  uidTags: {}
};

const $ = (id) => document.getElementById(id);

function uidTagsToText(uidTags) {
  return Object.entries(uidTags || {})
    .map(([uid, tag]) => {
      const name = typeof tag === "string" ? tag : tag.name;
      return `${uid}=${name}`;
    })
    .join("\n");
}

function textToUidTags(text) {
  const result = {};
  text.split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes("=")) return;
    const [uid, ...rest] = trimmed.split("=");
    const name = rest.join("=").trim();
    if (uid && name) result[uid.trim()] = { name, color: "#5477cc", bg: "rgba(84,119,204,0.25)" };
  });
  return result;
}

function createRuleElement(rule, index) {
  const div = document.createElement("div");
  div.className = "rule-item";
  div.dataset.index = String(index);
  div.innerHTML = `
    <div class="row">
      <label class="switch">
        <input type="checkbox" class="rule-enabled" ${rule.enabled ? "checked" : ""}>
        <span>启用</span>
      </label>
      <button class="btn danger rule-remove">删除</button>
    </div>
    <div class="row">
      <span>标签名</span>
      <input type="text" class="rule-name" value="${escapeHtml(rule.name)}" maxlength="12">
    </div>
    <div class="row">
      <span>关键词（逗号分隔）</span>
      <input type="text" class="rule-keywords" value="${escapeHtml((rule.keywords || []).join(","))}">
    </div>
    <div class="rule-colors">
      <label>文字 <input type="color" class="rule-color" value="${toColorInput(rule.color)}"></label>
      <label>背景 <input type="color" class="rule-bg" value="${toColorInput(rule.bg, true)}"></label>
    </div>
  `;
  div.querySelector(".rule-remove").addEventListener("click", () => div.remove());
  return div;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toColorInput(color, isBg = false) {
  if (!color) return isBg ? "#cccccc" : "#5477cc";
  if (color.startsWith("#") && (color.length === 7 || color.length === 4)) return color.slice(0, 7);
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (match) {
    const r = Number(match[1]).toString(16).padStart(2, "0");
    const g = Number(match[2]).toString(16).padStart(2, "0");
    const b = Number(match[3]).toString(16).padStart(2, "0");
    return `#${r}${g}${b}`;
  }
  return isBg ? "#cccccc" : "#5477cc";
}

function hexToRgba(hex, alpha = 0.25) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function renderRules(rules) {
  const list = $("rulesList");
  list.innerHTML = "";
  rules.forEach((rule, index) => list.appendChild(createRuleElement(rule, index)));
}

function collectRules() {
  return [...document.querySelectorAll(".rule-item")].map((item, index) => ({
    id: `rule-${index}`,
    name: item.querySelector(".rule-name").value.trim() || "未命名",
    type: "nickname",
    keywords: item.querySelector(".rule-keywords").value.split(",").map((s) => s.trim()).filter(Boolean),
    color: item.querySelector(".rule-color").value,
    bg: hexToRgba(item.querySelector(".rule-bg").value),
    enabled: item.querySelector(".rule-enabled").checked
  }));
}

function loadUI(settings) {
  $("enabled").checked = settings.enabled;
  $("tagEveryone").checked = settings.tagEveryone !== false;
  $("tagByComment").checked = settings.tagByComment !== false;
  $("tagByGender").checked = settings.tagByGender !== false;
  $("maleTag").value = settings.maleTag || "不明所以嘉豪";
  $("femaleTag").value = settings.femaleTag || "不明所以嘉欣";
  $("showDefaultTag").checked = settings.showDefaultTag;
  $("defaultTag").value = settings.defaultTag;
  $("fetchProfile").checked = settings.fetchProfile !== false;
  $("requestInterval").value = settings.requestInterval;
  $("uidTags").value = uidTagsToText(settings.uidTags);
  renderRules(settings.rules || []);
}

function showStatus(msg) {
  $("status").textContent = msg;
  setTimeout(() => { $("status").textContent = ""; }, 2000);
}

document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
    loadUI({ ...DEFAULT_SETTINGS, ...stored });
  });

  $("addRule").addEventListener("click", () => {
    $("rulesList").appendChild(createRuleElement({
      id: `rule-${Date.now()}`,
      name: "新标签",
      type: "nickname",
      keywords: [],
      color: "#5477cc",
      bg: "rgba(84,119,204,0.25)",
      enabled: true
    }, $("rulesList").children.length));
  });

  $("save").addEventListener("click", () => {
    const data = {
      enabled: $("enabled").checked,
      tagEveryone: $("tagEveryone").checked,
      tagByComment: $("tagByComment").checked,
      tagByGender: $("tagByGender").checked,
      maleTag: $("maleTag").value.trim() || "不明所以嘉豪",
      femaleTag: $("femaleTag").value.trim() || "不明所以嘉欣",
      showDefaultTag: $("showDefaultTag").checked,
      defaultTag: $("defaultTag").value.trim() || "路人",
      fetchProfile: $("fetchProfile").checked,
      requestInterval: Math.max(100, Number($("requestInterval").value) || 300),
      rules: collectRules(),
      uidTags: textToUidTags($("uidTags").value)
    };
    chrome.storage.sync.set(data, () => {
      showStatus("已保存");
    });
  });
});
