# Oh My DSH 1.10.3 · DSH 0.3.0-rc.1

[中文](#zh-1103) · [English](#en-1103)

<a id="zh-1103"></a>

## 中文

- 修复纯图片和空白消息被列为用户决定引用来源的问题，原消息和附件仍保留。引用索引错误会提示具体原因，自动压缩成功后不再把上一次错误带到下一批。
- 修复部分导入皮肤在会话、侧栏、设置和按钮上不生效的问题。高级外观设置也能识别新版界面部件。
- 开启“降低透明与动态效果”后保留静态壁纸，暂时关闭背景模糊。关闭开关后恢复原有模糊度。

<a id="en-1103"></a>

## English

- Excluded image-only and blank messages from decision quotes while retaining original messages and attachments. Invalid quote indexes now include a specific reason. Auto Compact clears retry feedback after each successful window.
- Fixed imported skins and advanced appearance settings for conversation views, sidebars, settings and buttons across host layouts.
- Keep static wallpapers visible with reduced effects enabled. Wallpaper blur resumes at its saved level when the setting is turned off.

## 安装 / Installation

DSH **0.3.0-rc.1** · Node.js **^24.22.3 || >=26.13.1**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.3/oh-my-dsh-0.3.0-rc.1.omd.1.10.3.tgz) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.3/SHA256SUMS)

---

# Oh My DSH 1.10.2 · DSH 0.3.0-rc.1

[中文](#zh-1102) · [English](#en-1102)

<a id="zh-1102"></a>

## 中文

- 工作流接入原生会话面板，显示运行数量、状态和时间。展开查看成员，或进入对应工作流详情。
- 原生连接器支持自定义服务器时，在同页打开 mcp.json。没有该能力时保留 MCP 标签，不迁移已有配置。
- 侧栏区分失败和正常未读状态。独立的临时侧聊保留原命令，关闭后清空，与原生派生对话区分。

<a id="en-1102"></a>

## English

- View workflow counts, status, timing and members in the native session panel, and open the selected run.
- Manage mcp.json from Connectors when custom servers are available. Otherwise the MCP tab remains available. No configuration is migrated.
- Distinguish unread failures from successful completions. Temporary sidebar chats keep their command and clear on close, unlike native conversation forks.

## 安装 / Installation

DSH **0.3.0-rc.1** · Node.js **^24.22.3 || >=26.13.1**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.2/oh-my-dsh-0.3.0-rc.1.omd.1.10.2.tgz) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.2/SHA256SUMS)

---

# Oh My DSH 1.10.1 · DSH 0.3.0-rc.1

[中文](#zh-1101) · [English](#en-1101)

<a id="zh-1101"></a>

## 中文

- 恢复左侧「置顶、工作区、最近」分组、右键菜单和统计栏的控制台跳转。修复历史会话无法读取上下文的问题。
- 会话面板沿用 DSH 原生入口，补充工作流、来源和输出，无需开启电脑操作。模型选择器不再重复，支持进入和返回智能体团队设置。
- 修复旧预设引用已移除的 OMD 工具导致新建会话失败，以及新会话读取模型偏好失败的问题。

<a id="en-1101"></a>

## English

- Restored Pinned, Workspaces and Recent, row menus and console links in the statistics bar. Fixed context reads for older sessions.
- Added workflows, sources and outputs to the native session panel without requiring Computer Use. Removed duplicate model controls and restored navigation to team settings.
- Fixed session creation for presets referencing retired OMD tools and restored model preferences for new chats.

## 安装 / Installation

DSH **0.3.0-rc.1** · Node.js **^24.22.3 || >=26.13.1**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.1/oh-my-dsh-0.3.0-rc.1.omd.1.10.1.tgz) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.1/SHA256SUMS)

---

# Oh My DSH 1.10.0 · DSH 0.3.0-rc.1

[中文](#zh-1100) · [English](#en-1100)

<a id="zh-1100"></a>

## 中文

- 上下文检查频率可用滑块调节，默认目标 400–450K，支持单会话覆盖。结合新增输入、检查耗时、缓存复用和替换收益调频，不强制压缩。可选的 Auto Compact 跟随目标上沿再加 100K，不超过模型安全上限。
- 改进并发会话、工具发现、工作流恢复、用量展示和六套主题的窄屏布局。保留 DSH 默认预设；新建会话选择 Oh My DSH 或 OMD PTC。
- 适配 DSH 0.3.0 RC1。旧版 0.2.2 请使用对应的历史发行包。

<a id="en-1100"></a>

## English

- Adjust the 400–450K soft target globally or per conversation. Background checks adapt to input growth, latency, cache reuse and savings without forcing replacement. Optional Auto Compact follows the upper edge plus 100K, capped at the safe model limit.
- Improved session isolation, tool discovery, workflow recovery, usage reporting and narrow layouts across six themes. Choose Oh My DSH or OMD PTC without replacing the default preset.
- Targets DSH 0.3.0 RC1. For DSH 0.2.2, use the corresponding earlier release.

## 安装 / Installation

DSH **0.3.0-rc.1** · Node.js **^24.22.3 || >=26.13.1**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.0/oh-my-dsh-0.3.0-rc.1.omd.1.10.0.tgz) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.3.0-rc.1.omd.1.10.0/SHA256SUMS)

---

# Oh My DSH 1.9.9 · DSH 0.2.2-rc.5

[中文](#zh-199) · [English](#en-199)

<a id="zh-199"></a>

## 中文

### 问题修复

- 会话总览仅列正在运行的后台进程。后台进程、输出、来源和子智能体按最新在上排列，已结束的进程可在详情中查看。

<a id="en-199"></a>

## English

### Bug fixes

- Conversation overview shows only running background processes and lists processes, outputs, sources and subagents newest first. Finished processes remain available in the details view.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.9/oh-my-dsh-0.2.2-rc.5.omd.1.9.9.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.9/SHA256SUMS)

---

# Oh My DSH 1.9.8 · DSH 0.2.2-rc.5

[中文](#zh-198) · [English](#en-198)

<a id="zh-198"></a>

## 中文

### 问题修复

- 标题栏恢复列表图标；点开后可在独立面板中查看输出、来源和后台进程。

<a id="en-198"></a>

## English

### Bug fixes

- The header list icon opens a separate panel for outputs, sources and background jobs.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.8/oh-my-dsh-0.2.2-rc.5.omd.1.9.8.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.8/SHA256SUMS)

---

# Oh My DSH 1.9.7 · DSH 0.2.2-rc.5

[中文](#zh-197) · [English](#en-197)

<a id="zh-197"></a>

## 中文

### 问题修复

- 内置 Workbench 的桌面适配工具可识别接口匹配的旧版标记，策略文件冲突时会在写入前提示。

<a id="en-197"></a>

## English

### Bug fixes

- The bundled Workbench desktop adapter recognizes compatible older markers and reports policy file conflicts before writing.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.7/oh-my-dsh-0.2.2-rc.5.omd.1.9.7.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.7/SHA256SUMS)

---

# Oh My DSH 1.9.6 · DSH 0.2.2-rc.5

[中文](#zh-196) · [English](#en-196)

<a id="zh-196"></a>

## 中文

### 问题修复

- 长对话减少重复计算。内置插件更新了账号诊断、Python 错误提示、人格合并、网页批注、侧问和响应续传。

<a id="en-196"></a>

## English

### Bug fixes

- Long conversations avoid repeated history scans. Bundled updates improve account diagnostics, Python errors, preset merging, web annotations, side chat and response continuation.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.6/oh-my-dsh-0.2.2-rc.5.omd.1.9.6.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.6/SHA256SUMS)

---

# Oh My DSH 1.9.5 · DSH 0.2.2 rc.3 / rc.4 / rc.5

[中文](#zh-195) · [English](#en-195)

<a id="zh-195"></a>

## 中文

### 问题修复

- 新草稿创建并准备好附件后即可打开。模型目录暂时不可用时，保留草稿并提供手动选模入口；晚到的偏好恢复不会覆盖手动选择。
- 会话总览独立于电脑操作加载。OpenCU 暂时不可用时，仍可查看任务、来源和输出。
- Ultra 的 Free 和 Team 模式不再依赖 Workflow 续跑能力。Workflow 暂时不可用时保留原策略偏好，恢复后重新核验。
- 设置和各提供方的模型列表分别读取。慢请求或失败只影响对应列表；修改费用显示等无关设置不会重新调度上下文处理。
- 验证任务运行期间可以读取最近已提交的任务清单，后续修改仍按顺序执行。
- Windows 上恢复旧会话时，如果其他写入者仍在使用该会话，会保留原始记录并暂缓修复。

<a id="en-195"></a>

## English

### Fixes

- Open new drafts once created and their attachments are ready. If the model directory is unavailable, keep the draft and allow manual model selection; late preference restoration does not overwrite manual choices.
- Load the session overview independently of computer use. Tasks, sources and outputs remain available when OpenCU is temporarily unavailable.
- Ultra Free and Team no longer depend on Workflow resume support. Saved Workflow preferences remain intact and are checked again when that capability returns.
- Read settings and each provider's model list independently. Slow or failed requests affect only their own list; unrelated display settings no longer reschedule context processing.
- Read the latest committed task list while verification runs. Subsequent edits remain serialized.
- On Windows, recovery leaves the original history intact while another writer has the session open.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.5/oh-my-dsh-0.2.2-rc.5.omd.1.9.5.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.5/SHA256SUMS)

---

# Oh My DSH 1.9.4 · DSH 0.2.2 rc.3 / rc.4 / rc.5

[中文](#zh-194) · [English](#en-194)

<a id="zh-194"></a>

## 中文

### 新增功能

- 在终端或脚本中运行 Unharnessed。可输出 JSON 事件，并用会话 ID 续接任务和恢复已保存的 Python 检查点。

### 体验优化

- 多图请求沿用 DSH 的图片卸载规则。OMD 设置可按渠道收紧图片上限，原附件仍可回查。

<a id="en-194"></a>

## English

### Added

- Run Unharnessed from a terminal or script. Stream JSON events, then use the session ID to continue the task and restore its saved Python checkpoint.

### Improvements

- Multi-image requests use DSH's image offload rules. OMD can lower the limits per channel, and original attachments remain available.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.4/oh-my-dsh-0.2.2-rc.5.omd.1.9.4.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.4/SHA256SUMS)

---

# Oh My DSH 1.9.3 · DSH 0.2.2 rc.3 / rc.4 / rc.5

[中文](#zh-193) · [English](#en-193)

<a id="zh-193"></a>

## 中文

### 问题修复

- Unharnessed 会话会按已启用的渠道规则整理超限图片，原图仍可回查。
- Windows 上使用 Google Material 收起侧栏后，新建会话按钮与「应用」菜单各自可点。开启「降低透明与动态效果」时，新会话顶部与内容区保持连贯。

<a id="en-193"></a>

## English

### Fixes

- Unharnessed sessions use the enabled provider rules to trim over-limit image requests. Original attachments are still available.
- On Windows, the New Session button and the App menu remain independently clickable with the Google Material sidebar collapsed. The new-session header blends into the conversation with Reduce transparency and motion enabled.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.3/oh-my-dsh-0.2.2-rc.5.omd.1.9.3.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.3/SHA256SUMS)

---

# Oh My DSH 1.9.2 · DSH 0.2.2 rc.3 / rc.4 / rc.5

[中文](#zh-192) · [English](#en-192)

<a id="zh-192"></a>

## 中文

### 问题修复

- 复制侧栏浏览器标签后，可以前进和后退访问已浏览的跨站地址。悬浮网页监看可显示 AI 操作光标。
- 独立 Chromium 支持网页公开的 WebMCP 站点工具。可在「电脑与浏览器」清除该浏览器的站点数据和缓存。

<a id="en-192"></a>

## English

### Fixes

- Duplicated sidebar tabs retain visited cross-site URLs for back and forward navigation. Floating browser previews can show the AI cursor.
- The independent Chromium can use WebMCP tools exposed by sites. Clear its site data and cache in Computer and browsers.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.2/oh-my-dsh-0.2.2-rc.5.omd.1.9.2.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.2/SHA256SUMS)

---

# Oh My DSH 1.9.1 · DSH 0.2.2 rc.3 / rc.4 / rc.5

[中文](#zh-191) · [English](#en-191)

<a id="zh-191"></a>

## 中文

### 问题修复

- 在原版 Windows 和 macOS 桌面版启用 OpenCU 侧栏浏览器、网页批注和增强文件预览。通过「电脑与浏览器」查看当前窗口的可用能力，并打开浏览器扩展目录。
- 使用插件自带的原生悬浮窗监看任务。DeepSeek 工作台保留专属网页登录状态，支持保存网页下载。

<a id="en-191"></a>

## English

### Fixes

- Use the OpenCU sidebar browser, page annotations and enhanced file previews on the standard Windows and macOS desktop apps. Check the features available in the current window and open the browser extension folder from Computer and browsers.
- Monitor tasks in a native floating window. DeepSeek Workbench keeps its own web sign-in and lets you save browser downloads.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.1/oh-my-dsh-0.2.2-rc.5.omd.1.9.1.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.1/SHA256SUMS)

---

# Oh My DSH 1.9.0 · DSH 0.2.2 rc.3 / rc.4 / rc.5

[中文](#zh-190) · [English](#en-190)

<a id="zh-190"></a>

## 中文

### 体验优化

- 在 DSH 的“添加插件”里安装同一个通用包即可使用 OMD。首次操作网页时会选择可用浏览器，需要时自动准备 Chromium。
- 插件安装默认走 DSH 原生流程。需要在临时环境试装时，可在 OMD 设置中开启预检。
- Dream 记忆库暂时无法打开时，会话仍可继续，原有记忆文件会保留。工作流可在提供所需接口的宿主上启用。

<a id="en-190"></a>

## English

### Improvements

- Install one universal package from Add plugin in DSH. On first browser use, OMD selects an available browser and provisions Chromium if needed.
- Plugins use the native DSH installer by default. You can enable a trial installation in a temporary environment from OMD settings.
- Conversations continue when Dream cannot open its memory database, and existing memory files are preserved. Workflows can run on hosts that provide the required interfaces.

## 安装 / Installation

DSH **0.2.2 rc.3 / rc.4 / rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.0/oh-my-dsh-0.2.2-rc.5.omd.1.9.0.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.9.0/SHA256SUMS)

---

# Oh My DSH 1.8.1 · DSH 0.2.2-rc.5

[中文](#zh-181) · [English](#en-181)

<a id="zh-181"></a>

## 中文

### 体验优化

- OpenCU 等待 macOS 确认已投递的前台按键和鼠标操作，减少短暂停顿造成的误报。Hyprland 窗口取得有效尺寸后才可选择。
- 在支持的宿主上，可从推荐插件安装对应版本的 OMAA。

<a id="en-181"></a>

## English

### Improvements

- OpenCU waits for macOS to acknowledge foreground key and mouse events. Hyprland windows become selectable once their dimensions are available.
- Recommended plugins offer the matching OMAA package on supported hosts.

## 安装 / Installation

DSH **0.2.2-rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.8.1/oh-my-dsh-0.2.2-rc.5.omd.1.8.1.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.8.1/SHA256SUMS)

---

# Oh My DSH 1.8.0 · DSH 0.2.2-rc.5

[中文](#zh-180) · [English](#en-180)

<a id="zh-180"></a>

## 中文

### 体验优化

- 切换工作区时保留尚未发送的草稿。侧栏会话关闭失败时可以重试，主题切换会等上一份外观完成清理。
- 内置扩展编辑器会提示其他窗口已保存的修改。临时网页聊天不会被另一个窗口提前清理。
- 可在 Unharnessed 设置中控制会话委派，后台完成提醒会随读取和撤销状态更新。

<a id="en-180"></a>

## English

### Improvements

- Unsent drafts follow workspace changes. Sidebar sessions can retry failed closes and theme changes wait for the previous appearance to release.
- The built-in extension editor reports edits saved by another window. Temporary web chats stay available while their window is open.
- Control delegation in Unharnessed settings. Background completion notices follow reads and withdrawals.

## 安装 / Installation

DSH **0.2.2-rc.5** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.8.0/oh-my-dsh-0.2.2-rc.5.omd.1.8.0.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.8.0/SHA256SUMS)

---

# Oh My DSH 1.7.2 · DSH 0.2.2-rc.5

[中文](#zh-172-rc5) · [English](#en-172-rc5)

<a id="zh-172-rc5"></a>

## 中文

### 其他变更

- 适配 DSH 0.2.2-rc.5。从插件页安装对应宿主的固定包。

<a id="en-172-rc5"></a>

## English

### Other changes

- Support DSH 0.2.2-rc.5. Install the package for your exact DSH version from the Plugins page.

## 安装 / Installation

DSH **0.2.2-rc.5** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.7.2/oh-my-dsh-0.2.2-rc.5.omd.1.7.2.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.5.omd.1.7.2/SHA256SUMS)

---

# Oh My DSH 1.7.2 · DSH 0.2.2-rc.4

[中文](#zh-172-rc4) · [English](#en-172-rc4)

<a id="zh-172-rc4"></a>

## 中文

### 其他变更

- 适配 DSH 0.2.2-rc.4。从插件页安装对应宿主的固定包。

<a id="en-172-rc4"></a>

## English

### Other changes

- Support DSH 0.2.2-rc.4. Install the package for your exact DSH version from the Plugins page.

## 安装 / Installation

DSH **0.2.2-rc.4** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.4.omd.1.7.2/oh-my-dsh-0.2.2-rc.4.omd.1.7.2.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.4.omd.1.7.2/SHA256SUMS)

---

# Oh My DSH 1.7.1 · DSH 0.2.2-rc.3

[中文](#zh-171) · [English](#en-171)

<a id="zh-171"></a>

## 中文

### 问题修复

- 打开工作区预览时，鼠标放在浮动总览下方也能滚动对话。

<a id="en-171"></a>

## English

### Bug fixes

- Scroll the conversation below the floating overview while a workspace preview is open.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.7.1/oh-my-dsh-0.2.2-rc.3.omd.1.7.1.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.7.1/SHA256SUMS)

---

# Oh My DSH 1.7.0 · DSH 0.2.2-rc.3

[中文](#zh-170) · [English](#en-170)

<a id="zh-170"></a>

## 中文

### 新增功能

- 新会话首次有输出、来源、子智能体、后台进程或电脑操作时，会话总览自动展开并保持打开。可在「设置 → Oh My DSH → 功能」关闭自动展开。

- 在「调用日志 → API 价格」立即刷新 models.dev 价格。选择美元或人民币，手填汇率或获取最新参考汇率后即可查看换算后的单价、调用费用和趋势。

### 问题修复

- 统计表将低于 50% 的缓存命中率标为「低命中」，可以区分部分命中与 0%。

- 修复独立和内置 Unharnessed 预设的监控显示为零的问题。有原生回执的历史调用也会补入概览和日志。
- 修复 GPT 在一次调用中穿插进度文字时，分段思考摘要在工具过程里显示成多行的问题。

<a id="en-170"></a>

## English

### New features

- The conversation overview opens when a new session has its first item and remembers your choice. Disable auto-open in Settings → Oh My DSH → Features.

- Refresh models.dev prices from Call log → API prices. Select USD or CNY and enter an exchange rate or fetch the latest reference rate to convert unit prices, call costs and trends.

### Bug fixes

- Label cache hit rates below 50% as low in the statistics table so partial hits remain distinguishable from zero.

- Restore monitoring for the standalone and bundled Unharnessed presets, including historical calls with native receipts.
- Keep GPT reasoning summaries in one process row when the same call also emits a progress message.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.7.0/oh-my-dsh-0.2.2-rc.3.omd.1.7.0.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.7.0/SHA256SUMS)

---

# Oh My DSH 1.6.1 · DSH 0.2.2-rc.3

[中文](#zh-161) · [English](#en-161)

<a id="zh-161"></a>

## 中文

### 问题修复

- 修复桌面启动时电脑操作界面提示前端模块加载失败的问题。
- 读取文件和等待队友消息时，其他会话的工作区备份不再阻塞这些操作。

<a id="en-161"></a>

## English

### Bug fixes

- Fix Computer Use failing to load its frontend module when opening the desktop app.
- Read files and wait for teammates while another session is backing up the workspace.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.6.1/oh-my-dsh-0.2.2-rc.3.omd.1.6.1.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.6.1/SHA256SUMS)

---

# Oh My DSH 1.6.0 · DSH 0.2.2-rc.3

[中文](#zh-160) · [English](#en-160)

<a id="zh-160"></a>

## 中文

### 新增功能

- 左侧分为置顶、工作区和最近，三个分区都能独立收起；最近也包含工作区中的聊天。
- 会话总览变为可调宽的常驻面板，按聊天区宽度自适应，点原按钮收起。
- 侧栏入口可直接打开临时聊天，支持模型切换、附件和工具，关闭后清理会话记录。

### 体验优化

- 总览侧滑挤开聊天；右侧工作栏展开时自动收起，再次打开则悬浮常驻。
- 总览默认显示输出与来源，其他分区按内容出现，新子智能体逐个浮现。
- 分区按钮只在悬停、键盘聚焦或菜单和搜索展开时显示；空置顶区不再留下大块空白。
- 改善菜单、抽屉、折叠区域的进出动效，并支持减少动态效果设置。

### 问题修复

- 动画尚未结束时拖动总览，从当前宽度接管，不再突然跳宽。
- 临时聊天继承主会话当前工作目录；关闭时等待正在运行的任务和子智能体结束清理，失败后可以重试。
- 修复侧栏分区未生效、总览瞬间闪现以及选中文字后出现重复工具栏的问题。

<a id="en-160"></a>

## English

### New features

- Organizes the sidebar into independently collapsible Pinned, Workspaces and Recent sections; Recent also includes workspace chats.
- Adds a resident, resizable conversation overview with a responsive default width. Click its button again to close it.
- Opens temporary sidebar chats directly from the sidebar entry, with model selection, attachments and tools, and clears their records on close.

### Improvements

- Slides the overview in beside the chat. Opening the right workspace closes it; reopening keeps it floating.
- Shows outputs and sources by default, reveals other sections as content arrives, and introduces agents one by one.
- Shows section actions on hover, keyboard focus or while menus and search are open, and removes the large empty Pinned placeholder.
- Smooths menus, drawers and collapsible areas while respecting reduced-motion settings.

### Bug fixes

- Takes over resizing from the currently visible width during an overview animation, preventing a sudden jump.
- Inherits the main chat's current working directory in temporary chats, drains running work and child agents on close, and allows failed cleanup to be retried.
- Fixes missing sidebar sections, abrupt overview appearance and duplicate toolbars for selected text.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.6.0/oh-my-dsh-0.2.2-rc.3.omd.1.6.0.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.6.0/SHA256SUMS)

---

# Oh My DSH 1.5.3 · DSH 0.2.2-rc.3

[中文](#zh-153) · [English](#en-153)

<a id="zh-153"></a>

## 中文

### 问题修复

- 后台命令完成后，正在进行的对话会在下一步收到结果提醒；空闲会话会自动继续。
- 读取结果、重置 Python 或切换预设后清理过时提醒，停止后不再被迟到通知自动唤醒。
- 后台图片、文件、MCP 附加信息和 Python 意外退出及时通知会话，自主任务达到检查上限后仍会报告结果。

<a id="en-153"></a>

## English

### Bug fixes

- Delivers background command completion at the next step of active work, and resumes idle chats when a result arrives.
- Withdraws obsolete notices after reading results, resetting Python or switching presets, and prevents late notifications from restarting stopped work.
- Delivers background images, files, additional MCP context and unexpected Python exits promptly, and reports final check results when autonomous work reaches its round limit.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.3/oh-my-dsh-0.2.2-rc.3.omd.1.5.3.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.3/SHA256SUMS)

---

# Oh My DSH 1.5.2 · DSH 0.2.2-rc.3

[中文](#zh-152) · [English](#en-152)

<a id="zh-152"></a>

## 中文

### 问题修复

- Windows 上自动找到 Git Bash，包括只有 Git cmd 目录在 PATH 中的安装和 Git Bash 插件配置的路径。
- 缺少 shell 时仍可运行 Python；后台命令会给出配置提示，自主任务的 shell 验收也会正确报告缺失。
- 避免将 WSL 启动器用作本机 Python 的 shell。

<a id="en-152"></a>

## English

### Bug fixes

- Automatically finds Git Bash on Windows, including installations with only Git cmd on PATH and paths configured by the Git Bash plugin.
- Keeps Python usable when no shell is available; background commands provide setup guidance and autonomous shell checks report the missing dependency.
- Avoids selecting a WSL launcher as the shell for native Python.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[安装包 / Package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.2/oh-my-dsh-0.2.2-rc.3.omd.1.5.2.tgz) · [使用说明 / Guide](https://github.com/gulagala001/oh-my-dsh/blob/main/README.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.2/SHA256SUMS)

---

# Oh My DSH 1.5.1 · DSH 0.2.2-rc.3

[中文](#zh-151) · [English](#en-151)

<a id="zh-151"></a>

## 中文

### 问题修复

- Unharnessed 的图片、文件和 MCP 附件明确标注为工具输出，避免被误认为用户再次发送需求。
- 后台异步输出和 MCP 附加附件沿用相同来源说明；实验预设默认关闭。

<a id="en-151"></a>

## English

### Bug fixes

- Labels Unharnessed images, files and MCP attachments as tool output so they can be distinguished from repeated human requests.
- Applies the same provenance to background output and additional MCP attachments. The experimental preset remains off by default.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.1/oh-my-dsh-0.2.2-rc.3.omd.1.5.1.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.1/SHA256SUMS)

---

# Oh My DSH 1.5.0 · DSH 0.2.2-rc.3

[中文](#zh-150) · [English](#en-150)

<a id="zh-150"></a>

## 中文

### 新增功能

- 新增默认关闭的 Unharnessed 实验预设。在「设置 → Oh My DSH → 实验预设」开启后，新建会话即可使用持久 Python、MCP、附件和后台命令。

### 体验优化

- 工具说明随当前执行模式和权限调整，减少重复或不适用的提示；保留安全边界和委派授权要求。

### 问题修复

- 修复后台预处理误调用工具后的重复失败，并减少用户原文引用抄写错误造成的摘要失败；失败时仍保留原文。
- 修正安装目录、历史回查和 Python 工具调用说明，避免指向不可用接口或错误修改位置。

<a id="en-150"></a>

## English

### New features

- Adds the optional Unharnessed preset, off by default. Enable it in Settings > Oh My DSH > Experimental presets, then start a new chat with persistent Python, MCP, attachments and background commands.

### Improvements

- Adapts tool guidance to the active execution mode and permissions, reducing repeated or inapplicable instructions while preserving safety and delegation requirements.

### Bug fixes

- Fixes repeated preparation failures after unintended tool calls and avoids transcription errors in user-source quotations; failed preparation still preserves originals.
- Corrects guidance for installed paths, history lookup and Python tool calls to avoid unavailable interfaces and incorrect editing locations.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.0/oh-my-dsh-0.2.2-rc.3.omd.1.5.0.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.5.0/SHA256SUMS)

---

# Oh My DSH 1.4.0 · DSH 0.2.2-rc.3

[中文](#zh-140) · [English](#en-140)

<a id="zh-140"></a>

## 中文

### 新增功能

- 新增浏览器优先级设置，可优先使用内置浏览器，或复用你已允许使用的匹配标签。

### 问题修复

- 运行中始终保留可用的停止入口，设置回执丢失时先核对已保存内容。
- 分支子会话保留继承的提示词风格与人设，普通子任务的工具目录保持一致。
- 修复临时聊天草稿、标签关闭反馈及工作流状态显示，并显示 Dream 的完成或失败结果。

<a id="en-140"></a>

## English

### New features

- Adds browser priority settings for built-in pages or matching tabs you have authorized for reuse.

### Bug fixes

- Keeps a stop action available during execution and checks saved settings when a response is lost.
- Forked subagents retain inherited prompt styles and personalities, and delegated tool catalogs stay consistent.
- Fixes temporary-chat drafts, tab-close feedback and workflow status, and shows Dream completion or failure results.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.4.0/oh-my-dsh-0.2.2-rc.3.omd.1.4.0.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.4.0/SHA256SUMS)

---

# Oh My DSH 1.3.24 · DSH 0.2.2-rc.3

[中文](#zh-1324) · [English](#en-1324)

<a id="zh-1324"></a>

## 中文

### 问题修复

- 修复 Chrome／Edge 连接器在页面持续更新但视口不变时反复截图失败。
- 更新插件后，在浏览器的扩展管理页重新加载 OpenCU Connector，无需卸载或重新配对。

<a id="en-1324"></a>

## English

### Bug fixes

- Fixes repeated Chrome and Edge Connector screenshot failures when the page keeps updating without changing the viewport.
- After upgrading, reload OpenCU Connector on the browser’s extensions page without removing it or pairing again.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.24/oh-my-dsh-0.2.2-rc.3.omd.1.3.24.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.24/SHA256SUMS)

---

# Oh My DSH 1.3.23 · DSH 0.2.2-rc.3

[中文](#zh-1323) · [English](#en-1323)

<a id="zh-1323"></a>

## 中文

### 问题修复

- 历史离线浏览器页面不再阻塞新会话操作电脑和浏览器，无需先到设置中逐个清理。
- 修复同一个离线页面重复显示输入释放错误，以及重启后仍选中旧页面的问题。

<a id="en-1323"></a>

## English

### Bug fixes

- Offline pages from earlier sessions no longer block computer and browser control in a new chat or require manual cleanup in settings.
- Fixes duplicate input-release errors for the same offline page and stale page selection after restart.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.23/oh-my-dsh-0.2.2-rc.3.omd.1.3.23.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.23/SHA256SUMS)

---

# Oh My DSH 1.3.22 · DSH 0.2.2-rc.3

[中文](#zh-1322) · [English](#en-1322)

<a id="zh-1322"></a>

## 中文

### 问题修复

- 确认撤回时自动停止当前会话。临时浏览器文件不再阻止撤回，已有撤回记录也适用。
- 文件冲突、备份缺失或文件被占用时保留相关文件，对话仍可撤回；撤销和中断恢复同样可继续。
- 附件暂时不可用时先回填文字，保留附件重试入口。

<a id="en-1322"></a>

## English

### Bug fixes

- Confirming a rewind automatically stops the current conversation. Temporary browser files no longer block rewind, including existing records.
- File conflicts, missing backups and busy files leave affected files in place while the conversation rewinds. Undo and interrupted recovery can continue too.
- When attachments are unavailable, restores the text and keeps an option to retry the attachments.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.22/oh-my-dsh-0.2.2-rc.3.omd.1.3.22.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.22/SHA256SUMS)

---

# Oh My DSH 1.3.21 · DSH 0.2.2-rc.3

[中文](#zh-1321) · [English](#en-1321)

<a id="zh-1321"></a>

## 中文

### 问题修复

- 恢复底部用量弹层的控制台入口、上下文整理和 Dream 状态，以及工作流阶段入口。
- 修复用量趋势提示无法显示的问题；弹层可随窗口变化调整位置。

<a id="en-1321"></a>

## English

### Bug fixes

- Restores console links in usage popovers, context and Dream status controls, and the workflow stage entry.
- Fixes missing usage-chart tooltips and keeps popovers within the window when resized.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.21/oh-my-dsh-0.2.2-rc.3.omd.1.3.21.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.21/SHA256SUMS)

---

# Oh My DSH 1.3.20 · DSH 0.2.2-rc.3

[中文](#zh-1320) · [English](#en-1320)

<a id="zh-1320"></a>

## 中文

### 问题修复

- 从桌面插件管理器启用随 DSH 提供的插件时，可以完成启动预检，包括 DeepSeek 会话导入。

<a id="en-1320"></a>

## English

### Bug fixes

- Desktop startup checks now work when enabling plugins shipped with DSH, including DeepSeek chat import.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.20/oh-my-dsh-0.2.2-rc.3.omd.1.3.20.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.20/SHA256SUMS)

---

# Oh My DSH 1.3.19 · DSH 0.2.2-rc.3

[中文](#zh-1319) · [English](#en-1319)

<a id="zh-1319"></a>

## 中文

### 问题修复

- 修复 Codex 桌面布局中新会话和导入按钮的位置。

### 其他变更

- 适配 DSH 0.2.2-rc.3。

<a id="en-1319"></a>

## English

### Bug fixes

- Keeps the new chat and import buttons together in the Codex desktop layout.

### Other changes

- Adds support for DSH 0.2.2-rc.3.

## 安装 / Installation

DSH **0.2.2-rc.3** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.19/oh-my-dsh-0.2.2-rc.3.omd.1.3.19.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.3.omd.1.3.19/SHA256SUMS)

---

# Oh My DSH 1.3.18 · DSH 0.2.2-rc.2

[中文](#zh-1318) · [English](#en-1318)

<a id="zh-1318"></a>

## 中文

### 问题修复

- 切换上下文后端时可以等待维护完成。临时聊天过期后可用原草稿重新开始，Dream 成功重试后清除旧错误。内置撤回、应用授权与工作流续跑也已更新。

<a id="en-1318"></a>

## English

### Bug fixes

- Context switches wait for maintenance. Expired temporary chats retain your draft, and successful Dream retries clear earlier errors. Includes fixes for rewind, app approvals and workflow resume.

## 安装 / Installation

DSH **0.2.2-rc.2** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.18/oh-my-dsh-0.2.2-rc.2.omd.1.3.18.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.18/SHA256SUMS)

---

# Oh My DSH 1.3.17 · DSH 0.2.2-rc.2

[中文](#zh-1317) · [English](#en-1317)

<a id="zh-1317"></a>

## 中文

### 体验优化

- 首次安装沿用 DSH 的主题、标识和窗口标题，升级时保留已保存的外观选择。
- DeepSeek 网页聊天位于侧栏「插件」上方，随侧栏展开和收起。

<a id="en-1317"></a>

## English

### Improvements

- New installations use the DSH theme, logo and window title. Upgrades keep your saved appearance choices.
- Open DeepSeek Web Chat from the sidebar row above Plugins.

## 安装 / Installation

DSH **0.2.2-rc.2** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.17/oh-my-dsh-0.2.2-rc.2.omd.1.3.17.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.17/SHA256SUMS)

---

# Oh My DSH 1.3.16 · DSH 0.2.2-rc.2

[中文](#zh-1316) · [English](#en-1316)

<a id="zh-1316"></a>

## 中文

### 问题修复

- 内置网页聊天现在显示已安装的组件版本。

<a id="en-1316"></a>

## English

### Bug fixes

- The built-in Web Chat now reports its installed version.

## 安装 / Installation

DSH **0.2.2-rc.2** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.16/oh-my-dsh-0.2.2-rc.2.omd.1.3.16.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.16/SHA256SUMS)

---

# Oh My DSH 1.3.15 · DSH 0.2.2-rc.2

[中文](#zh-1315) · [English](#en-1315)

<a id="zh-1315"></a>

## 中文

### 问题修复

- 未分组行可以直接新建独立会话。模型与思考强度使用同一入口，点击强度名称即可展开智能体团队协作。
- 侧栏、主题和自定义品牌会跟随外观设置。网页聊天按钮随侧栏一起展开和收起。

<a id="en-1315"></a>

## English

### Bug fixes

- Create a standalone chat from the Ungrouped row. Open the reasoning level in the model picker to change Agent Teams.
- Sidebar layouts and custom branding follow appearance settings. The web chat button expands and collapses with the sidebar.

## 安装 / Installation

DSH **0.2.2-rc.2** · Node.js **24.9.0+**

[固定安装包 / Install package](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.15/oh-my-dsh-0.2.2-rc.2.omd.1.3.15.tgz) · [安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.2.omd.1.3.15/SHA256SUMS)

---

# Oh My DSH 1.3.14 · DSH 0.2.2-rc.2

[中文](#zh-1314) · [English](#en-1314)

<a id="zh-1314"></a>

## 中文

### 问题修复

- 创建独立聊天目录时意外退出，重启会接回该聊天自己的目录。同名的已有目录和符号链接会保留，已被替换的目录不会接管。
- Dream 重试会合并同一目标；切换上下文后端或压缩模式会取消旧操作。更新、索引和任务提醒会显示实际进度，取消后可以重新操作。

<a id="en-1314"></a>

## English

### Bug fixes

- Recover the same chat directory after an interrupted creation. Existing directories and symlinks keep their contents, and a replaced directory stays under its original owner’s control.
- Dream retries share one job per target. Switching context or compression cancels obsolete actions. Updates, indexing and task reminders reflect progress and allow retries after cancellation.

已撤回。 / Withdrawn.

---

# Oh My DSH 1.3.13 · DSH 0.2.2-rc.1

[中文](#zh-1313) · [English](#en-1313)

<a id="zh-1313"></a>

## 中文

### 问题修复

- 修复自动压缩恢复后仍显示“整理异常”的问题，已有会话的过期错误会自动清除。
- 输入预算不足时显示等待状态，避免反复重试和重复通知；调整预算、模型或上下文后可继续压缩。

<a id="en-1313"></a>

## English

### Bug Fixes

- Clear stale “organization error” indicators after automatic compaction recovers, including errors saved in existing conversations.
- Wait when the input budget is insufficient instead of repeating requests and notifications. Compaction can resume after the budget, model or context changes.

## 安装 / Installation

适用于 **DSH 0.2.2-rc.1**、Node.js **24.9.0+**。等当前任务结束后，按宿主提示重载。

Requires **DSH 0.2.2-rc.1** and Node.js **24.9.0+**. Finish active tasks, then reload when prompted.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.13](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.13/oh-my-dsh-0.2.2-rc.1.omd.1.3.13.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.13/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.12 · DSH 0.2.2-rc.1

[中文](#zh-1312) · [English](#en-1312)

<a id="zh-1312"></a>

## 中文

### 问题修复

- 修复外观设置里展开配色、字体等选项后，设置页无法滚动到底部的问题。

<a id="en-1312"></a>

## English

### Bug Fixes

- Fix the settings page not scrolling to the bottom after expanding color, font and other options in Appearance.

## 安装 / Installation

适用于 **DSH 0.2.2-rc.1**、Node.js **24.9.0+**。等当前任务结束后，按宿主提示重载。

Requires **DSH 0.2.2-rc.1** and Node.js **24.9.0+**. Finish active tasks, then reload when prompted.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.12](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.12/oh-my-dsh-0.2.2-rc.1.omd.1.3.12.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.12/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.11 · DSH 0.2.2-rc.1

[中文](#zh-1311) · [English](#en-1311)

<a id="zh-1311"></a>

## 中文

### 问题修复

- 内置 DSH Undo 0.1.11，修复上下文压缩或提示替换后撤回确认不可用的问题。
- 撤回按当前上下文位置完整选择区间，避免遗漏被替换后的节点或残留消息；撤销及中断恢复同步修复，保留早期对话、原生日志和文件保护。

<a id="en-1311"></a>

## English

### Bug Fixes

- Bundle DSH Undo 0.1.11 to fix unavailable rewind confirmation after context compaction or prompt replacement.
- Select complete rewind ranges by current context position, avoiding omitted replacement nodes or leftover messages. Undo and interrupted-operation recovery use the same fix while retaining earlier conversation, the native log and file safeguards.

## 安装 / Installation

适用于 **DSH 0.2.2-rc.1**、Node.js **24.9.0+**。等当前任务结束后，按宿主提示重载。

Requires **DSH 0.2.2-rc.1** and Node.js **24.9.0+**. Finish active tasks, then reload when prompted.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.11](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.11/oh-my-dsh-0.2.2-rc.1.omd.1.3.11.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.11/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.10 · DSH 0.2.2-rc.1

[中文](#zh-1310) · [English](#en-1310)

<a id="zh-1310"></a>

## 中文

### 问题修复

- 内置 DSH Undo 0.1.10，修复撤回后残留“已完成分析／运行状态已注入”的问题；撤回包含当前输入的前置状态，旧撤回记录同步清理显示范围，并保留较早输入及完整撤销恢复。
- 修复退出时在原生会话写入句柄关闭后仍移除运行时提示的问题。整宿主退出不再发起新的清理事务；热停用在会话所有者保护下完成清理，再释放插件资源。
- 热停用等待已进入的模型请求、请求前处理及自动压缩自然完成，不强行取消当前任务；停用后原生请求不再携带旧的运行时提示。
- 修复提示已从内存移除时跳过残留事务恢复的问题；沿用原操作 ID 核对原生日志，保留原始消息和任务，未确认持久化时保留事务。

<a id="en-1310"></a>

## English

### Bug Fixes

- Bundle DSH Undo 0.1.10 to remove “analysis complete / runtime state injected” residue after rewind. Include each input’s prologue, correct the display range of existing rewinds, and preserve earlier inputs and full undo restoration.
- Fix runtime-hint removal after the native session write handle has closed. Whole-host shutdown starts no new cleanup transaction; hot unload retires hints under the session owner before releasing plugin resources.
- Wait for admitted model requests, request preparation and Auto Compact to finish naturally during hot unload, without cancelling active work. Subsequent native requests no longer carry the retired runtime hints.
- Recover retained transactions even when their runtime hints have already disappeared from memory. Reconcile original operation IDs against the native log, preserve original messages and tasks, and retain the transaction when persistence is unconfirmed.

## 安装 / Installation

适用于 **DSH 0.2.2-rc.1**、Node.js **24.9.0+**。等当前任务结束后，按宿主提示重载。

Requires **DSH 0.2.2-rc.1** and Node.js **24.9.0+**. Finish active tasks, then reload when prompted.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.10](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.10/oh-my-dsh-0.2.2-rc.1.omd.1.3.10.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.10/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.9 · DSH 0.2.2-rc.1

[中文](#zh-139) · [English](#en-139)

<a id="zh-139"></a>

## 中文

### 问题修复

- 同步可选 OMAA 0.17.10 的版本目录与中英文组件文档，修复发行后的来源清单校验失败。

<a id="en-139"></a>

## English

### Bug Fixes

- Synchronize the optional OMAA 0.17.10 version catalog and bilingual component documentation, fixing the post-release source inventory check.

## 安装 / Installation

精确宿主为 **DSH 0.2.2-rc.1**，Node.js **24.9.0+**。在 **插件 → 添加插件** 使用固定包，保留现有 profile、配置与会话，按宿主提示完整重启。

Targets exactly **DSH 0.2.2-rc.1**, with Node.js **24.9.0+**. Add the fixed package in **Plugins → Add plugin**, retain the existing profile, settings and conversations, and fully restart when requested.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.9](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.9/oh-my-dsh-0.2.2-rc.1.omd.1.3.9.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.9/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.8 · DSH 0.2.2-rc.1

[中文](#zh-138) · [English](#en-138)

<a id="zh-138"></a>

## 中文

### 问题修复

- 用户要求变化后，中枢正在生成或等待应用的旧压缩方案会失效，保留原始资料并按新要求重新判断。
- 主回合中断或分叉不再把仍在执行的后台工作流误标为已中断；工作流与子任务状态以各自结束回执为准。
- 续传流内失败与断流进入冷却，保留父响应与取消语义；修复多行 SSE 终态识别。
- MCP 管理页跟随真实连接状态；旧连接释放失败时保留记录与重试入口，防止重复启动。内置 Response ID Reuse 0.1.7 与 DSH Extensions 0.1.5。

<a id="en-138"></a>

## English

### Bug Fixes

- Invalidate pending and in-flight coordinator compaction decisions when user requirements change, retaining source material for a fresh decision.
- Keep background workflow status independent of interruption or forking of its initiating turn. Workflow and member outcomes follow their own settlement receipts.
- Cool down continuation after in-stream failure or unexpected EOF, retaining parent responses and cancellation behavior; correctly recognize multiline SSE terminal events.
- Reflect actual MCP connection state and retain failed cleanup for retry before starting a replacement. Bundle Response ID Reuse 0.1.7 and DSH Extensions 0.1.5.

## 安装 / Installation

精确宿主为 **DSH 0.2.2-rc.1**，Node.js **24.9.0+**。在 **插件 → 添加插件** 使用固定包，保留现有 profile、配置与会话，按宿主提示完整重启。

Targets exactly **DSH 0.2.2-rc.1**, with Node.js **24.9.0+**. Add the fixed package in **Plugins → Add plugin**, retain the existing profile, settings and conversations, and fully restart when requested.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.8](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.8/oh-my-dsh-0.2.2-rc.1.omd.1.3.8.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.8/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.7 · DSH 0.2.2-rc.1

[中文](#zh-137) · [English](#en-137)

<a id="zh-137"></a>

## 中文

### 问题修复

- 修复 macOS Electron 原生窗口的辅助功能语义树初始化，使按钮与标签可以后台点击；保留目标身份核验、取消和历史释放义务隔离。
- 统一电脑操作的坐标参数与 Retina 截图换算，修复多窗口精确绑定，并明确显示未确认输入回执和 REPL 重复声明提示。
- 修复 BTW 发送、停止、历史及关闭按钮的悬停提示错位；修复内置旁聊服务被宿主生命周期卸载导致发送 404 的问题。
- 同步 OpenCU 2.2.11 与 DSH BTW 0.1.8。

<a id="en-137"></a>

## English

### Bug Fixes

- Fix accessibility initialization for native macOS Electron windows so buttons and tabs support background clicks, retaining target identity, cancellation and isolation of historical release obligations.
- Unify computer-use coordinate arguments and Retina screenshot mapping, fix exact multi-window binding, and expose unconfirmed input receipts and actionable REPL redeclaration errors.
- Fix BTW action tooltip positioning and an embedded side-chat lifecycle error that unloaded its service and caused HTTP 404 on send.
- Update bundled OpenCU to 2.2.11 and DSH BTW to 0.1.8.

## 安装 / Installation

精确宿主为 **DSH 0.2.2-rc.1**，Node.js **24.9.0+**。在 **插件 → 添加插件** 中使用固定安装包，沿用现有 profile、设置与会话，按宿主提示完整重启。

Targets exactly **DSH 0.2.2-rc.1**, with Node.js **24.9.0+**. Add the fixed package in **Plugins → Add plugin**, keep the existing profile, settings and conversations, and fully restart when prompted.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.7](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.7/oh-my-dsh-0.2.2-rc.1.omd.1.3.7.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.7/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [宿主适配源码 / Host adapter sources](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.7/host-adapters.zip)

---

# Oh My DSH 1.3.6 · DSH 0.2.2-rc.1

[中文](#zh-0-2-2-rc-1-omd-1-3-6) · [English](#en-0-2-2-rc-1-omd-1-3-6)

<a id="zh-0-2-2-rc-1-omd-1-3-6"></a>

## 中文

### 问题修复

- 修复大型非 Git 工作区因 Rewind 备份阻塞而连续触发工具超时的问题。备份超出预算时记录缺口，任务查询和停止可以独立运行。
- 修复停止生成后仍等待工作区快照或命令超时的问题。PowerShell 和 Bash 请求终止后最多额外等待 1 秒，仍在停止的进程由原生任务注册表跟踪。

<a id="en-0-2-2-rc-1-omd-1-3-6"></a>

## English

### Bug fixes

- Fix cascading tool timeouts from Rewind backups in large non-Git workspaces. Slow backups record a gap while job inspection and cancellation remain available.
- Fix Stop waiting on workspace snapshots or a second command timeout. PowerShell and Bash wait up to one extra second after requesting termination, and the native job registry tracks processes still stopping.

## 安装 / Installation

| DSH | 固定安装包 / Fixed package | 校验 / Checksums |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.6](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.6/oh-my-dsh-0.2.2-rc.1.omd.1.3.6.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.6/SHA256SUMS) |

在 **插件 → 添加插件** 使用匹配的固定包。等当前任务结束后，按宿主提示重载。

Use the matching fixed package in **Plugins → Add plugin**. Finish active tasks, then reload when prompted.

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.5 · DSH 0.2.2-rc.1

[中文](#zh-0-2-2-rc-1-omd-1-3-5) · [English](#en-0-2-2-rc-1-omd-1-3-5)

<a id="zh-0-2-2-rc-1-omd-1-3-5"></a>

## 中文

### 体验优化与问题修复

- 修复右侧栏渲染崩溃及图片、文档预览入口，修正对话标签偏移；匹配桌面适配需要同步更新。原生普通分叉保留 OMD 归档、Dream、回查及 BC 选择的插件资料继承。
- 冷会话读取改用原生 Session Query，保留精确历史边界与分支继承记录；读取后释放观察句柄，取消与会话不存在的错误保持明确。读取历史不启动 Agent 或改写原始会话。
- 修复历史会话的撤回状态，并同步侧问与 OMAA 的冷读取适配。

### 其他变更

- 精确适配 DSH **0.2.2-rc.1**、Cordis **4.1.0** 与 Schemastery **3.19.0**，使用对应 SDK 与冻结依赖；Node.js 最低版本为 **24.9.0**。
- 保留已有配置、会话与插件数据；原宿主的历史固定发行继续保留。

<a id="en-0-2-2-rc-1-omd-1-3-5"></a>

## English

### Improvements and fixes

- Restore sidebar rendering and image/document previews, align conversation tabs, and synchronize the matching desktop adapter. Retain OMD archive, Dream, recall and BC choice inheritance for native independent forks.
- Read cold sessions through native Session Query with exact history boundaries and inherited events. Release observation leases after reads, preserve cancellation and not-found errors, and avoid activating Agents or rewriting stored conversations.
- Fix rewind status for persisted conversations and synchronize side-question and OMAA cold-read integration.

### Other changes

- Target exactly DSH **0.2.2-rc.1**, Cordis **4.1.0** and Schemastery **3.19.0**, with matching SDK packages and frozen dependencies; require Node.js **24.9.0** or later.
- Preserve settings, conversations and plugin data. Historical releases remain available for their original hosts.

## 安装 / Installation

| DSH | 固定安装包 / Fixed package | 校验 / Checksums |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.5](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.5/oh-my-dsh-0.2.2-rc.1.omd.1.3.5.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.5/SHA256SUMS) |

在 **插件 → 添加插件** 使用匹配的固定包。保留原 profile、配置与数据，安装后按宿主提示重载。

Use the matching fixed package in **Plugins → Add plugin**. Retain your profile, settings and data, then reload when requested.

完整桌面能力还需要同宿主的 OpenCU 适配；本版提供固定来源与逐字节核对的构建输入。

Full desktop functionality also requires the matching OpenCU host adapter; this release includes pinned sources and byte-verified build inputs.

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.4 · DSH 0.2.2-rc.1

[中文](#zh-0-2-2-rc-1-omd-1-3-4) · [English](#en-0-2-2-rc-1-omd-1-3-4)

<a id="zh-0-2-2-rc-1-omd-1-3-4"></a>

## 中文

### 体验优化与问题修复

- 修复桌面欢迎页启动认证：复用宿主已签发的 Cookie，并将后续请求严格限制在同一宿主来源。原生鉴权、退出与重启流程保持。
- 同步内置 OpenCU 2.2.9 与对应桌面构建适配。

### 其他变更

- 精确适配 DSH **0.2.2-rc.1**、Cordis **4.1.0** 与 Schemastery **3.19.0**，使用对应 SDK 与冻结依赖；Node.js 最低版本为 **24.9.0**。
- 保留已有配置、会话与插件数据；原宿主的历史固定发行继续保留。

<a id="en-0-2-2-rc-1-omd-1-3-4"></a>

## English

### Improvements and fixes

- Fix desktop welcome authentication by reusing the Host-issued cookie for requests restricted to that same origin. Preserve native authentication, shutdown and restart behavior.
- Synchronize bundled OpenCU 2.2.9 and its matching desktop adapter.

### Other changes

- Target exactly DSH **0.2.2-rc.1**, Cordis **4.1.0** and Schemastery **3.19.0**, with matching SDK packages and frozen dependencies; require Node.js **24.9.0** or later.
- Preserve settings, conversations and plugin data. Historical releases remain available for their original hosts.

## 安装 / Installation

| DSH | 固定安装包 / Fixed package | 校验 / Checksums |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.4](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.4/oh-my-dsh-0.2.2-rc.1.omd.1.3.4.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.4/SHA256SUMS) |

在 **插件 → 添加插件** 使用匹配的固定包。保留原 profile、配置与数据，安装后按宿主提示重载。

Use the matching fixed package in **Plugins → Add plugin**. Retain your profile, settings and data, then reload when requested.

完整桌面能力还需要同宿主的 OpenCU 适配；本版提供固定来源与逐字节核对的构建输入。

Full desktop functionality also requires the matching OpenCU host adapter; this release includes pinned sources and byte-verified build inputs.

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# Oh My DSH 1.3.3 · DSH 0.2.2-rc.1

[中文](#zh-0-2-2-rc-1-omd-1-3-3) · [English](#en-0-2-2-rc-1-omd-1-3-3)

<a id="zh-0-2-2-rc-1-omd-1-3-3"></a>

## 中文

### 体验优化与问题修复

- 沿用原生工具执行、配置与生命周期，保留上下文、Dream、任务、工作流与独立组件共装；纳入权限继承、Claude Desktop 焦点框及后续组件修复。
- npm 插件更新复用 DSH 原生事务与回滚，OMD 在移除旧版前完成预检；固定发行附件仍保持校验后更新。
- 网页读取改用原生共享连接池；修复 PTC 预设加载和 OPS 按需工具进入下一模型步的时序，保留 Native／PTC 工具与独立插件协作。

### 其他变更

- 精确适配 DSH **0.2.2-rc.1**、Cordis **4.1.0** 与 Schemastery **3.19.0**，使用对应 SDK 与冻结依赖；Node.js 最低版本为 **24.9.0**。
- 保留已有配置、会话与插件数据；原宿主的历史固定发行继续保留。

<a id="en-0-2-2-rc-1-omd-1-3-3"></a>

## English

### Improvements and fixes

- Reuse native tool execution, configuration and lifecycle while retaining context, Dream, tasks, workflows and component coexistence. Include permission inheritance, Claude Desktop focus styling and component fixes.
- Registry plugin updates use native DSH transactions and rollback, with OMD preflight before removing the installed version. Fixed release assets retain verified updates.
- Web fetching uses the native shared connection pool. Fix PTC preset loading and OPS tool publication before the next step’s admission snapshot, preserving Native/PTC operation and independent plugins.

### Other changes

- Target exactly DSH **0.2.2-rc.1**, Cordis **4.1.0** and Schemastery **3.19.0**, with matching SDK packages and frozen dependencies; require Node.js **24.9.0** or later.
- Preserve settings, conversations and plugin data. Historical releases remain available for their original hosts.

## 安装 / Installation

| DSH | 固定安装包 / Fixed package | 校验 / Checksums |
| --- | --- | --- |
| 0.2.2-rc.1 | [Oh My DSH 1.3.3](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.3/oh-my-dsh-0.2.2-rc.1.omd.1.3.3.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.2-rc.1.omd.1.3.3/SHA256SUMS) |

在 **插件 → 添加插件** 使用匹配的固定包。保留原 profile、配置与数据，安装后按宿主提示重载。

Use the matching fixed package in **Plugins → Add plugin**. Retain your profile, settings and data, then reload when requested.

完整桌面能力还需要同宿主的 OpenCU 适配；本版提供固定来源与逐字节核对的构建输入。

Full desktop functionality also requires the matching OpenCU host adapter; this release includes pinned sources and byte-verified build inputs.

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

## 未发布 · DSH 0.2.2-alpha.3

[中文](#alpha3-zh) | [English](#alpha3-en)

<a id="alpha3-zh"></a>

### 中文

- 增加 DSH 0.2.2-alpha.3 专用构建，精确对齐 SDK、Cordis 与依赖锁；保留当前主线功能和修复。此候选尚未发布，既有安装入口保持不变。

<a id="alpha3-en"></a>

### English

- Add a dedicated DSH 0.2.2-alpha.3 build with exact SDK, Cordis and dependency locks, retaining current features and fixes. This candidate is unpublished; existing installation links remain unchanged.

## 未发布 · 宿主接口兼容

[中文](#host-compat-zh) | [English](#host-compat-en)

<a id="host-compat-zh"></a>

### 中文

- 复用宿主原生配置更新和上传清理，收缩 Loader 兼容补丁；同步内置组件的接口修复。

<a id="host-compat-en"></a>

### English

- Reuse native configuration updates and upload cleanup, narrow Loader compatibility handling, and synchronize component fixes.

# OMD 1.3.2 · DSH 0.2.1-rc.5

[中文](#zh-132) | [English](#en-132)

<a id="zh-132"></a>

## 中文

### 问题修复

- 在 Chrome / Edge 连接管理中可按目标重试释放输入，或在确认离线目标已永久关闭后清除其占用。
- 修复内置 OpenCU 的页面输入、截图、权限提示和预览恢复，改善慢导航和跨站重定向后的结果确认。
- 减少流式回复时 Claude Desktop 主题重复扫描聊天内容的开销，并跳过隐藏浏览器标签的无效绘制。
- 修复推荐插件下载失败后的恢复，以及冷启动时预设插件的安装。

<a id="en-132"></a>

## English

### Bug Fixes

- Retry input release for an individual target in Chrome / Edge connection settings, or clear its claim after confirming that an offline target is permanently closed.
- Fix page input, screenshots, permission notices and preview recovery in bundled OpenCU. Navigation receipts now account for slow loads and cross-site redirects.
- Reduce repeated transcript scans in the Claude Desktop theme during streaming replies and skip unnecessary rendering in hidden browser tabs.
- Recover failed recommended-plugin downloads and fix preset plugin installation on cold startup.

## 安装 / Installation

精确宿主为 **DSH 0.2.1-rc.5**。在 **插件 → 添加插件** 中使用下方固定包，保留原有 profile、设置与会话。

The exact host is **DSH 0.2.1-rc.5**. Use the fixed package in **Plugins → Add plugin**, retaining existing profiles, settings and conversations.

**终端、搜索与 Office 助手的桌面运行时修复需要同时用本版 `host-adapters.zip` 重建并重新封装匹配宿主，完成签名检查后完整重启；仅升级插件不会修复旧应用内的文件权限。**

**The desktop runtime fixes for terminal, search and Office helpers also require rebuilding and repacking the matching host with this release’s `host-adapters.zip`, verifying its signatures and fully restarting it. Updating only the plugin does not repair permissions inside an older app.**

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.5 | [OMD 1.3.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.2/oh-my-dsh-0.2.1-rc.5.omd.1.3.2.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.2/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [宿主适配源码 / Host adapter sources](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.2/host-adapters.zip)

---

# OMD 1.3.1 · DSH 0.2.1-rc.5

[中文](#zh-131) | [English](#en-131)

<a id="zh-131"></a>

## 中文

### 问题修复

- 修复 macOS 打开终端时可能导致宿主退出的问题：会话迁移与内置 Workflow 保留原本的延迟导入，避免提前加载 Windows 专用原生模块。
- 集成 DSH Workflow 0.1.7 与 OpenCU 2.2.7；匹配的桌面宿主适配隔离原生符号，并修复终端、搜索和 Office 助手在重打包后丢失执行权限的同类问题。
- 终端助手路径与启动失败经过显式检查，宿主打包验证实际终端收发、缩放、退出及原生错误返回。

<a id="en-131"></a>

## English

### Bug Fixes

- Fix a macOS terminal-opening crash by preserving lazy imports in session migration and bundled Workflow, avoiding premature loading of Windows-only native modules.
- Include DSH Workflow 0.1.7 and OpenCU 2.2.7. Matching desktop adapters isolate native symbols and restore terminal, search and Office helper executable permissions after repacking.
- Validate terminal helper paths and startup failures, and check real terminal input, output, resize, exit and native error handling during host packaging.

## 安装 / Installation

精确宿主为 **DSH 0.2.1-rc.5**。在 **插件 → 添加插件** 中使用下方固定包，保留原有 profile、设置与会话。

The exact host is **DSH 0.2.1-rc.5**. Use the fixed package in **Plugins → Add plugin**, retaining existing profiles, settings and conversations.

**终端、搜索与 Office 助手的桌面运行时修复需要同时用本版 `host-adapters.zip` 重建并重新封装匹配宿主，完成签名检查后完整重启；仅升级插件不会修复旧应用内的文件权限。**

**The desktop runtime fixes for terminal, search and Office helpers also require rebuilding and repacking the matching host with this release’s `host-adapters.zip`, verifying its signatures and fully restarting it. Updating only the plugin does not repair permissions inside an older app.**

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.5 | [OMD 1.3.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.1/oh-my-dsh-0.2.1-rc.5.omd.1.3.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.1/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [宿主适配源码 / Host adapter sources](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.1/host-adapters.zip)

---

# OMD 1.3.0 · DSH 0.2.1-rc.5

[中文](#zh-130) | [English](#en-130)

<a id="zh-130"></a>

## 中文

### 新增功能

- 新增“精算（英文版）”内置人格，完整保留 Actuary 的身份、语言风格、沟通方式和回答呈现，仅调整预设显示名称。

### 问题修复

- 集成 OpenCU 2.2.6，修复复制失败却显示成功，以及不适用于 DSH 的 ChatGPT 焦点提示。
- 统一链接、新标签页、下载、文件打开、文件内容复制和本地图片读取的 DSH 适配，保留发起会话，正确处理取消、准备失败及真实操作错误。
- 补齐文件预览下载动作，清理不可用的云端菜单与宿主文案。

<a id="en-130"></a>

## English

### New Features

- Add the built-in Economical (English) preset, preserving Actuary’s identity, language style, communication and answer-presentation content with only the preset display name changed.

### Bug Fixes

- Include OpenCU 2.2.6, fixing false copy success and the ChatGPT focus instruction that does not apply to DSH.
- Align links, new tabs, downloads, file opening, file-content copying and local image reads with DSH, retaining the originating conversation and handling cancellation, failed preparation and real action errors.
- Restore file-preview downloads and remove unavailable cloud menus and inappropriate host wording.

## 安装 / Installation

精确宿主为 **DSH 0.2.1-rc.5**。在 **插件 → 添加插件** 中使用下方固定包，保留现有 profile、设置与会话；任务结束后按宿主提示重新加载。

The exact host is **DSH 0.2.1-rc.5**. Use the fixed package in **Plugins → Add plugin**, retaining profiles, settings and conversations; reload after active tasks finish if requested.

完整内置浏览器、桌面文件操作与电脑操作界面需要匹配的桌面宿主适配。已使用匹配适配的安装可直接升级插件；其余安装按安装指南使用 `host-adapters.zip` 构建宿主。

The embedded browser, desktop file actions and full computer-use interface require the matching desktop host adapter. Installations already using that adapter can update the plugin directly; otherwise follow the installation guide and build the host with `host-adapters.zip`.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.5 | [OMD 1.3.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.0/oh-my-dsh-0.2.1-rc.5.omd.1.3.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.0/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [宿主适配源码 / Host adapter sources](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.3.0/host-adapters.zip)

---

# OMD 1.2.3 · DSH 0.2.1-rc.5

[中文](#zh-123) | [English](#en-123)

<a id="zh-123"></a>

## 中文

### 问题修复

- 集成 OpenCU 2.2.5，修复目标发现、初始化及原生只读查询的取消与故障隔离，并保留停止来源和输入释放明细。
- 改进上下文预处理的摘要与用户决定校验：明确失败字段、长度及原话引用问题，并将具体原因传给重试；保留原始材料与原有恢复机制。
- 修复取消错误首行显示为对象或重复笼统错误的问题，保留调用已经产生的有效输出。
- 同步匹配桌面宿主的 Office 生命周期、停止期间注册及欢迎页认证 Cookie 衔接修复。

<a id="en-123"></a>

## English

### Bug Fixes

- Include OpenCU 2.2.5 with cancellable discovery and initialization, isolated native read failures, and retained stop-source and input-release details.
- Improve context-preparation validation with precise field, length and source-quotation errors and pass those details to retries, preserving original material and recovery behavior.
- Fix cancellation messages that showed an object or repeated generic errors, while retaining useful output already produced by the call.
- Include matching desktop-host fixes for Office lifetime, registration during shutdown and authenticated Host cookie reuse by the welcome page.

## 安装 / Installation

精确宿主为 **DSH 0.2.1-rc.5**。在 **插件 → 添加插件** 中使用下方固定包，保留现有 profile、设置与会话；任务结束后按宿主提示重新加载。

The exact host is **DSH 0.2.1-rc.5**. Use the fixed package in **Plugins → Add plugin**, retaining profiles, settings and conversations; reload after active tasks finish if requested.

桌面启动认证、Office 生命周期及完整电脑操作增强需要使用本版 `host-adapters.zip` 重建匹配的桌面宿主后完整重启。

Desktop startup authentication, Office lifecycle and full computer-use enhancements require rebuilding the matching desktop host with this release’s `host-adapters.zip`, then restarting fully.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.5 | [OMD 1.2.3](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.2.3/oh-my-dsh-0.2.1-rc.5.omd.1.2.3.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.2.3/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [宿主适配源码 / Host adapter sources](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.2.3/host-adapters.zip)

---

# OMD 1.2.2 · DSH 0.2.1-rc.5

[中文](#zh-122) | [English](#en-122)

<a id="zh-122"></a>

## 中文

### 问题修复

- 适配新版思考正文的原文／展示文本契约，保留流式预览、连续思考合并与第三方翻译扩展。
- 同步 OpenCU 批注显示修复；图片、网页、文档和文字批注在发送、排队及插话时使用原生展示规则。

### 其他变更

- 现有 `context_view` 新增 DOCX、PDF 文本层、CSV／TSV 和 XLSX 读取；PTC 原文回查精简重复展示，保留工具参数和程序返回值。
- 精确适配 DSH **0.2.1-rc.5**，同步匹配的 SDK、构建输入和完整依赖锁。每份安装包仅用于对应宿主。

<a id="en-122"></a>

## English

### Bug Fixes

- Adapt to the native raw/display reasoning text contract while preserving streaming previews, consecutive reasoning groups and third-party translation extensions.
- Include the OpenCU annotation display fix across images, pages, documents and text in sends, queues and steering.

### Other Changes

- Add DOCX, PDF text-layer, CSV/TSV and XLSX reading through `context_view`; simplify duplicate PTC recall display while preserving tool arguments and program return values.
- Target DSH **0.2.1-rc.5** exactly with matching SDK, build inputs and complete dependency locks. Each package is specific to its host.

## 安装 / Installation

精确宿主为 **DSH 0.2.1-rc.5**。在 **插件 → 添加插件** 中使用下方固定包，保留现有 profile、设置与会话；任务结束后按宿主提示重新加载。

The exact host is **DSH 0.2.1-rc.5**. Use the fixed package in **Plugins → Add plugin**, retaining profiles, settings and conversations; reload after active tasks finish if requested.

桌面侧栏及输入／关闭增强需要本版 `host/` 适配源码重建匹配的桌面宿主后完整重启。

Desktop sidebar, input and closure enhancements require rebuilding the matching desktop host with this release’s `host/` adapter sources, then restarting fully.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.5 | [OMD 1.2.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.2.2/oh-my-dsh-0.2.1-rc.5.omd.1.2.2.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.5.omd.1.2.2/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# OMD 1.2.1 · DSH 0.2.1-rc.3

[中文](#zh-121) | [English](#en-121)

<a id="zh-121"></a>

## 中文

### 问题修复

- 集成 OpenCU 2.2.3。修复 CU／BU 验证机的 Linux 进程查询参数，避免正常结束的场景被错误判定为清理失败；继续验证泄漏进程、独立进程组和嵌套取消。

### 其他变更

- 进程清理失败时输出明确原因；CI 在构建前检查实际进程监督能力。

<a id="en-121"></a>

## English

### Bug Fixes

- Include OpenCU 2.2.3. Fix Linux process-inventory arguments in the CU/BU verifier so completed scenarios are not incorrectly reported as cleanup failures. Leaked descendants, detached groups and nested cancellation remain checked.

### Other Changes

- Report explicit cleanup failure reasons and check real process supervision before the CI build.

## 安装 / Installation

适用于 **DSH 0.2.1-rc.3**。在 **插件 → 添加插件** 中粘贴下方固定包地址。保留 profile、配置与会话，按宿主提示在任务结束后重新加载。

For **DSH 0.2.1-rc.3**. Paste the fixed package URL below into **Plugins → Add plugin**. Preserve profiles, configuration and conversations, and reload after active tasks finish if requested.

此前桌面侧栏的输入与关闭修复仍需使用本版附带的 `vendor/opencu/host/` 适配源码重建匹配的桌面宿主，并在任务结束后完整重启。

The desktop sidebar input and closure fixes still require rebuilding the matching desktop host with this release's `vendor/opencu/host/` adapter sources, followed by a full restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 1.2.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.2.1/oh-my-dsh-0.2.1-rc.3.omd.1.2.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.2.1/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# OMD 1.2.0 · DSH 0.2.1-rc.3

[中文](#zh-120) | [English](#en-120)

<a id="zh-120"></a>

## 中文

### 新增功能

- 新增 Claude Desktop 外观，完善消息、输入、模型选择、附件、权限与工作台交互。

### 问题修复

- 集成 OpenCU 2.2.2，修复浏览器、原生助手、审批、输入释放和冷恢复之间的阻塞与取消竞争；单个标签故障不再拖住其他标签。
- 聊天创建时即固定独立目录，首次及后续发送保持同一会话与目录；历史文件链接按消息当时的目录打开。
- 集成 Response ID Reuse 0.1.4，续传首个输出自动限时，临时错误只完整回退一次，冷却后自动尝试恢复。
- 修复离线依赖布局和原生 composer 控件构建定位，缺失或不匹配的宿主输入会明确阻止构建。

### 体验优化

- 人类操作只作为活动信息交给 AI，自主决定是否让步；明确停止保留原生取消行为。
- 运行安装包移除网站媒体和维护专用评测工具，完整展示仍保留在仓库与网站。

<a id="en-120"></a>

## English

### New Features

- Add the Claude Desktop appearance with refined conversation, composer, model, attachment, permission and workbench interaction.

### Bug Fixes

- Include OpenCU 2.2.2 to resolve blocking and cancellation races across browsers, native helpers, approvals, input release and cold recovery. A single-tab failure no longer stalls healthy tabs.
- Assign a stable independent directory when a chat is created, preserving the same session and directory across sends. Historical file links resolve against their message-time directory.
- Include Response ID Reuse 0.1.4 with adaptive first-output deadlines, a single full fallback for transient continuation failures and automatic recovery after cooldown.
- Fix native composer extraction and offline dependency layouts, explicitly rejecting missing or mismatched host build inputs.

### Improvements

- Report human activity to the AI, leaving yielding decisions to it while preserving explicit stop and cancellation.
- Exclude website media and maintenance-only evaluation tools from runtime packages, retaining full presentation in the repository and website.

## 安装 / Installation

精确宿主为 **DSH 0.2.1-rc.3**。在 **插件 → 添加插件** 中粘贴下方固定包地址。保留 profile、配置与会话，按宿主提示在任务结束后重新加载。

The exact host is **DSH 0.2.1-rc.3**. Paste the fixed package URL below into **Plugins → Add plugin**. Preserve profiles, configuration and conversations, and reload after active tasks finish if requested.

桌面侧栏的输入与关闭修复还需使用本版附带的 `vendor/opencu/host/` 适配源码重建匹配的桌面宿主，并在任务结束后完整重启。

The desktop sidebar input and closure fixes also require rebuilding the matching desktop host with this release’s `vendor/opencu/host/` adapter sources, followed by a full restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.2.1-rc.3.omd.1.2.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.2.0/oh-my-dsh-0.2.1-rc.3.omd.1.2.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.2.0/SHA256SUMS) |

[安装指南 / Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md)

---

# OMD 1.1.2 · DSH 0.2.1-rc.3

[中文](#zh-112) | [English](#en-112)

<a id="zh-112"></a>

## 中文

### 问题修复

- 修复无工作区新聊天首次创建具名工作目录时，目录变更通知额外触发一次模型调用的问题。首次初始化静默完成，首轮请求保留 DSH 原生当前目录快照。
- 保留首条消息命名、权限根、会话身份和目录持久化；后续手动切换、目录失效恢复及其他排队消息继续沿用原生流程。

<a id="en-112"></a>

## English

### Bug Fixes

- Prevent an extra model call caused by the directory-change notice when a projectless chat first creates its named working directory. Initialization is silent while the first request retains DSH's native current-directory snapshot.
- Preserve first-message naming, the permission root, session identity and durable directory state. Later manual changes, missing-directory recovery and other queued messages retain their native behavior.

## 安装 / Installation

本版精确匹配 DSH **0.2.1-rc.3**。在 **插件 → 添加插件** 中粘贴固定包地址。保留原 profile、配置与会话；按宿主提示在当前任务结束后重新加载。旧 rc.1／rc.2 宿主继续使用各自的固定历史构建。

This release targets DSH **0.2.1-rc.3** exactly. Paste the fixed package URL into **Plugins → Add plugin**, preserving your profile, configuration and conversations. Reload after active tasks finish if requested. Older rc.1/rc.2 hosts retain their matching historical builds.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 1.1.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.1.2/oh-my-dsh-0.2.1-rc.3.omd.1.1.2.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.1.2/SHA256SUMS) |

[安装指南](docs/install.md) · [Installation guide](docs/install_EN.md) · [版本与兼容范围 / Versions and compatibility](https://github.com/gulagala001/oh-my-dsh/releases) · [完整桌面 CU 安装条件 / Full desktop CU requirements](docs/install.md#computer-use)

---

# OMD 1.1.1 · DSH 0.2.1-rc.3

[中文](#zh-111) | [English](#en-111)

<a id="zh-111"></a>

## 中文

### 问题修复

- 修复 Responses 在 ID 续传与全量回放之间切换时，旧思考重新计入输入、缓存用量突然跳变的问题。通过实际存储回执统一回放表示，覆盖冷恢复和历史变化；无法核验的内容及加密思考保留原生处理。
- 修复网络重试、后台预处理和并发分支过早消耗父响应 ID，造成不必要全量回传的问题。
- 修复历史匹配遗漏消息有效字段的问题；原始思考、会话日志、工具调用与结果保持完整。

### 体验优化

- 合并分散的回归检查，复用一次构建，移除重复计量、OPS 检查及旧独立检查工作流。
- 文档与版本更新不再安装浏览器；相关 UI 改动仍执行 Chromium 布局检查。文档更新通过检查后自动部署，发行附件按对应 tag 核验。

### 其他变更

- 内置 Response ID Reuse 更新至 **0.1.3**。

<a id="en-111"></a>

## English

### Bug Fixes

- Align reasoning replay with actual stored response receipts to prevent input and cache usage from jumping when Responses switches between ID continuation and full replay. This covers cold recovery and changed history while preserving native handling of unverified and encrypted reasoning.
- Retain reusable parent response IDs across network retries, background preparation and concurrent branches, avoiding unnecessary full-history requests.
- Preserve meaningful message fields during prefix matching. Original reasoning, conversation logs, tool calls and results remain intact.

### Improvements

- Consolidate regression checks around one build, removing duplicate metering and OPS checks and obsolete standalone workflows.
- Documentation and version updates no longer install a browser. Relevant UI changes still receive Chromium layout checks. Checked documentation updates deploy automatically, and release assets are checked against their own tag.

### Other Changes

- Update bundled Response ID Reuse to **0.1.3**.

## 安装 / Installation

本版精确匹配 DSH **0.2.1-rc.3**。在 **插件 → 添加插件** 中粘贴固定包地址。保留原 profile、配置与会话；按宿主提示在当前任务结束后重新加载。旧 rc.1／rc.2 宿主继续使用各自的固定历史构建。

This release targets DSH **0.2.1-rc.3** exactly. Paste the fixed package URL into **Plugins → Add plugin**, preserving your profile, configuration and conversations. Reload after active tasks finish if requested. Older rc.1/rc.2 hosts retain their matching historical builds.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 1.1.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.1.1/oh-my-dsh-0.2.1-rc.3.omd.1.1.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.1.1/SHA256SUMS) |

[安装指南](docs/install.md) · [Installation guide](docs/install_EN.md) · [版本与兼容范围 / Versions and compatibility](https://github.com/gulagala001/oh-my-dsh/releases) · [完整桌面 CU 安装条件 / Full desktop CU requirements](docs/install.md#computer-use)

---

# OMD 1.1.0 · DSH 0.2.1-rc.3

[中文](#zh-110) | [English](#en-110)

<a id="zh-110"></a>

## 中文

本版新增 Ultra 思考强度与偏好记忆，并修复新聊天、原生主题和电脑操作的相关问题。

### 新增功能

- Ultra 抽屉新增“思考强度”，可选择当前模型支持的推理档位，首次默认 `xhigh`；模型没有该档时使用最高支持档或提供方默认。
- Ultra 强度接入原有模型偏好，按全局／工作区、模型渠道与模型分别记住。退出再开启、刷新和重启后复用，新聊天一起恢复模型、Ultra 模式与协作方式；普通思考档位不会覆盖 Ultra 的选择。

### 体验优化

- 无工作区的新聊天提前准备独立目录和最终会话，首次发送保持同一会话与输入框状态；首条消息为实际工作子目录命名，后续继续在该目录工作。
- Finder 按钮与打开目录快捷键跟随当前实际工作目录，保留宿主原生界面与权限检查。

### 问题修复

- 修复原生主题下工作过程右侧“失败／已停止”标签被长标题挤成竖排的问题；统一公共布局，窄窗口按完整标签换行，保留原生控件与其他主题行为。

- 修复首次发送时人格、Fast、提示词风格等会话设置丢失，以及历史空白聊天错误复用其他会话目录的问题。已有聊天、草稿、附件和文件保持原位。Fast 的跨宿主重启行为仍由订阅插件负责。
- 修复模型保存的旧成功回执覆盖新模型偏好的竞争问题；核对当前选择后再保存记忆，跨控件的新选择不会被迟到回执覆盖。
- 修复 CU 将超时、重置或自动清理误当成用户明确停止的问题。单个浏览器目标故障单独恢复，健康页面继续可用；已连接的空浏览器也可恢复，保留输入释放与停止保护。
- 修复 CU 原生工具与 PTC 错误信息遗漏恢复诊断，以及 Codex 返回 `Store must be set to false` 时未触发完整历史回退的问题。回退仅重试一次，不重放无关失败。

### 其他变更

- 思考内容由 DSH 原生模型适配器回传，移除 OMD 额外补空思考块和改写思考回传格式的兼容处理。
- 明确 OMD 自有代码采用 MIT 许可证；第三方代码、组件、提示词和素材继续保留各自原许可证。

<a id="en-110"></a>

## English

This release adds Ultra reasoning effort and persistent preferences, with fixes for new chats, the native theme and computer interaction.

### New Features

- Adds reasoning effort to the Ultra menu using the selected model's supported levels. The initial default remains `xhigh`, falling back to the highest supported effort or provider default.
- Integrates Ultra effort with existing model preferences, separated by global/workspace scope, provider and model. Choices survive toggling, refreshes and restarts; new chats restore the model, Ultra mode and collaboration strategy together. Ordinary effort choices do not overwrite Ultra effort.

### Improvements

- Projectless chats prepare an independent directory and final session before showing the composer. First send retains the same session and input state; its first message names the working subdirectory used by later turns.
- Finder and the open-directory shortcut follow the effective working directory while retaining the native interface and permission checks.

### Bug Fixes

- Fixes failure/stopped badges wrapping vertically beside long process titles in the native theme. Shared layout keeps labels whole and moves them between rows in narrow windows while retaining native controls and other themes.

- Preserves persona, Fast, prompt style and other session settings on first send, and prevents historical blank chats from adopting another session's directory. Existing chats, drafts, attachments and files stay in place. Fast persistence across host restarts remains the subscription plugin's responsibility.
- Prevents a delayed successful model-save receipt from overwriting a newer model preference. Preferences are saved after confirming the current selection, including changes from another control.
- Stops CU timeouts, resets and lifecycle cleanup from being treated as explicit user stops. Browser-target failures are isolated so healthy pages remain usable. Connected empty browsers can recover while input-release and explicit-stop protections remain enforced.
- Preserves recovery diagnostics through native CU tools and PTC errors. Codex storage rejections such as `Store must be set to false` now trigger one full-history fallback; unrelated failures are not replayed.

### Other Changes

- Leaves reasoning replay to the native DSH model adapter, removing OMD's extra empty reasoning blocks and reasoning-format rewrites.
- Declares MIT licensing for OMD-owned code. Third-party code, components, prompts and materials retain their original licenses.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包，精确匹配 **DSH 0.2.1-rc.3**。更新保留原 profile、配置、会话及用户文件；当前任务结束后按宿主提示启用或完整重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Keep the existing profile, settings, conversations and user files, then activate or fully restart when current tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 1.1.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.1.0/oh-my-dsh-0.2.1-rc.3.omd.1.1.0.tgz) | [校验 / Verify](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.1.0/SHA256SUMS) |

[中文安装指南](docs/install.md) · [English installation guide](docs/install_EN.md) · [第三方兼容说明](docs/plugin-compatibility.md) · [Third-party compatibility](docs/plugin-compatibility_EN.md)

---

# OMD 1.0.2 · DSH 0.2.1-rc.3

[中文](#zh-102) | [English](#en-102)

<a id="zh-102"></a>

## 中文

### 问题修复

- 修复在新聊天输入区切换人格后，首次发送创建会话时丢失选择、回到全局人格的问题。所选人格在首条消息提交前保存到新会话，自定义人格、关闭人格与继承全局均保持原有含义。
- 同步修复首次发送时会话提示词风格、任务提醒及验证档位丢失的问题，覆盖 OMD 与 OMAA 预设。发送失败后可按草稿中的最新选择重试；目标会话已开始或被单独修改时保留草稿并提示。
- 修复首次启动引导自动关闭或重新绘制时，插件预检仍等待旧按钮而误报超时的问题。继续按实际界面检查启动、加载、输入框与设置。

<a id="en-102"></a>

## English

### Bug Fixes

- Fixes a persona selected in a new chat reverting to the global persona on first send. The selection is saved to the new session before its first message is submitted, preserving custom personas, disabled personas and global inheritance.
- Preserves session prompt style, task reminders and verification mode during first send for OMD and OMAA presets. Failed sends can retry with the draft's latest choices. If the target chat has started or its settings were edited independently, the draft is retained with an error.
- Fixes plugin preflight reporting a timeout when onboarding closes automatically or replaces a button during rendering. Startup, activation, composer and Settings checks continue to follow the rendered interface.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包，精确宿主为 **DSH 0.2.1-rc.3**。保留现有 profile、配置和会话，待任务结束后按宿主提示启用或完整重启。旧版预检若仍报“添加 API Key”超时，核对本版固定地址后可选择“仍然安装”完成这一次升级；宿主版本检查和安装规则继续生效。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Keep the existing profile, settings and conversations, then follow the host activation or restart prompt after active tasks finish. If the old preflight still times out on “Add API Key”, verify this fixed release URL and choose “Install anyway” for this upgrade. Native version checks and installation rules still apply.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 1.0.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.2/oh-my-dsh-0.2.1-rc.3.omd.1.0.2.tgz) | [校验 / Verify](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.2/SHA256SUMS) |

[中文安装指南](docs/install.md) · [English installation guide](docs/install_EN.md) · [第三方兼容说明](docs/plugin-compatibility.md) · [Third-party compatibility](docs/plugin-compatibility_EN.md)

---

# OMD 1.0.1 · DSH 0.2.1-rc.3

[中文](#zh-101) | [English](#en-101)

<a id="zh-101"></a>

## 中文

### 问题修复

- 修复插件安装、启用和更新预检固定等待“添加 API Key”，导致正常主界面被误报为 30 秒超时的问题。预检按实际显示的欢迎页、账号选择、密钥编辑页或主界面继续检查，无需登录或填写密钥。
- 修复插件仍在加载时提前判定，以及候选入口缺失时可能误判通过的问题。保留白屏、脚本加载失败、运行错误、输入框与设置检查；等待超时明确标记为“预检未完成”，附上失败阶段。
- 修复 dsh-ops 的 rc.3 固定安装包被旧发行号规则误拦的问题，所有安装继续执行宿主原有版本要求。
- 修复第三方功能已安装旧版或出现兼容错误时缺少“更新”入口的问题。更新先检查候选，再保留原启停选择完成替换。
- 需求理解适配包更新为 0.3.3：通过宿主 Loader 解析消息接口，以原生 profileContext 定位配置，修复桌面启动路径和自定义 profile 接线。

### 其他变更

- 第三方目录固定到订阅登录 0.9.11、插件市场 1.70.3、动态思考文案 0.38.0、DSH × Blender 2.6.1 和小鲸鱼记账挂件 0.4.2，核对安装包 SHA-256 与 rc.3 基础运行。

<a id="en-101"></a>

## English

### Bug Fixes

- Fixes install, enable and update preflight waiting unconditionally for “Add API Key” and reporting a 30-second timeout after the main interface is already ready. Checks follow the rendered welcome, account choice, credential editor or main interface without signing in or entering credentials.
- Fixes premature activation checks and missing candidate entries being treated as success. Blank pages, failed scripts, runtime errors, composer interaction and Settings remain checked. Readiness timeouts now report an incomplete check with its failing stage.
- Fixes an outdated release-number rule rejecting the pinned rc.3 dsh-ops package. Native host version requirements continue to apply.
- Restores the Update action for third-party features with older or incompatible installations. Updates check the candidate before replacement and retain the existing enabled state.
- Updates the Intent Assistant adapter to 0.3.3: message APIs resolve through the native Loader and configuration uses profileContext, fixing desktop launch paths and custom-profile wiring.

### Other Changes

- Pins Subscription Login 0.9.11, DSH Market 1.70.3, Status Rotator 0.38.0, DSH × Blender 2.6.1 and Balance Whale Widget 0.4.2, with package SHA-256 and basic rc.3 runtime verification.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包，精确宿主为 **DSH 0.2.1-rc.3**。保留现有 profile、配置和会话，待任务结束后按宿主提示启用或完整重启。旧版预检若仍报“添加 API Key”超时，核对本版固定地址后可选择“仍然安装”完成这一次升级；宿主版本检查和安装规则继续生效。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Keep the existing profile, settings and conversations, then follow the host activation or restart prompt after active tasks finish. If the old preflight still times out on “Add API Key”, verify this fixed release URL and choose “Install anyway” for this upgrade. Native version checks and installation rules still apply.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 1.0.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.1/oh-my-dsh-0.2.1-rc.3.omd.1.0.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.1/SHA256SUMS) |
| 0.2.1-rc.3 | [需求理解 / Intent Assistant 0.3.3](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.1/omd-prompt-optimizer-0.2.1-rc.3.intent.0.3.3.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.1/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 1.0.0 · DSH 0.2.1-rc.3

[中文](#zh-100) | [English](#en-100)

<a id="zh-100"></a>

## 中文

### 新增功能

- 预处理气泡、总览和上下文页显示本轮新增事件数、触发目标与等待原因，区分待处理积压和实际触发进度。
- 工具上下文优化记录请求前后估算、发现与原文回查成本、处理耗时及失败／取消状态，重启后恢复统计。

### 体验优化

- 统一上下文、最终请求、预处理、压缩、任务和 Workflow 的计量；区分提供方实测、估算、部分回执和未知值，按完整请求与输出预留计算预算。
- Native 与 PTC 共用按需工具目录、结果精简和可回查原文，保留脚本原始返回值、工具权限、图片与会话边界。
- AST 与网页正文解析移至计算线程，复用有界解析结果和原文前缀；直连 HTTP 在每次原生 DNS 校验后复用连接，截图链路减少重复编码。

### 问题修复

- 修复工具优化事件缺少可忽略标记、导致重开会话时“历史加载失败”的问题。遇到该类旧记录时，先保留原始日志备份，再在宿主写锁保护下修复标记并通过完整原生校验；消息内容、事件序号和分支引用保持不变。
- 修复自有工具在 TypeScript／Python SDK 中参数被表示为 unknown 的问题；统一 Native 与 PTC 参数契约。
- 阻止只读到部分内容后错误覆盖整份文件；未显式指定外层超时时，PTC 按实际子工具预算调整等待，保留宿主总上限与取消清理。
- 修复 Responses ID 续传中的失效恢复、并发候选覆盖、工具命名空间匹配及旧实例接管；失败仍完整回退原请求。
- 修复桌面依赖环境中的小网页正文解析失败，以及取消原因值为 0 等情况被丢弃的问题。

### 其他变更

- 内置 Response ID Reuse 更新至 0.1.2，保留 OpenCU 2.2.1 的截图传输改进与 Workflow 计量更新。
- 修正当前下载页、版本徽章和组件文档中的过期版本信息。

<a id="en-100"></a>

## English

### New Features

- Preprocessing bubbles, overview and context panels show new-event progress, trigger targets and waiting reasons, separating the pending backlog from the trigger cadence.
- Tool context optimization records before/after estimates, discovery and original-text recall costs, processing time, failures and cancellations, with statistics restored after restart.

### Experience Improvements

- Unifies measurement across context, final requests, preprocessing, compaction, tasks and Workflow. Provider usage, estimates, partial receipts and unknown values remain distinct; budgets include the complete request and output reservation.
- Native and PTC share scoped tool discovery, reduced results and retrievable originals while preserving script return values, tool permissions, images and session boundaries.
- Moves AST and article parsing to computation workers, reuses bounded results and immutable source prefixes, pools direct HTTP connections after each native DNS check, and reduces repeated screenshot encoding.

### Bug Fixes

- Fixes optimization records missing the ignorable marker and blocking history reload. Affected records are repaired only after an original-log backup, under the native write lease and full native validation. Messages, event sequence numbers and branch references remain unchanged.
- Fixes unknown argument types in the TypeScript/Python SDK and aligns owned Native/PTC tool contracts.
- Prevents overwriting a complete file from a partial read. Without an explicit outer timeout, PTC follows actual child-tool budgets while retaining host limits and cancellation cleanup.
- Fixes Responses ID recovery, concurrent candidate replacement, tool namespace matching and takeover from older instances. Failed continuation retains full-request fallback.
- Fixes small article parsing under desktop dependency resolution and preserves falsy cancellation reasons such as 0.

### Other Changes

- Bundles Response ID Reuse 0.1.2, OpenCU 2.2.1 screenshot transfer improvements and Workflow measurement updates.
- Corrects stale versions in current download pages, badges and component documentation.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主为 **DSH 0.2.1-rc.3**；保留原 profile、配置和会话，待任务结束后完整重启。此前受影响的会话在修复版载入后重新打开即可触发定点恢复；仍被其他进程持有的会话需先正常结束占用。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Keep the existing profile, settings and conversations, then restart after active tasks finish. Reopening affected histories after the fixed plugin loads triggers targeted recovery. Sessions held by another writer must first be released normally.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 1.0.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.0/oh-my-dsh-0.2.1-rc.3.omd.1.0.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.1.0.0/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.104.0 · DSH 0.2.1-rc.3

[中文](#zh-01040) | [English](#en-01040)

<a id="zh-01040"></a>

## 中文

### 新增功能

- 内置通用 Responses ID 自动续传，根据正常请求回执启用，减少历史图片与消息重复传输；与独立插件共装只接管一次。
- 内置人格调整为默认、超频、精算，会话人设默认开启；保留明确关闭设置和用户自定义内容。

### 体验优化

- 设置说明与控件按实际面板宽度换行；长选项在控件内滚动，保留原生选择指示器与键盘操作。

### 问题修复

- 修复空通知门户覆盖页面、导致所有点击无响应的问题，同时保护原生浏览器透明容器、网页光标和 Glyph 装饰层。
- 修复通知 Portal 更换后仍引用旧容器、人格设置窄面板规则未生效及多组分段控件重复 ID。

<a id="en-01040"></a>

## English

### New Features

- Adds generic Responses ID continuation from normal request receipts, reducing repeated image and message transmission. Standalone and bundled installations share one runtime.
- Built-in personas are now Default, Overclock and Economical, with session personalities enabled by default. Explicit opt-outs and custom content are preserved.

### Experience Improvements

- Settings descriptions and controls wrap based on panel space. Long choices scroll within the control while preserving the native indicator and keyboard navigation.

### Bug Fixes

- Fixes empty notification portals intercepting every page click, and protects native browser carriers, page cursors and Glyph decorations.
- Fixes stale notification portal targets, inactive narrow-panel rules in persona settings and duplicate segmented-control IDs.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主为 **DSH 0.2.1-rc.3**；保留原 profile、配置和会话，待任务结束后完整重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve the profile, settings and conversations, then restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.104.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.104.0/oh-my-dsh-0.2.1-rc.3.omd.0.104.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.104.0/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.103.0 · DSH 0.2.1-rc.3

[中文](#zh-01030) | [English](#en-01030)

<a id="zh-01030"></a>

## 中文

### 新增功能

- 各工作区与全局独立记住最后手动选择的模型渠道、模型和思考档位；查看旧会话与自动恢复设置不覆盖偏好。

### 体验优化

- 每个工作区和全局分别复用一份未发送草稿，保留文字与附件；切换预设不再另建草稿。独立聊天发送成功后继续复用原草稿载体。

### 问题修复

- 模型名称、思考档位和可用性统一跟随原生选择，修复旧模型缓存与已消费选择导致的错误提示。失效渠道直接显示可重新选择的模型列表。
- 修复 rc.3 多主题顶栏中的标题挤压、按钮越界、视图标签间距和空占位，调整 macOS 顶栏预留。
- 移除新建时复制当前会话整套设置的旧路径，并阻止全局草稿发送期间额外创建载体。

<a id="en-01030"></a>

## English

### New Features

- Each workspace and the global scope independently remember the last manually selected provider, model and reasoning effort. Viewing old conversations and automatic restoration do not overwrite preferences.

### Experience Improvements

- Reuse one unsent draft per workspace and one global draft, preserving text and attachments across preset changes. Successful projectless sends reuse the original draft carrier.

### Bug Fixes

- Model names, reasoning effort and availability follow native selection, fixing stale cached and consumed choices. Unavailable routes open the actionable model picker.
- Fix squeezed titles, overflowing actions, view-tab spacing and empty leading slots across rc.3 themes, including macOS header clearance.
- Remove the old new-chat path that copied all settings from the viewed conversation, and prevent extra global carriers while a first send is pending.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主为 **DSH 0.2.1-rc.3**；保留原 profile、配置和正式会话，待任务结束后完整重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve the profile, settings and existing conversations, then restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.103.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.103.0/oh-my-dsh-0.2.1-rc.3.omd.0.103.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.103.0/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.102.0 · DSH 0.2.1-rc.3

[中文](#zh-01020) | [English](#en-01020)

<a id="zh-01020"></a>

## 中文

### 新增功能

- BT 第二项“任务验证”改为“关闭／默认／开启”三档，初始选中间的“默认”。默认档保留验证工具与证据要求，不在收尾催促验证；开启档启用完整的缺证据提醒与文字证据复核。
- 关闭档从当前会话的 Native 工具列表与 PTC SDK 中移除 `verify_link`，停用证据要求、验证催促及文字证据复核。普通 Todo 和已有证据保留，重新开启可继续使用。
- 设置中的“智能体 → 任务验证默认档位”控制未在 BT 单独选择的会话；每个会话的显式选择独立保存。

### 体验优化

- 旧版验证提醒关闭／开启分别保留为“默认”／“开启”，不改动已有选择。三段控件支持鼠标和键盘，任务证据页明确显示关闭状态。

### 问题修复

- 切档同步工具可见性、执行权限与 Todo 说明，清除已停用的旧验证催促，避免 Native、PTC、提示词风格和会话之间出现状态不一致。
- 关闭后拒绝旧验证调用；已开始的验证命令允许结束并保存结果，尚未开始的检查不再执行。已发出的模型请求不能撤回。

<a id="en-01020"></a>

## English

### New Features

- The second BT control, task verification, now offers Off / Default / On, initially the middle Default position. Default keeps the verification tool and evidence instructions without turn-end prompts; On enables missing-evidence reminders and text-evidence review.
- Off removes `verify_link` from the conversation's native tool list and PTC SDK, disabling evidence requirements, verification reminders and text-evidence review. Ordinary Todo and existing evidence remain available for later use.
- Settings → Agent → Task verification default controls conversations without an explicit BT selection. Each conversation's explicit choice is saved independently.

### Experience Improvements

- Legacy verification reminders off/on retain their choices as Default/On. The segmented control supports pointer and keyboard input, and the evidence view shows when verification is disabled.

### Bug Fixes

- Mode changes synchronize discovery, execution and Todo instructions, and retire disabled verification prompts across native tools, PTC, prompt styles and conversation scopes.
- Stale verification calls are rejected after switching Off. Commands already running may finish and retain their results; remaining checks do not start. Model requests already sent cannot be recalled.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主为 **DSH 0.2.1-rc.3**；保留原 profile、配置和数据，待任务结束后完整重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve settings and data, then restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.102.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.102.0/oh-my-dsh-0.2.1-rc.3.omd.0.102.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.102.0/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.101.2 · DSH 0.2.1-rc.3

[中文](#zh-01012) | [English](#en-01012)

<a id="zh-01012"></a>

## 中文

### 问题修复

- 修复大工作区回退备份可能耗尽磁盘的问题：保留 2 GiB 空闲清理目标，新增默认 4 GiB 内容与索引写入上限，并在写入前预留 512 MiB 可用空间。达到限制时记录文件备份缺口，正常工具继续执行。
- 修复短操作后不触发清理、连续操作反复推迟清理和其他实例忙碌后不再重试的问题；低空间时先回收无引用内容，再按可用空间整理备份。
- 修复磁盘满时空闲标记写入失败导致清理永久受阻，以及失败写入遗留临时文件、部分备份包的问题；索引已提交的恢复内容继续保留。
- 修复路径别名绕过工作区与备份目录重叠保护、旧格式备份未计入清理目标，以及备份失败后重复扫描整个工作区的问题。
- 多实例在同一写锁内核对实际备份占用；大恢复元数据和恢复临时文件同样检查磁盘余量，已有恢复记录、中断事务及外部文件改动保护保持有效。

<a id="en-01012"></a>

## English

### Bug Fixes

- Prevents workspace backups from exhausting the disk: retains the 2 GiB idle collection target, adds a default 4 GiB content/index write ceiling, and reserves 512 MiB of free space before writes. Hitting a limit records a file-backup gap while normal tools continue.
- Fixes missed cleanup after short operations, repeated cleanup postponement by continuous activity, and missing retries after a peer instance was busy. Low-space cleanup reclaims unreferenced data before attempting compaction.
- Fixes an ENOSPC idle-marker failure that could permanently block collection, and removes temporary files and unpublished partial packs after failed writes. Recovery data already published in the index remains intact.
- Fixes workspace/backup overlap checks bypassed through path aliases, legacy backup bytes omitted from the retention target, and redundant workspace scans after a failed pre-image capture.
- Concurrent instances check physical backup usage under the same writer lock. Large recovery metadata and restore temporary files also check disk headroom, while existing recovery records, interrupted transactions and external-edit protection remain preserved.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主版本为 **DSH 0.2.1-rc.3**；保留原 profile、配置和数据，待任务结束后完整重启。新保护在加载新版本后生效；已有备份由安全清理处理，不要在恢复期间手动删除备份目录。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve settings and data, then restart after active tasks finish. Protection takes effect when the new version is loaded; existing backups use safe collection. Do not manually delete backup storage during recovery.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.101.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.101.2/oh-my-dsh-0.2.1-rc.3.omd.0.101.2.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.101.2/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.101.1 · DSH 0.2.1-rc.3

[中文](#zh-01011) | [English](#en-01011)

<a id="zh-01011"></a>

## 中文

### 问题修复

- 修复智能体预设安装目录仍指向旧发行的问题，固定到已发布的 OMAA 0.17.3 与实际 SHA256；已安装新版本不再显示过时的核验版本提示。
- 包含 OMD 0.101.0 的全部浏览器交互、会话搜索与桌面适配改进。

<a id="en-01011"></a>

## English

### Bug Fixes

- Updates the agent-preset installation catalog to the published OMAA 0.17.3 package and its verified SHA256, removing the outdated reviewed-version notice for current installations.
- Includes all browser interaction, session search and desktop adapter improvements from OMD 0.101.0.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主为 **DSH 0.2.1-rc.3**；保留原 profile、配置与数据，待任务结束后完整重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve settings and data, then restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.101.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.101.1/oh-my-dsh-0.2.1-rc.3.omd.0.101.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.101.1/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.101.0 · DSH 0.2.1-rc.3

[中文](#zh-01010) | [English](#en-01010)

<a id="zh-01010"></a>

## 中文

### 新增功能

- 浏览器文件选择、隔离剪贴板、修饰键点击、连续拖拽与元素整页滚动。

### 问题修复

- 修复预设和子作用域中的会话搜索，覆盖冷启动、工作流程序解析、共装共享及重载清理。
- 成组修复浏览器导航、历史、iframe 对话框、WebMCP、关闭回执和人工活动识别。
- 修复 macOS 菜单、模态操作与截图，以及展示窗口初始化和重试按钮。

<a id="en-01010"></a>

## English

### New Features

- Adds browser file selection, isolated clipboard access, modifier clicks, continuous dragging and element page scrolling.

### Bug Fixes

- Fixes session search in preset and child scopes, including cold startup, workflow executable resolution, shared installations and reload cleanup.
- Fixes browser navigation, history, iframe dialogs, WebMCP, closure receipts and human-activity attribution together.
- Fixes macOS menu and modal interaction and capture, plus presentation initialization and retry controls.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主为 **DSH 0.2.1-rc.3**；保留原 profile、配置与数据，待任务结束后完整重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve settings and data, then restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.101.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.101.0/oh-my-dsh-0.2.1-rc.3.omd.0.101.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.101.0/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.100.2 · DSH 0.2.1-rc.3

[中文](#zh-01002) | [English](#en-01002)

<a id="zh-01002"></a>

## 中文

### 体验优化

- 记忆缓存模式默认开启，保留用户已保存的开关选择。

### 问题修复

- 修复检查更新误报已启用插件未启用的问题，更新检查不再依赖是否开启代理预设。
- 修复 rc.3 固定发行识别和更新附件校验，保留精确宿主、配对版本与禁止降级保护。

<a id="en-01002"></a>

## English

### Improvements

- Memory cache mode is enabled by default, preserving explicitly saved preferences.

### Bug Fixes

- Fixes enabled plugins being reported as disabled during update checks; checks no longer depend on active agent presets.
- Fixes rc.3 release discovery and update attachment validation while preserving exact-host, compatible-pair and downgrade protection.

## 安装 / Installation

2026-10-24 已替换同版本安装包以默认开启记忆缓存模式；已安装此版本的用户可重新添加下方固定包。

The same-version package was replaced on 2026-10-24 to enable memory cache mode by default. Existing users of this version can reinstall the fixed package below.

在 **插件 → 添加插件** 使用下方固定包。精确宿主为 **DSH 0.2.1-rc.3**；保留原 profile、配置与数据，待任务结束后完整重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve settings and data, then restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.100.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.100.2/oh-my-dsh-0.2.1-rc.3.omd.0.100.2.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.100.2/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.100.1 · DSH 0.2.1-rc.3

[中文](#zh-01001) | [English](#en-01001)

<a id="zh-01001"></a>

## 中文

### 问题修复

- 对齐 rc.3 的原生更多菜单和草稿初始化；独立聊天找回匹配预设的未发送草稿，创建插件保留指定预设与追加语义。
- 统一插件卸载、会话总览、Dream、任务历史和更新预检的原生生命周期，修复迟到回执、取消与恢复交错。
- 减少重复依赖加载、长历史回查和后台预处理的重复工作，保留完整原文、附件与任务结果。

### 其他变更

- 精确适配 DSH 0.2.1-rc.3，同步匹配的 SDK、组件与冻结依赖；每份安装包仅用于对应宿主版本。

<a id="en-01001"></a>

## English

### Bug Fixes

- Aligns with rc.3 native More menus and draft initialization; projectless chats recover unsent drafts for the matching preset, and Create Plugin preserves the requested preset and append behavior.
- Aligns plugin unload, conversation overview, Dream, task history and update preflight with native lifecycles, fixing late receipts, cancellation and recovery races.
- Reduces repeated dependency loading, historical retrieval and background preparation while preserving full source text, attachments and task results.

### Other Changes

- Targets DSH 0.2.1-rc.3 exactly, with matching SDK, components and frozen dependencies; each package is specific to its host version.

## 安装 / Installation

在 **插件 → 添加插件** 使用下方固定包。精确宿主版本为 **DSH 0.2.1-rc.3**；保留原 profile、配置和数据，待任务结束后重启。

Install the fixed package through **Plugins → Add plugin** on **DSH 0.2.1-rc.3**. Preserve the profile, settings and data, and restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.3 | [OMD 0.100.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.100.1/oh-my-dsh-0.2.1-rc.3.omd.0.100.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.3.omd.0.100.1/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.100.0 · DSH 0.2.1-rc.1 / 0.2.1-rc.2

[中文](#zh-01000) | [English](#en-01000)

<a id="zh-01000"></a>

## 中文

### 新增功能

- 新增 OMD 默认、DSH 原生、Codex、Cursor、Pi、Grok、ZCode 七种系统提示词风格；支持全局设置和可选会话独立选择，修改从下一回合生效。
- 新增按渠道配置的多图请求修复，默认启用 CMD；仅在数量或总大小超限时卸载旧图片，保留最新未读批次、原附件及回查。
- 插件安装前默认运行隔离预检，检查启动与界面装载；失败时可取消、强行安装或复制 AI 修复信息。

### 体验优化

- 设置页新增窄文字目录、滚动高亮及窄窗口分组菜单，支持 Dream 快捷定位和高级分组自动展开。
- 减少监控历史重导入、旧累计补算、工作流历史读取与备份目录检查的重复工作，并复用插件预检宿主及原生工具缓存。

### 问题修复

- 修复插件预检副本的扁平／私有混合依赖查找，保留依赖优先级，启动诊断明确返回实际错误；临时进程 RSS 预算调整为 2 GiB，补齐原文回查所需的原生会话依赖声明。

- 首批预处理按有效事实材料满窗触发，统一预算等待、回退和重启恢复；多图失败重建请求后继续发送，不重复执行工具。
- 修复 Dream 停止、自动开关、手动继续和跨进程控制的状态竞争；提示词优化保留完整草稿、版本和待应用结果。
- 为 PTC 准备、执行及收尾补齐超时和取消，实时显示当前模式；回退统一任务历史截点，备份锁等待有界且可取消。
- 修复 CodeGraph 失败探测与连接恢复归属，统一侧聊终止回执和取消收尾，并修复桌面扩展 ZIP 下载。

### 其他变更

- 更新内置 OpenCU 2.1.0、Workflow 0.1.4、Rewind 0.1.3 与 BTW 0.1.3；OpenCU 新增 Hyprland 原生控制。

<a id="en-01000"></a>

## English

### New Features

- Adds seven system-prompt styles: OMD Default, DSH Native, Codex, Cursor, Pi, Grok and ZCode, with global settings and optional per-conversation choices applied from the next turn.
- Adds provider-specific image-request repair, enabled for CMD by default; older images are unloaded only when count or total-size limits are exceeded, preserving the latest unread batch, original attachments and retrieval.
- Runs an isolated preflight before plugin installation to check startup and UI loading, with cancel, force-install and copy-for-AI-repair actions on failure.

### Improvements

- Adds a compact settings table of contents, scroll highlighting and a grouped menu in narrow windows, including Dream shortcuts and automatic expansion of advanced settings.
- Reduces duplicate work in monitor-history reimport, legacy-counter reconciliation, workflow-history reads and backup-directory checks, and reuses the preflight host and native tool caches.

### Bug Fixes

- Preserves private and hoisted dependency lookup order in preflight copies and reports actual startup diagnostics; sets the temporary process-tree RSS budget to 2 GiB and declares the native Session dependency required by original-history search.

- Triggers initial preparation only after a full window of factual material, aligning budget waits and rewind/restart recovery; image-limit recovery rebuilds the request without rerunning tools.
- Fixes Dream state races involving stop, automatic mode, manual continuation and cross-process control; prompt optimization preserves complete drafts, versions and pending results.
- Adds timeouts and cancellation to PTC preparation, execution and settlement, and shows the current mode accurately; rewind shares task-history boundaries and backup lock waits are bounded and cancellable.
- Fixes CodeGraph failure ownership and reconnection, aligns side-chat terminal receipts and cancellation settlement, and repairs desktop extension ZIP downloads.

### Other Changes

- Updates bundled OpenCU to 2.1.0, Workflow to 0.1.4, Rewind to 0.1.3 and BTW to 0.1.3; OpenCU adds native Hyprland control.

## 安装 / Installation

在 **插件 → 添加插件** 使用与当前 DSH 完整版本一致的固定包，保留原 profile、配置和数据，待任务结束后重启。

Install the fixed package matching the complete DSH version through **Plugins → Add plugin**. Preserve the profile, settings and data, and restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.2 | [OMD 0.100.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.100.0/oh-my-dsh-0.2.1-rc.2.omd.0.100.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.100.0/SHA256SUMS) |
| 0.2.1-rc.1 | [OMD 0.100.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.100.0/oh-my-dsh-0.2.1-rc.1.omd.0.100.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.100.0/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.99.3 · DSH 0.2.1-rc.1 / 0.2.1-rc.2

[中文](#zh-0993) | [English](#en-0993)

<a id="zh-0993"></a>

## 中文

### 问题修复

- 人格保存原子检查读取版本，防止多窗口旧列表覆盖新增预设；冲突草稿保留，被删除预设的草稿可另存。
- 停用人格组件时关闭旧实例写权限，修复排队导入、迟到读取和旧请求覆盖重新启用后数据的问题，并移除旧人格写入口。
- 工作流子任务收尾失败后阻止继续派发任务，并等待全部清理完成；停止失败时保留占用与恢复锁，已确认停止的任务即使保存失败也能释放锁，磁盘及收尾错误明确返回。

### 其他变更

- 同步内置 OpenCU 2.0.8、Workflow 0.1.3、Rewind 0.1.2、DeepSeek Workbench 0.1.2、Extensions 0.1.1 与 Persona 0.1.1，统一当前源码、分发清单和组件来源。

<a id="en-0993"></a>

## English

### Bug Fixes

- Atomically checks the version read by personality editors, preventing stale lists from overwriting new presets across windows. Conflicting drafts are retained and drafts of deleted presets can be saved separately.
- Revokes retired personality-instance write access and fixes queued imports, late reads and old requests overwriting reactivated data. Removes the legacy personality write entry point.
- Stops further workflow task admission after child settlement fails and awaits all cleanup. Failed stops retain ownership and recovery locks; confirmed stopped tasks release their locks even if persistence fails. Persistence and settlement errors are reported to the caller.

### Other Changes

- Updates bundled OpenCU to 2.0.8, Workflow to 0.1.3, Rewind to 0.1.2, DeepSeek Workbench to 0.1.2, Extensions to 0.1.1 and Persona to 0.1.1, aligning current source, distribution inventories and component provenance.

## 安装 / Installation

在 **插件 → 添加插件** 使用与当前 DSH 完整版本一致的固定包，保留原 profile、配置和数据，待任务结束后重启。

Install the fixed package matching the complete DSH version through **Plugins → Add plugin**. Preserve the profile, settings and data, and restart after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.2 | [OMD 0.99.3](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.3/oh-my-dsh-0.2.1-rc.2.omd.0.99.3.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.3/SHA256SUMS) |
| 0.2.1-rc.1 | [OMD 0.99.3](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.3/oh-my-dsh-0.2.1-rc.1.omd.0.99.3.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.3/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.99.2 · DSH 0.2.1-rc.1 / 0.2.1-rc.2

[中文](#zh-0992) | [English](#en-0992)

<a id="zh-0992"></a>

## 中文

### 问题修复

- 修复 Glyph 与 Claude CLI 主题在原生首页品牌插槽为空时缺失鲸鱼或欢迎标识的问题，保留原生与自定义 Logo，并修正切换、共装和卸载恢复。
- 修复长会话预处理因请求前缀增长反复清空快照或取消等待任务而卡住的问题；主动整理与 Auto Compact 保留有效进度。
- 修复 context_view、批量文件视图与 code_search 将显示路径误作真实文件路径的问题，沿用原生读取目标、权限及文件版本。
- 修复私有测试浏览器触发钥匙串访问、首次页面就绪竞态和停止／故障清理问题，保留网页测试、截图及 WebGL。
- 修复网页会话迁移回执丢失后重复创建会话、已读取附件丢失和附件失败后仍有后台写入的问题，使用有界并发并完整收尾。
- 修复回退恢复期间文件发生新改动仍被覆盖、特殊文件名比较及会话事件序号检查问题。
- 修复扩展停用或请求取消后命令仍运行、并发配置编辑丢失及 MCP 配置归属问题。

### 体验优化

- 预处理流水线显示实际预算原因与累计进度；来源设置页和中英文组件文档同步当前实现。

<a id="en-0992"></a>

## English

### Bug Fixes

- Restores Glyph whales and Claude CLI welcome marks in native fallback brand slots. Preserves native and custom logos, including theme switching, co-installation and unload recovery.
- Keeps valid preprocessing progress when long-conversation request prefixes grow, instead of repeatedly clearing snapshots or cancelling waiting work. Manual preparation and Auto Compact share the same recovery behavior.
- Uses the native reader's actual file target, permissions and version for context_view, batch file views and code_search instead of interpreting display paths as filesystem paths.
- Isolates private test-browser credentials and fixes first-page readiness and stop/failure cleanup while retaining website testing, screenshots and WebGL.
- Prevents duplicate conversations after lost web-migration receipts, preserves loaded attachments and completes outstanding writes before reporting failures, with bounded attachment concurrency.
- Prevents rewind from overwriting files changed during recovery and fixes special filename comparisons and conversation event sequence checks.
- Fixes command cleanup after extension shutdown or request cancellation, concurrent configuration updates and MCP configuration ownership.

### Improvements

- Shows actual preprocessing budget reasons and cumulative progress, and updates source information and bilingual component documentation.

## 安装 / Installation

在 **插件 → 添加插件** 使用与当前 DSH 完整版本一致的固定包，保留原 profile、配置和数据，待任务结束后重启。共装 Theme 的 rc.2 用户同时升级 Theme 至 0.2.2。

In **Plugins → Add plugin**, use the fixed package matching the complete DSH version. Preserve the profile, settings and data, and restart after active tasks finish. On rc.2, also update a co-installed Theme plugin to 0.2.2.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.2 | [OMD 0.99.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.2/oh-my-dsh-0.2.1-rc.2.omd.0.99.2.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.2/SHA256SUMS) |
| 0.2.1-rc.1 | [OMD 0.99.2](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.2/oh-my-dsh-0.2.1-rc.1.omd.0.99.2.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.2/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.99.1 · DSH 0.2.1-rc.1 / 0.2.1-rc.2

[中文](#zh-0991) | [English](#en-0991)

<a id="zh-0991"></a>

## 中文

### 问题修复

- 修复 OMD 仍接旧版 BTW 的集成遗漏，统一使用自有 DSH BTW 的服务端与原生弹窗，删除旧插件、适配层和旧界面入口。
- 修复匹配的独立与内置 BTW 共装时可能重复注册服务和界面的问题；停用一方不会中断另一方，最后一个入口退出才清理请求与界面。

### 体验优化

- `/btw` 在主输入框上方打开旁聊弹窗，支持历史、追问和独立停止。关闭弹窗保持回答，停止按钮只取消旁聊；最近 20 次旁聊保存在当前窗口内存，刷新后清空，不写入主对话或 Dream。

### 其他变更

- 核对内置插件与独立源码、Theme／Glyph 共享文件，修正架构、使用、开发、安装入口及来源声明中的旧版本和过时状态。
- 内置 DSH BTW 0.1.2；OpenCU 保持 2.0.7。保留现有用户数据；固定构建继续分别匹配 DSH rc.1／rc.2。

<a id="en-0991"></a>

## English

### Bug Fixes

- Replaces the obsolete BTW integration with the maintained DSH BTW server and native popover. Removes the previous plugin, adapter and UI entry.
- Matching standalone and embedded BTW entries share service and UI registrations. Disabling one owner preserves the other; the final owner releases requests and UI resources.

### Improvements

- `/btw` opens a side-chat popover above the main composer, with history, follow-ups and independent cancellation. Closing keeps the answer running; Stop cancels only side chat. The latest 20 exchanges remain in window memory and clear on reload without entering the main conversation or Dream.

### Other Changes

- Checks embedded plugin sources and shared Theme/Glyph files, and corrects outdated versions and release status in architecture, usage, development, installation links and source notices.
- Bundles DSH BTW 0.1.2 and retains OpenCU 2.0.7. Existing user data is preserved; separate packages target exact DSH rc.1 and rc.2 hosts.

## 安装 / Installation

在 **插件 → 添加插件** 使用与当前 DSH 完整版本一致的固定包；保留原 profile、配置与数据，待任务结束后重启。已共装独立 BTW 的 rc.2 用户同时升级到 BTW 0.1.2。旁聊取消使用弹窗的停止按钮。

In **Plugins → Add plugin**, use the fixed package matching the complete DSH version. Preserve the profile, settings and data, and restart after active tasks finish. On rc.2, update a co-installed standalone BTW to 0.1.2. Cancel side chat with its Stop button.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.2 | [OMD 0.99.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.1/oh-my-dsh-0.2.1-rc.2.omd.0.99.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.1/SHA256SUMS) |
| 0.2.1-rc.1 | [OMD 0.99.1](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.1/oh-my-dsh-0.2.1-rc.1.omd.0.99.1.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.1/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md)

---

# OMD 0.99.0 · DSH 0.2.1-rc.1 / 0.2.1-rc.2

[中文](#zh-0990) | [English](#en-0990)

<a id="zh-0990"></a>

## 中文

0.99.0 汇总自公开版 0.18.8 以来的功能与改进。本版为正式发行；此前 0.19.0 草稿不作为安装入口。

### 新增功能

- **上下文优化与原文档案**：默认精简受支持的只读工具结果；重复文件读取可复用本次请求中已有的完整基线。工具卡片提供“查看原文”，支持开头、结尾、行号、搜索与连续翻页，原文档案可导入、导出并随合法会话分支回查。
- **按需发现与内容视图**：`tool_find` 查找当前会话有权使用的可选工具；`context_view` 提供文件、网页及原文的读取、提纲和查询视图；`code_search` 支持 16 种随包语法的 AST 模式搜索，与 CodeGraph 索引和关系查询配合使用。
- **可选 Billion Context 压缩**：按会话选择 OMD 或 BC 管理上下文压缩，保留 Dream、归档、原文与附件回查、任务、人格、侧问、分支与回退。当前 BC 接线适配 DSH 0.2.1-rc.2／billion-context 0.1.202。
- **人格管理**：将身份与人格、语言风格、沟通方式、回答呈现分为四个模块，支持多个预设、复制修改、JSON 导入导出和 AI 创作提示词；可在主会话中继承全局、选择独立人设或关闭人格。
- **临时侧栏聊天**：`/侧栏` 使用当前模型开启独立文字讨论，关闭时停止并清空；`/侧栏（网页版）` 使用 DeepSeek 临时网页会话，关闭时删除对应官网对话，失败可重试。
- **完整回合撤回**：内置 DSH Rewind，提供消息旁撤回、空闲时双击 Esc、`/rewind` 和 `/undo`。确认后原地回退对话与已有检查点的文件修改，文字、图片和文件回填草稿；外部文件冲突保留现场，旧消息没有文件检查点时明确限定为对话回退。
- **扩展管理**：在插件页集中管理 Skill、MCP、指令文件、自定义命令与 Hooks，提供来源分组、服务器和工具开关、文件编辑、命令模板及 Hook 试运行记录。
- **Glyph 动态字符外观**：新增立体字符鲸鱼、局部扰动与波纹、字符控件和思考强度联动。可与 DSH 原生及另外四套主题切换，配合 29 套配色；已有外观偏好保留。
- **dsh-ops 接入**：第三方功能页提供匹配宿主的固定兼容包，署名原作者 T-Auto；支持文件、文档、命令和按需工具能力，PTC 可使用类型化工具及后台任务查询、输出与取消。

### 体验优化

- 提示词优化统一到一个 **✨** 入口：悬停展开，点击切换每次发送前自动轻润色；浮层保留模式、要求预设、手动开始／停止及版本操作，支持键盘进入与退出。
- 设置集中到一页，第三方功能使用独立子页；人格编辑对象与全局选择分开，会话设置和保存错误保持清晰。Ultra 记住子模式，Agent Team 随宿主原生能力可用，运行中变更在下一轮生效。
- 记忆范围移入主会话的权限菜单，首次发送后显示固定范围；人格选择与文件权限各自生效。Dream 设置回到统一设置页，历史加载条数移至“高级 → 其他”，版本与扩展更新集中在“关于”。
- 来源入口合并原生附件、OpenCU 网页、交付文件和 WebMCP 记录；保留已有来源标签页。控制台刷新保持当前阅读状态，Escape 只关闭最上层，BT 提醒使用原生勾选项。
- 减少长会话中的重复布局、外观扫描和不必要的初始客户端加载；Glyph 复用形变与遮挡计算，保留正文、动画、滚动、选中和输入行为。
- 监控概览复用用量、归因、计价和筛选结果，价格改变后更新计算；保留调用顺序、分页详情和未知用量的区分。
- OpenCU 复用已交付监看图片、活动监测脚本和同次目标描述，明确目标选择避免重复发现；worker 进度只传新增显示文本，保留完整 AX、最终输出、附件与界面历史。
- OpenCU 将连续浏览器预览合成移出 UI 线程，只在停靠交接等需要时读取浮动窗口图片；只请求截图时避免多余无障碍处理，按需观察仍保留完整 AX 和详情。图片基线丢失或窗口重载后恢复完整画面。

### 问题修复

- 修复 Glyph 在工作台放大、浮窗移动／动画和关闭后残留字符或分隔线的问题；背景字符避让内嵌原生预览，隐藏控件、图标与点击光圈及时清除，停用后立即清空画布。
- 修复独立聊天首次发送／新建草稿的服务作用域错误，以及切换会话时目录准备未及时取消的问题；保留草稿、附件和已获宿主接纳的发送结果。
- 修复模型与 Ultra 保存准备期间的并发变更、能力失效及失败后旧选择残留；保存结束核对当前状态，显式重试，不自动重放失败写入。
- 修复临时聊天发送、关闭和清理之间的竞态；网页聊天恢复独立脚本执行和原生窗口拖动行为。
- 修复原文保存／恢复、Dream 来源替换／撤回和上下文压缩事务的生命周期问题；写入失败保留原资料，已完成的部分成果和可重试状态继续保留。
- 修复设置与排队压缩尚未持久化就生效、取消后误丢队列，以及关闭整理时的释放问题；明确保存成功后再发布状态，Auto Compact 和手动整理继续使用一致的原文与事务边界。
- 修复旧会话迁移对同路径恢复文件的错误缓存，以及来源替换后 Dream 继续引用旧材料的问题；迁移记录、原始日志与失败恢复信息保留。
- 修复任务验证工作目录漂移、后续取消丢失前序结果和旧结果覆盖新任务；按真实执行状态记录证据。修复 CodeGraph 就绪后不刷新及退出清理问题。
- OpenCU 修复目标替换、浏览器恢复、挂起读取与输入释放之间的冲突，贯通扩展选择／聚焦取消；停止失败保留再次释放的机会，空闲会话退出也处理尚未确认释放的输入。
- OpenCU 在工具单元失败前收尾已派发调用，避免失败结果返回后遗留请求继续改变目标。目标发现、选择、恢复和扩展读取的取消按各自所有者隔离，迟到回执不覆盖新绑定。
- 改进 Windows 控件所属窗口校验、原生读树超时与授权等待诊断；修复顶栏拖动、侧栏分隔线及用量图悬停对布局的影响，并隔离可选组件启动失败。
- 插件安装／更新／停用依据原生管理器的实际回执展示状态，拒绝、失败与需重启不再混为成功；宿主适配在真实激活完成后确认设置，失败可用原值重试。

### 其他变更

- **独立插件架构**：Workflow、Rewind、Persona、Extensions 和 DeepSeek Workbench 各自承担执行、恢复、人格、扩展接入与网页工作台职责，拥有独立插件入口。OMD 组合这些能力；主题插件提供主题管理与 Glyph 字符外观。[完整架构与发行状态](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/architecture.md)。
- **共装与生命周期**：匹配的内置／独立入口协调服务和界面归属，避免重复工具与按钮；停用一方保留仍启用方的能力。基础对话先建立，可选增强按独立作用域挂载，缺依赖或启动失败时保留基础会话与恢复提示。
- **数据与状态归属**：人格迁移到按 profile 保存的独立数据；撤回备份、工作流预算与项目脚本、网页导入各自保留。任务从原生 `todo/write` 恢复，监控从实际调用回执派生，工具精简视图保留可回查原文；完整备份需覆盖这些数据。
- **构建与交付**：源码主线不跟踪完整客户端编译产物，普通更新安装固定 Release 工件；体积较大的主题资源、Glyph 和 OpenCU 客户端能力按需加载。保留必要来源、许可和宿主依赖，不再提供旧 alpha／0.2.0 的当前构建入口。
- 包、预设与数据入口统一为 **oh-my-dsh**，升级自动迁移已有配置与会话，保留模型、凭据、附件、第三方插件和用户数据。见[包名迁移说明](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/upgrade.md#package-name)。
- 内置 OpenCU 2.0.7，整合质量、取消与传输改进。dsh-ops 固定上游 0.4.1；原生工具替换、OPS 面板与 TUI 入口默认关闭，停用保留数据。
- 分别准备精确匹配 DSH 0.2.1-rc.1／rc.2 的包。完整内置浏览器、批注和原生监看继续需要对应宿主适配；BC 的已适配范围见上文。

<a id="en-0990"></a>

## English

Version 0.99.0 brings together the changes since public release 0.18.8. This is a formal release; the earlier 0.19.0 drafts are not installation targets.

### New Features

- **Context optimization and original-result archives**: shortens supported read-only tool results by default, reusing a complete file baseline only when it remains in the current request. Tool cards offer **View original** with head/tail, line ranges, search and continuous paging. Evidence archives support import, export and recall from legitimate conversation branches.
- **On-demand discovery and content views**: `tool_find` locates optional tools available to the current session; `context_view` offers raw, structured, article, outline and query views of files, pages and saved originals; `code_search` provides AST patterns across 16 bundled grammars alongside CodeGraph's index and relationship queries.
- **Optional Billion Context compaction**: choose OMD or BC per conversation while retaining Dream, archives, original and attachment recall, tasks, personalities, side questions, branches and rewind. The current BC integration targets DSH 0.2.1-rc.2 with billion-context 0.1.202.
- **Personality management**: separate identity, language style, communication and answer presentation; manage presets, duplicate and edit them, import/export JSON and use an AI creation prompt. Main conversations can inherit the global personality, select their own or turn it off.
- **Temporary sidebar chats**: `/侧栏` starts an independent text conversation using the current model and clears it when closed. `/侧栏（网页版）` opens a temporary DeepSeek website conversation; closing deletes that website conversation, with retry on cleanup failure.
- **Complete turn rewind**: includes DSH Rewind with message actions, double Escape while idle, `/rewind` and `/undo`. Confirmation rolls back the conversation in place and restores checkpointed file changes, returning text, images and files to the draft. External file conflicts preserve the current state; older turns without file checkpoints explicitly support conversation-only rollback.
- **Extension management**: manage skills, MCP, instruction files, custom commands and hooks from the plugin page, including source groups, server/tool switches, file editing, command templates and hook trial-run history.
- **Glyph character appearance**: a three-dimensional character whale, local ripples, character controls and reasoning-intensity effects. Switch between Glyph, native DSH and four other themes, with 29 palettes and retained appearance preferences.
- **dsh-ops integration**: install a fixed compatibility package for the matching host from Third-party features, crediting T-Auto. It provides file, document, shell and on-demand tool capabilities; PTC supports typed tools and background-job listing, output and cancellation.

### Improvements

- Unifies prompt optimization behind **✨**: hover to open the panel and click to toggle automatic light polishing before each send. Modes, saved requirements, manual start/stop, versions and keyboard navigation remain available.
- Consolidates settings into one page with a separate third-party page. Personality editing stays separate from the global selection. Ultra remembers its submode, follows native Team availability and applies changes on the next turn.
- Moves memory scope into the main-session permissions menu, showing the fixed scope after first send. Personality and filesystem permissions remain separate. Dream settings use the unified page, history page size moves to Advanced → Other, and versions/feature updates are grouped under About.
- Unifies sources across native attachments, OpenCU pages, delivered files and WebMCP records while retaining saved source tabs. Console refresh preserves reading state, Escape closes only the top layer, and BT reminders use native checked items.
- Reduces repeated long-history layout, appearance scans and initial client loading. Glyph reuses deformation and occlusion calculations while retaining content, animation, scrolling, selection and input.
- Reuses monitoring usage, attribution, pricing and filter calculations, refreshing costs when prices change while preserving call order, detail pagination and unknown-usage semantics.
- OpenCU reuses delivered preview images, installed activity scripts and same-request target metadata; exact target selection avoids repeated discovery. Worker progress transfers newly appended display text while retaining complete AX, final outputs, attachments and UI history.
- Moves continuous browser-preview composition off the UI thread and reads floating-window images when needed for dock handoffs. Screenshot-only observation avoids unnecessary accessibility processing; AX/detail requests retain their information. Lost image baselines and window reloads restore full frames.

### Bug Fixes

- Fixes lingering Glyph characters and dividers when expanding the workbench or moving, animating and closing floating panels. Background characters respect embedded native previews; hidden controls, icons and click rings are cleared, and disabling Glyph immediately clears its canvas.
- Fixes service-scope failures during projectless first-send/draft creation and cancels remaining directory preparation when navigating away, preserving drafts, attachments and messages already accepted by the host.
- Handles concurrent model/Ultra changes, unavailable capabilities and stale choices after failed saves. Reconciles state after saving and supports explicit retry without replaying failed writes automatically.
- Fixes temporary-chat send/close/cleanup races, restores standalone webpage scripts and uses native drag behavior for web-chat headers.
- Fixes original-result publication/restoration, Dream source replacement/withdrawal and context-transaction lifecycle issues, retaining original material, completed progress and retryable state when writes fail.
- Fixes settings and queued compaction taking effect before persistence, queues lost on cancellation and cleanup during shutdown. State is published after successful persistence; Auto Compact and manual processing retain consistent original-data and transaction boundaries.
- Fixes stale migration caches after restoring files at the same path and Dream retaining replaced source material. Migration records, original logs and failure-recovery information are preserved.
- Keeps task verification tied to its starting directory, retains earlier results after cancellation and prevents old results from overwriting edited tasks. Fixes CodeGraph refresh and shutdown cleanup.
- OpenCU handles replaced targets, browser recovery, stalled reads and input release together, including cancellation through extension selection/focus. Failed stops retain release responsibility for an explicit retry, including idle-session shutdown.
- Settles dispatched computer calls before returning a failed cell, preventing leftover requests from changing targets after failure is reported. Discovery, selection, recovery and extension-read cancellation retain owner isolation; late receipts cannot replace a newer binding.
- Improves Windows control/window ownership checks, native-tree timeout and approval-wait diagnostics; fixes titlebar dragging, sidebar resizing and usage-chart hover layout, and isolates optional-component startup failures.
- Uses actual native-manager receipts for install/update/disable status, distinguishing rejection, failure and restart-required outcomes. Host adapters acknowledge settings after real activation and allow retrying unchanged values after failure.

### Other Changes

- **Independent plugin architecture**: Workflow, Rewind, Persona, Extensions and DeepSeek Workbench own execution, recovery, personalities, extension access and the web workspace through separate plugin entries. OMD composes these capabilities; the theme plugin provides theme management and Glyph character appearance. [Architecture and release status](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/architecture_EN.md).
- **Coinstallation and lifecycle**: matching embedded/independent entries coordinate service and UI ownership, avoiding duplicate tools and controls. A still-enabled owner retains the capability. Core conversations start first; optional features mount in separate scopes, preserving basic conversations and recovery notices on startup failure.
- **Data and state ownership**: personalities migrate into profile-scoped storage; rewind backups, workflow budgets/project scripts and website imports retain their locations. Tasks restore from native `todo/write`, monitoring derives from actual receipts, and compact tool views retain retrievable originals. Full backups include these stores.
- **Build and delivery**: the source branch no longer tracks complete compiled client artifacts; normal updates install fixed Release assets. Large theme resources, Glyph and heavier OpenCU capabilities load on demand. Required provenance, licenses and host dependencies remain; current build targets no longer include old alpha/0.2.0 hosts.
- Unifies the package, preset and data entry points under **oh-my-dsh**, automatically migrating existing configuration and conversations while retaining models, credentials, attachments, third-party plugins and user data. See the [package migration guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/upgrade_EN.md#package-name).
- Bundled OpenCU 2.0.7 includes quality, cancellation and transport improvements. dsh-ops pins upstream 0.4.1; native-tool replacement, its panel and TUI entry remain off by default. Disabling retains data.
- Separate packages are provided for the exact DSH 0.2.1-rc.1 and rc.2 versions. Full embedded browsing, annotations and native monitoring still require matching host adapters; BC support is scoped above.

## 安装 / Installation



打开 **插件 → ＋ 添加插件**，使用与当前 DSH **完整版本**一致的包；保留原 profile、配置和数据，等任务结束后重启对应实例。Open **Plugins → Add Plugin**, match the **complete DSH version**, retain the existing profile and data, and restart the instance after active tasks finish.

| DSH | 固定安装包 / Fixed package | SHA256SUMS |
| --- | --- | --- |
| 0.2.1-rc.2 | [OMD 0.99.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.0/oh-my-dsh-0.2.1-rc.2.omd.0.99.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.2.omd.0.99.0/SHA256SUMS) |
| 0.2.1-rc.1 | [OMD 0.99.0](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.0/oh-my-dsh-0.2.1-rc.1.omd.0.99.0.tgz) | [SHA256SUMS](https://github.com/gulagala001/oh-my-dsh/releases/download/v0.2.1-rc.1.omd.0.99.0/SHA256SUMS) |

[安装指南](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install.md) · [Installation guide](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/install_EN.md) · [升级与包名迁移](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/upgrade.md#package-name) · [Upgrade and migration](https://github.com/gulagala001/oh-my-dsh/blob/main/docs/upgrade_EN.md#package-name)

---

## 0.18.8（DSH 0.2.1-rc.1 / rc.2）

- 修复 `/btw` 侧问在 DSH 0.2.1 rc.1／rc.2 上启动失败（`ctx.subagents.start is not a function`）：宿主已移除一次性 fork 入口，改用 `startActivation` 以调用方交付启动原生 fork 子会话，答案只回到指令结果，取消时结束子运行。
- 其他功能与内置 OpenCU 2.0.6 不变。

- Fixes `/btw` side questions failing to start on DSH 0.2.1 rc.1/rc.2 with `ctx.subagents.start is not a function`: the one-shot fork entry no longer exists, so the native fork sub-context now starts through `startActivation` with caller delivery, keeps its answer in the command result, and ends the child when cancelled.
- No other functional or bundled OpenCU changes.

## 0.18.7（DSH 0.2.1-rc.1 / rc.2）

- 内置 OpenCU 2.0.6，为真实 REA 地址建议补齐当前会话的 ThreadScope／RouteScope，修复建议入口触发的 `Missing scope instance`。
- 保留地址建议选择、Escape 关闭和后续编辑，以及 DSH 原生输入与既有配置。

- Bundles OpenCU 2.0.6 with the current conversation's ThreadScope/RouteScope for the original REA address suggestions, fixing `Missing scope instance` in that suggestion entry.
- Preserves suggestion selection, Escape dismissal, continued editing, native DSH input and existing preferences.

## 0.18.6（DSH 0.2.1-rc.1 / rc.2）

- 默认直接复用 DSH 原生主题，移除独立默认皮肤对侧栏、顶栏、输入区、消息和过程区的额外视觉覆盖。
- 通用按钮、输入、选择器、开关、复选框、版本弹窗、状态标签、图标和上下文折叠使用 DSH 真实组件与必要薄适配。
- 保留四个可选主题及独立配色、背景、高级定制，兼容已有 `default` 设置；保留模型／Ultra、BT、记忆／Dream、优化器、控制台、总览、子会话和电脑操作。
- 保留现有配置、历史、附件、用户数据和第三方插件；内置 OpenCU 继续为 2.0.5，宿主不变。

- Uses the native DSH theme directly by default, removing extra visual overrides from the sidebar, header, composer, messages and process area.
- Shares real DSH controls, dialogs, status tags, icons and context disclosure rows through thin adapters.
- Preserves the four optional themes, palettes, backgrounds, advanced preferences and existing `default` settings, along with all functional extensions and third-party plugins.
- Keeps bundled OpenCU 2.0.5 and the matching host unchanged.

## 0.18.5（DSH 0.2.1-rc.1 / rc.2）

- 内置 OpenCU 2.0.5，修复 macOS 后台鼠标事件缺少目标窗口身份和局部坐标导致点击无效的问题，保留请求的修饰键与输入释放机制。
- 原生光标限制在目标窗口范围并跟随其层级，窗口被遮挡时光标也被遮挡；隐藏或移动目标后清除旧光标。
- 预览悬浮窗跟随 DSH 主窗口层级，任务更新、重新显示和转移动画不会将其独立提升为全局置顶。

- Bundles OpenCU 2.0.5 with correctly bound macOS background pointer events, preserving requested modifiers and input release.
- Clips the native cursor to its target window and follows its stacking order, hiding stale cursors when the target hides or moves.
- Keeps preview windows at their DSH owner's stacking level during updates, display and transfer animations.

## 0.18.4（DSH 0.2.1-rc.1 / rc.2）

- 2026-10-19 同版本修订：修复 Todo／验证工具在原生函数调用中因参数 schema 顶层不是 object 而被模型服务拒绝；保留 TypeScript／Python SDK 参数说明和每种操作的执行前校验。此前下载本版的用户需重新安装更新后的包。
- 恢复原 Workflow 的 Ultra 投入要求，将独立方案比较、多角度调查、迭代完善和覆盖说明完整共享到三种模式；明确所有参与代理负责实现至完成，不固定人数或流程。
- 修复本地搜索程序执行权限及 Todo／验证工具的 TypeScript 参数投影。
- 内置 OpenCU 2.0.4，补齐断线释放回执、旧连接明确确认恢复及冷启动恢复。

## 0.18.3（DSH 0.2.1-rc.1 / rc.2）

- Ultra 的 Workflow、Agent Team、自由共用同一质量与主动性要求；实质任务默认及时委派并持续完善，只区分协作方式，不固定人数或流程。
- 修复 Dream 项目／全局记忆重建时旧消费进度导致后续来源遗漏的问题。
- 内置 OpenCU 2.0.3：JavaScript 同步超时可终止，取消和重置隔离迟到结果，原生组合键保留已有持键。
- 整合会话热替换消费门控、文档保存排空与断线恢复的生命周期修复。

- Ultra Workflow, Agent Team and Free share the same quality and initiative requirements while retaining their own collaboration methods, without fixed team sizes or phases.
- Fixes stale consumption progress during project/global memory rebuilds.
- Bundles OpenCU 2.0.3 with terminable JavaScript execution, cancellation/reset isolation and held-key protection.
- Includes conversation hot-reload gating and document save/disconnect lifecycle fixes.

## 0.18.2（DSH 0.2.1-rc.1 / rc.2）

### 问题修复

- 后台进程页恢复 DSH 原生紧凑列表、任务分组、折叠与停止按钮；长命令单行截断，输出按需展开。修复原生插件重载后后台进程、Team 和 Workflow 总览样式丢失。
- 修复 Ultra 已保存子模式恢复、当前与下一轮状态显示，以及保存完成前读取旧设置的问题。
- 修复会话卸载时共享输入服务的生命周期与原生模型标签槽位归属，保留第三方控件和模型名称显示。
- 内置 OpenCU 2.0.2：审批绑定最终操作目标与身份；停止操作能取消控制器、macOS 只读观测和浏览器扩展观测，并释放输入。
- 固化 OpenCU 两套匹配宿主的 SDK／前端依赖锁，构建与安装包保持一致。
- 修复 Chrome／Edge 连接页说明被压成单字列，以及子智能体详情返回时新增标签的问题。
- Ultra 自由／Agent Team 与预算提醒统一使用英文指令；人格提示、提示词优化器、界面与用户输入保留原样。

### Bug fixes

- Restores the native DSH background-job list, compact grouping, collapse controls and stop buttons. Long commands stay on one line and output expands on demand. Overview styles survive native Jobs, Team and Workflow plugin reloads.
- Fixes saved Ultra submode restoration, current-versus-next-turn state and reads racing pending saves.
- Fixes shared input-service disposal and native model-label slot ownership while retaining third-party controls.
- Bundles OpenCU 2.0.2 with approval bound to the final target and identity, cancellable controller/macOS/browser observations, and input release on stop.
- Locks the matching OpenCU SDK and frontend dependencies for each host build.
- Fixes collapsed Chrome/Edge connection instructions and extra tabs when returning from a subagent detail.
- Uses English instructions for Ultra Free/Agent Team and budget reminders. Personality prompts, the prompt optimizer, UI and user content remain unchanged.

Separate packages target the complete DSH versions 0.2.1-rc.1 and 0.2.1-rc.2. Full desktop CU still requires matching host adapters.

## 0.18.1（DSH 0.2.1-rc.1 / rc.2）

[中文](#zh) | [English](#en)

<a id="zh"></a>

## 中文

本次更新包含自 0.17.4 以来的改进，并修复 0.18.0 的预设入口回归。0.18.0 已撤回，请直接使用 0.18.1。

### 新增功能

- 新增可选的记忆预处理缓存开关，位于“常用 → 预处理范围”，默认关闭；开启后复用成功主请求的前缀与模型路由。
- Ultra 提供 Workflow、Agent Team、自由三种子模式。首次默认自由；旧 Pro 设置迁移为 Workflow，Agent Team 仍遵循 DSH 原生开关。
- 扩充原生会话总览，集中查看产出、来源、后台命令、工作流、子智能体和电脑操作；子智能体可直接进入右侧真实会话。

### 体验优化

- Ultra 开启后可立即选择子模式，保存中的切换按顺序处理；跨工作区转交保留模式与已保存的子模式。
- 减少正文和右侧面板变化引发的无关侧栏扫描，以及预算结算的重复写入；保留同步落盘和失败恢复。
- Auto Compact 在同一批同步处理中复用上下文索引，异步边界后重新读取；子会话隐藏只适用于主会话的设置。

### 问题修复

- 修复预设选择器和会话标题旁预设名称消失：先建立原生扩展槽，再开放会话服务；服务就绪后才挂载会话内容。
- 修复打开子智能体或代码预览时会话正文横移、遮挡，以及内置与独立 OpenCU 共装时的总览组件归属冲突。
- 修复默认可见审批、取消及停止后的输入释放；恢复 Web CU 扩展连接与中断后的操作链路。
- 修复 Purge 共存时 shell 的 file URL 注册识别；重新加载后台任务服务后重新绑定其设置归属。
- 内置 OpenCU 修复高分屏图像批注坐标与 SVG 批注导出。计划模式只在明确 approved: true 时退出，工具提示遵循实际 programFormat。

### 其他变更

- 内置 OpenCU 2.0.1，MCP client 更新至 2.2.0。安装指南提供“复制给 AI”和“添加插件”两种路径。
- 分别提供匹配 DSH 0.2.1-rc.1 与 rc.2 的构建。完整内置浏览器和原生监看仍需对应宿主适配；插件不会自动替换宿主。

<a id="en"></a>

## English

This release includes the changes since 0.17.4 and fixes the missing preset controls in 0.18.0. The withdrawn 0.18.0 release is superseded by 0.18.1.

### New Features

- Optional memory preprocessing cache under General → Preprocessing scope. It is off by default and can reuse the prefix and model route from a successful main request.
- Ultra now offers Workflow, Agent Team and Free modes. Free is the initial default; legacy Pro selections migrate to Workflow, and Agent Team follows the native DSH setting.
- The native session overview brings together outputs, sources, background commands, workflows, subagents and computer activity. Subagent entries open their real conversations in the right pane.

### Improvements

- Ultra submodes are immediately selectable when enabled, with saves processed in order. Workspace transfers retain the mode and saved submode.
- Reduces unrelated sidebar scans and duplicate budget writes while retaining durable accounting and failure recovery.
- Auto Compact reuses its context index within a synchronous batch and refreshes it after asynchronous work. Main-session-only settings stay hidden in child conversations.

### Bug Fixes

- Restores the preset selector and preset name beside the session title. Native slots are declared before the conversation service becomes available, and session content waits for service readiness.
- Fixes displaced or clipped conversation content when opening subagents or code previews, and resolves overview ownership conflicts between bundled and standalone OpenCU.
- Fixes visible approval handling, cancellation and input release on stop, plus extension reconnection and recovery in Web CU.
- Fixes shell file-URL registration with Purge and rebinds background-job settings after the job service reloads.
- Bundled OpenCU fixes high-DPI annotation coordinates and annotated SVG export. Plan mode exits only with explicit approved: true, and tool instructions follow the actual programFormat.

### Other Changes

- Bundles OpenCU 2.0.1 and updates MCP client to 2.2.0. Installation guides cover both AI-assisted setup and the Add Plugin dialog.
- Separate builds target DSH 0.2.1-rc.1 and rc.2. Full embedded-browser and native-monitoring surfaces still require matching host adapters; installing a plugin does not replace the host.

## 0.18.0（已撤回；DSH 0.2.1-rc.1 / rc.2）

2026-10-18 因预设选择入口缺失撤回两套发行，安装入口已恢复为上一版。以下为撤回版本的变更，不代表重新发布。

- 新增默认关闭的记忆预处理缓存开关，整合 Ultra 子模式与原生会话总览。
- 修复审批、Web CU 停止与恢复、Purge shell 注册兼容、子智能体／代码预览导致会话横移。
- 内置 OpenCU 2.0.1，修复图像批注错位与 SVG 批注导出；Ultra 切换时即可选择子模式。
- 更新 MCP client 至 2.2.0；安装指南同时提供可复制给 AI 的完整指令和“添加插件”固定链接。

## 0.17.4（DSH 0.2.1-rc.1 / rc.2）

- 修复输入栏同时显示“OMD 思考强度”和原生模型按钮的问题，恢复合并的模型与思考强度入口。
- 兼容官方模型标签子槽，保留第三方模型控件的优先级和原生子槽归属。

## 0.17.3（发行版；DSH 0.2.1-rc.2）

- 对齐官方 `687f282e` 的精确 SDK、组件快照与依赖锁，保留原生 DeepSeek Search／Fetch API 与设置入口。
- 内置 OpenCU `2.0.0`，整合最新悬浮监看异步采集／隐藏修复，以及截图重试、后台按钮和签名 Helper 执行权限修复。
- 将当前未提交功能、性能成果和新版中英文介绍／视觉素材一并收拢；IUI `1.0.9`、OMAA `0.15.3` 配套独立发行。
- 仅做必要构建、类型与发行文件核对；未公开发布或部署，不改当前 DSH。

## 0.17.2（本地候选；DSH 0.2.1-rc.1）

- 对齐官方 rc.1 SDK、Chat／Conversation／宿主组件、Cordis `4.0.5`、Schemastery `3.18.5` 和依赖锁，不放宽版本检查；保留旧宿主独立构建入口与历史工件。
- 适配新版语义草稿和命令 chip 恢复，保留引用、附件及失败发送；Workbench 桥接保留当前 CU 异步释放保护。
- 内置 OpenCU `0.1.2`，与独立包使用同份完整核心及真实 REA 前端；IUI `1.0.8`、OMAA `0.15.2` 使用各自匹配 SDK 与锁。
- 当前版本尚未公开发布。

## 0.17.1（本地候选；DSH 0.2.0-rc.2 / 0.2.1-alpha.3）

- 保留 0.17 非 CU 成果，分别使用匹配 SDK、Cordis、Schemastery、官方 Chat/Conversation 组件与冻结锁构建；宿主差异集中管理。
- 对接 alpha.3 原生 Jobs、Loader 热替换及工作流身份；保留后台投递、草稿恢复、journal/resume、预算和 continuable 子代理增强。
- 内置新版 OpenCU 0.1.1；独立与共装复用相同核心，真实 REA 组件和各平台源码保留，桌面功能须使用匹配 OpenCU 宿主适配。
- 保留 OMAA 可选增强、独立基础预设、工作流组合及前端所有权。IUI 与 OMAA 独立发行，不塞入 OMD 包。
- 右侧栏 OMD 四页合并为单入口“OMD 控制台”：概览、上下文、记忆、调用日志、后台日志，窄栏顶部标签、宽栏／全屏左侧导航；任务证据改由 BT 菜单“查看任务证据”打开，旧标签自动转到对应分区。只用原生右侧栏注册与插槽，不改 DSH 预构建组件。
- 输入框下方信息栏：按宿主自带 id 同 id 替换统计项（alpha.3 `activity`／`usage`，rc.2 `stats`），读数、格式与“简洁／详细”设置同原生；弹窗加 OMD 后台另计用量和控制台跳转。新增“上下文整理”项（整理中、可替换预计与一键应用）和 Dream 作业项。
- 监控账本新增后台事件表（只加表，schema 版本不变）及 `/oh-my-dsh/api/monitor/events`、`/monitor/live`；上下文视图新增已准备替换与 `/compact-p` 的预计节省；趋势按宿主本地时间补齐空档。
- Auto Compact：按当前上下文 token 阈值（默认关，预填 400k）立即准备并应用，支持“摘要＋资料／仅摘要”。
- 当前版本尚未公开发布。

## 更早版本 / Earlier releases

0.17 之前的版本见 [GitHub Releases](https://github.com/gulagala001/oh-my-dsh/releases)。Earlier versions are listed on GitHub Releases.


# OMD 未发布 / Unreleased · DSH 0.2.1-rc.3

[中文](#zh-unreleased) | [English](#en-unreleased)

<a id="zh-unreleased"></a>

## 中文

### 问题修复

- 统一请求计量与用量回执；修复压缩后旧计量残留、预处理字节门槛、缓存快照阻塞及预算少记。原生兜底支持小窗口和受预算约束的分段摘要。

<a id="en-unreleased"></a>

## English

### Bug Fixes

- Unifies request measurement and usage receipts; fixes stale post-compaction accounting, byte-based preparation gates, snapshot-dependent stalls and undercounted budgets. Native fallback supports small windows and bounded segmented summaries.

## 安装 / Installation

适用宿主 / Target host: **DSH 0.2.1-rc.3**。本节改动尚未发布安装包。 / No installation artifact has been published for these changes.
