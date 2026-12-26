# Markdown In Place

在 VS Code 的 **Text Editor** 里直接看 Markdown 表格、公式、代码块、标题和分隔线。光标进入哪一块，就编辑哪一块的原文。移开光标且选区离开后，预览自动恢复。

![Mac 通过 Remote SSH 查看公式表格、分隔线、Python 围栏和行内代码](docs/formulas-and-code.png)

## 使用

在受信任的工作区打开 `.md` 文件即可。若当前是 Markdown Preview 或 Markdown Editor，可用 **Reopen Editor With → Text Editor** 切回原生文本编辑器。插件没有注册新的文件打开方式。

| 内容 | 编辑时的行为 |
| --- | --- |
| Markdown 管道表格 | 点击任意一行、用方向键移入或跨行选中，整张表格恢复源码。支持列对齐、行内代码、加粗和数学公式。带外侧竖线的表格中，公式和显式换行可以获得双倍行高。 |
| 行内公式 | 用 `$...$` 或 `\(...\)` 标记。普通公式可单独编辑。正文中的复杂分式和带框公式会和同一行的文字一起排版，点击整行即可编辑。 |
| 块级公式 | 用 `$$...$$` 或 `\[...\]` 标记，分隔符可以独占一行。光标进入任意一行即可编辑整块。 |
| 标题和分隔线 | 支持 `#` 到 `######`，以及 Markdown 识别的 `---`、`***`、`___` 和独占一行的 `<hr>`、`<hr />`。 |
| 代码块 | 支持反引号和波浪线围栏，阅读时显示语言、底色和原生语法高亮。进入任意一行即显示完整围栏。缩进代码块保留原文并加底色。 |
| 行内代码 | 显示为带底色的代码。光标或选区进入时显示反引号，可以直接修改。 |

![光标进入第 8 行后，整张表格恢复为可编辑的 Markdown 源码](docs/source.png)

## 紧凑排版和数学公式

表格后可直接接正文或另一张表，不必插入空行。没有列分隔符的正文会结束表格。新表头后跟合法的对齐分隔行时，会另起一张表。代码或公式中的竖线不会单独把正文变成行数据。这个规则只用于本插件的预览，其他 Markdown 阅读器可能把紧接的正文或下一张表合并进前一张表。

![Mac 通过 SSH 查看表格、中文分式和带框的准确率公式](docs/math-display.png)

- 独占一行的公式最多使用三倍行高，分式、矩阵和上下标会按可用空间缩放。已有多行公式使用原有行数。调整字号时，公式随编辑器一起缩放。
- 支持 `\boxed{…}`、`\fbox{…}`、`\bbox[…]{…}`、`\bm{…}`、矩阵、分段函数、多行对齐、消去线、颜色、物理符号和 `\ce{…}` 化学式。带花括号的 `\box{…}` 也可用作 `\boxed{…}` 的简写。
- 排版使用随包提供的 MathJax 数学扩展。不加载外部宏包、图片或自定义命令。主题设置覆盖 TextMate 行高时，会按当前行高排版。

[点击公式恢复源码的实测截图](docs/math-edit.png)

选区按各编辑器分别计算。可在分屏中一边编辑源码，一边对照同一份文档的渲染效果。多光标操作会显示所有涉及的块。命令面板中运行 `Markdown In Place: 切换原位渲染` 可临时查看全部源码，再运行一次恢复。开关状态会保留。

## 配合 Line Note

可与 [Line Note](https://github.com/Tlyer233/line-note) 一起使用。下图是 macOS 通过 Remote SSH 打开的测试文档。黄色气泡和第 8 行下面的笔记来自 Line Note。两个扩展分别安装。

![在加高的第 8 行下面展开 Line Note](docs/table-note.png)

## 安装

下载 [md-inplace.vsix](https://github.com/Tlyer233/md-inplace/raw/refs/heads/main/md-inplace.vsix)，在 VS Code 中运行 `Extensions: Install from VSIX...`。Remote SSH 请装在桌面客户端。已打开的窗口可用 `Developer: Reload Window` 重新加载。

本扩展使用公开的文本装饰接口，无需修改 VS Code 应用或启用实验接口。公式由随包提供的 MathJax 在本机生成，渲染时无需联网。

## 设置与边界

设置里搜索 `mdInplace`，用 `enabled` 切换全部渲染，或通过 `tables`、`math`、`headings`、`rules`、`code` 分别控制。

- 标题紧贴色条。标题、表格、公式和分隔线跟随实际行高缩放，支持滚轮调整编辑器字号。[查看缩放实测](docs/zoom.png)
- Markdown 默认关闭自动折行，超长表格、代码块和普通段落均可横向滚动。VS Code 按整个编辑器控制折行。已有的 `[markdown]` 语言设置和手动切换优先，插件不写入用户或工作区设置。
- 预览使用按源码行绘制的 SVG 装饰。复制、搜索、编辑、撤销和保存都沿用 VS Code 的 Markdown 文本。点击可进入对应源码行，列号按原文计算，视觉位置可能与源码列不完全对应。
- 表头和分隔行共用一个表头。单元格里的 `<br>`、`<br/>` 或 `<br />` 会显式分行。使用 VS Code 的 TextMate 规则为含公式或显式换行的表格数据行留出空间。切回源码时也保留这份行距，避免上下跳动。没有外侧竖线、或主题自定义规则覆盖了行高设置时，会沿用紧凑排版。行内代码中的 `<br>` 保留原文。长公式可用单独两行的 `$$` 包住正文以增加显示空间。
- 公式需使用有效的 TeX 定界符。无法解析的公式、超大表格及不完整的语法保留源码。未闭合的代码围栏也保留原文。常规段落、链接、图片和列表沿用 VS Code 原生显示。
- 插件不会编辑文档。若保存后表格空格改变，可检查现有 Markdown 格式化器和 `editor.formatOnSave` 设置。

## 开发

使用 Node.js 22.18+ 和 npm。

```sh
npm ci
npm test
npm run package
```

- [src/extension.ts](src/extension.ts) 负责选区、可见行、缓存与原生装饰。
- [src/markdown.ts](src/markdown.ts) 解析 Markdown 并记录源码位置。
- [src/render.ts](src/render.ts) 负责布局及逐行生成 SVG。
- [src/formula.ts](src/formula.ts) 负责本地 TeX 排版和无效公式回退。

项目使用 [MIT 许可证](LICENSE)。构建时汇总第三方依赖的许可证，随 VSIX 一同发布。
