# B站评论区标签助手

在 bilibili.com 评论区自动识别用户并打上自定义标签的 Chrome 浏览器扩展。

## 功能

- 自动扫描视频页、动态页等新版 Shadow DOM 评论区
- 支持**昵称/签名关键词**匹配（默认识别「嘉豪」）
- 支持 **UID 精确匹配**（指定用户 ID 打标签）
- 可选为所有未匹配用户显示默认标签（如「路人」）
- 可通过 API 拉取用户资料，提高识别准确率
- 设置面板可视化配置规则

## 安装

1. 打开 Chrome，访问 `chrome://extensions/`
2. 开启右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**
4. 选择本项目文件夹 `IdentifyJiahao`

## 使用

1. 访问任意 B 站视频或动态页面
2. 滚动到评论区，扩展会自动扫描并为匹配用户打上标签
3. 点击浏览器工具栏图标，可配置标签规则

### 标签规则示例

**昵称关键词**（在设置面板添加）：

| 标签名 | 关键词 |
|--------|--------|
| 嘉豪 | 嘉豪, jiahao |
| 好友 | 小明, 小红 |

**UID 精确匹配**（每行一条）：

```
3546731887200460=嘉豪
123456789=特别关注
```

## 技术说明

B 站新版评论区使用多层 Shadow DOM（`bili-comments` → `bili-comment-thread-renderer` → `bili-comment-renderer` 等），本扩展通过穿透 Shadow Root 提取用户 UID 和昵称，并在用户名旁注入标签。

## 文件结构

```
IdentifyJiahao/
├── manifest.json
├── background/
│   └── service-worker.js
├── content/
│   ├── content.js      # 评论区扫描与打标签
│   └── content.css
├── popup/
│   ├── popup.html      # 设置界面
│   ├── popup.js
│   └── popup.css
└── icons/
```

## 注意事项

- 开启「通过 API 获取用户资料」时会请求 B 站接口，已内置 300ms 间隔以降低风控风险
- 仅支持新版 Shadow DOM 评论区（视频页、动态页）；番剧页旧版评论区暂不支持
- 修改设置后刷新页面即可生效
