# 情感语录库

由 `npm run generate-quotes` 调用阿里云 DashScope 批量生成。

- 每条 **75–100 字**（不计空白）
- `quote-001.txt`：纯文案
- `quote-001.json`：文案 + mood + 主题 + 字数
- `manifest.json`：总索引

补全缺失编号：再次执行 `npm run generate-quotes`（会从磁盘扫描缺口并续写）。

清空重生成：`QUOTE_BATCH_OVERWRITE=1 npm run generate-quotes`
