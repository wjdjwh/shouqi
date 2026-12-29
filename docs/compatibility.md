# Excel and WPS round trips · 桌面表格实测

We used separate desktop spreadsheet instances on Windows to save seven fictional workbooks per application. We then ran the saved files through the same intake modules as the offline page. The tests cover these versions and samples only.

| Check | Excel Home and Student 2016, 16.0.20625.20254 | WPS Office 12.1.0.30810 |
| --- | --- | --- |
| Text IDs, 16-digit text, leap day, number fields and short dropdown | Pass | Pass |
| Literal formula-like text, escaped strings, newlines and emoji | Pass | Pass |
| Physical lines in the Chinese East sample | 4, 6, 7 | 4, 6, 7 |
| Conflicting requests and missing quantity | 3 flagged rows | 3 flagged rows |
| Encrypted session restore, replacement, then export | 6 accepted rows | 6 accepted rows |
| Reopen and re-save the result, including the header | 63/63 cells match | 63/63 cells match |
| Merged title, sparse rows, hidden data and percentage warnings | Pass | Pass |
| Six-digit, multi-section zero mask | 000020 | 000020 |

The WPS sample stored a segmented number format for an ID displayed as 000020. The importer now restores the padding for supported masks with consistent widths. Ambiguous masks prompt a review. A digit already lost in the source workbook cannot be recovered.

Run the [English exercise](../examples/README.md) or the [Chinese exercise](../Excel练习/操作说明.md). Each uses two teams, three workbooks and a revision that clears both teams. The Chinese exercise also tests a second worksheet, introductory rows and sparse numbering.

## 如何复核

在上述软件中分别用普通 .xlsx 另存三份中文练习表。按练习步骤导入，确认东区 A6、西区 C2 重号，西区 B3 缺填。保存后恢复，替换西区修订稿。导出带来源的汇总，另存后应含 7 行 9 列（含表头）。仅模板列模式则是 7 行 3 列。

录入编号时请先将列设为文本。测试包含两种软件分别另存的样表和汇总，不涵盖所有系统版本、插件、公式和自定义格式。详见[Excel 导入指南](excel.md)。
