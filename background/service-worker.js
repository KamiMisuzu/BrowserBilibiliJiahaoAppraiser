chrome.runtime.onInstalled.addListener(() => {
  const defaults = {
    enabled: true,
    tagEveryone: true,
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

  chrome.storage.sync.get(defaults, (stored) => {
    const next = { ...defaults, ...stored };
    if (stored.tagEveryone === undefined) next.tagEveryone = true;
    if (stored.tagByGender === undefined) next.tagByGender = true;
    if (stored.fetchProfile === undefined) next.fetchProfile = true;
    if (stored.maleTag === "嘉豪") next.maleTag = defaults.maleTag;
    if (stored.femaleTag === "嘉欣") next.femaleTag = defaults.femaleTag;
    chrome.storage.sync.set(next);
  });
});
