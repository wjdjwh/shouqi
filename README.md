# Shouqi · 收齐

**Collect Excel files from multiple teams. Find missing submissions and conflicting IDs, then recheck every team when one file changes.**

[Try it in English](https://wjdjwh.github.io/shouqi/#en) · [中文试用](https://wjdjwh.github.io/shouqi/#zh) · [English guide](README.en.md) · [Offline downloads & videos](https://github.com/wjdjwh/shouqi/releases/latest)

Open one HTML file in your browser. No sign-up, server or analytics. Use the built-in fictional demo or [try three sample workbooks](examples/README.md). For sensitive data, use the offline copy.

![Two sample workbooks have a duplicate ID. Replacing just one clears both teams.](docs/preview.gif)

## 离线 Excel 收表验收台

[三份练习表](Excel练习/操作说明.md) · [导入说明](docs/excel.md) · [自定义模板](docs/templates.md) · [进度与隐私](docs/progress.md) · [桌面软件实测](docs/compatibility.md)

**只换了一份 Excel，为什么两个部门都通过了？**

展陈组和宣传组填了同一张领用单。宣传组改正后，展陈组的原表就能通过。收齐会重新检查整批记录，让你知道还该找谁、该改哪一格、最后汇总的是第几稿。

**下载后双击 [index.html](index.html) 就能用。** 建议用新版 Chrome 或 Edge。只有这一个 HTML 文件也能运行。打开本地文件默认中文，顶部可切换英文，已收内容保留。在线试用页由 GitHub Pages 提供，使用真实敏感文件前建议下载到本机，断网使用。

![收齐的示例批次，五个部门中一份未交，三份待改，宣传组有两行需要核对](docs/demo.png)

## 先看一次换稿会改变什么

1. 打开页面，默认是虚构的市集物资领用。点「查看重复位置」，可以定位另一张表里的冲突行。关闭定位窗口，点「查看复核单」，对比交给填表人的内容。
2. 点「接收宣传组修订稿」。**通过数从 1 变成 3**。展陈组没重交，原来的冲突也解除了。
3. 依次接收后勤组修订和志愿组补交。5 份全部通过，确认后可导出 12 行明细。

要试真正的文件导入，请照着[两部门练习](Excel练习/操作说明.md)走一遍。三份小型 Excel 涵盖说明页、跳行、乱序表头、额外列、缺数、跨表重复和修订。另附 [CSV 来稿](虚构来稿/)。

## 实际收表，从发空表到交汇总

| 工作阶段 | 在收齐里怎么做 |
| --- | --- |
| 发空表 | 新建批次，逐行填部门。选物资、报名或库存模板，也可以粘贴一行表头，设置必填项、别名、类型、范围和组合查重。下载空表发给填表人。 |
| 收文件 | 多选 XLSX、CSV、TSV，或粘贴表格。逐份确认部门、工作表、表头行和列对应。支持双层表头。遇到未识别列，勾选显示原值后核对。 |
| 追缺交 | 搜索和筛选部门。收到明确的无数据回复后，可为未交部门登记零申报，保留在清单中，汇总不加空行。工具不会发送通知。 |
| 处理重交 | 对照新旧稿，查看对其他部门的影响。换序重交和已被替换的相同稿件会被拦截。接错可撤回，整批随之重查。 |
| 次日接着做 | 手动保存 .shouqi 进度，可设置口令。重新打开页面，选「恢复进度」，核对批次、保存时间与复查结果。 |
| 完成交付 | 全部通过后导出带来源的 Excel。若接收方要求固定列，另勾选「仅模板列」并重新确认。下期选「复用本批」，只带走模板和名单。 |

<details>
<summary>查看直接读取 Excel 和模板编辑界面</summary>

![选中东区领用工作表，第 3 行为表头，保留原行号](docs/excel.png)

![新建批次，编辑字段、类型、别名和查重范围](docs/templates.png)

</details>

## 哪份文件能交给谁

| 文件 | 内容 | 建议持有人 |
| --- | --- | --- |
| 空白 Excel | 列名、填写提示和适用的简短单选列表 | 填表人 |
| 规则 JSON | 模板、别名、范围和选项 | 下次收表的负责人 |
| 复核单 TXT | 单个部门的原行、原列与问题原因，不带其他部门名或单元格原值 | 对应部门 |
| 收表清单 Excel | 部门、状态、稿次、行数、问题行数、迟交标记 | 收表人 |
| 进度 .shouqi | 名单、模板与历次接收的已映射数据 | 收表人，建议使用独立口令 |
| 汇总 Excel | 当前各稿的原值，可选带 6 列来源信息 | 有权接收整批明细的人 |

**关闭页面前务必保存进度。** 不会自动写入浏览器存储。请保留原始文件，核对输出后再自行分发。明文进度和汇总表都可能包含敏感内容。不要把真实工作簿或进度文件贴到公开问题区。

## 适用范围

- 适合已有应交名单、按同一套字段收集明细的工作。一个部门一份有效稿件。每次只接收所选工作表，换稿是整份替换。请人工核实来源、版本、迟交和内容真实性。
- 普通 .xlsx 最多 24 MiB。含公式或错误值的工作表会被拦下，建议在副本里先核对并粘贴为值。旧 .xls、宏和加密工作簿请先转换。CSV / TSV 可选 UTF-8 或 GB18030，可手动选择分号、逗号或制表符。
- 最多 100 个部门、30 个字段、每部门 8 稿、每稿 20,000 行，另有[全批及字符上限](docs/rules.md)。明细按文本导出以保留编号和字面值。运算前请仅转换要计算的列。
- 工具不负责在线填报、协同编辑、自动催收或判断业务事实。验收结果取决于所选模板和来稿。仅模板列模式不复制原工作簿的格式、公式、其他工作表或系统专用结构。

## 开发与验证

源码在 [src](src/)，无需安装依赖。本地验证使用 Node.js 26。

```sh
node build.cjs
node build.cjs --check
node --test
```

[验收规则与限制](docs/rules.md) · [手工回归路线](docs/checks.md) · [MIT 许可与沿用模块致谢](LICENSE)

如需反馈问题，请用虚构的最小样例，附浏览器版本、期待结果、实际结果和复现步骤。
