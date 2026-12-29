# Shouqi · Offline spreadsheet intake

[Live demo](https://wjdjwh.github.io/shouqi/#en) · [中文说明](README.md) · [Example workbooks](examples/README.md) · [Offline files and videos](https://github.com/wjdjwh/shouqi/releases/latest) · [MIT license](LICENSE)

**One team fixes a spreadsheet. Two teams clear review.** Shouqi catches conflicting IDs across incoming workbooks and rechecks the whole collection after each replacement. Coordinators see both source locations. Each team gets a separate correction note with just its own row and column numbers and the reasons for review.

![A fictional supply request with conflicting IDs and one missing quantity](docs/demo-en.png)

## Try it

Save [index.html](index.html) locally and open it in a recent Chrome or Edge browser. Click **English** in the top bar. The live links also accept #en or #zh. Switch languages without losing accepted submissions. Your own field names and data stay as entered. All code is in one file. No server, accounts or dependencies are needed for local use.

The opening demo uses fictional teams. Press the lime button once. The pass count goes from 1 to 3 because the corrected file resolves a shared ID. Press twice more to reach 5 of 5. Confirm the review and export a workbook with 12 data rows.

## Use your own files

1. Choose **New batch**. Enter a batch title and one team per line. Start with supplies, event registration or inventory. Or paste one header row to create a template. Configure required fields, aliases, ranges, allowed choices and one or more key columns.
2. Choose **Import submissions**. Inspect one sheet at a time in ordinary XLSX files. CSV and TSV support UTF-8, GB18030 and a manual delimiter choice for semicolon exports. Check the team, header rows, column mappings, warnings and excluded columns.
3. Prepare a **Correction note** for one team. **Replace revision** replaces a whole submission. **Revision history** lets you undo the latest acceptance. If a team explicitly confirms it has no records, choose **Record a nil return**. This keeps the team on the tracker without adding a blank row.
4. Use **Save progress** to create a local .shouqi file. Passphrase protection is optional and enabled by default. Check that the file was saved. **Restore progress** validates it, replays submissions and shows a preview before replacing your session. There is no automatic backup or password reset.
5. Once every team passes, confirm and export. By default, each row carries the batch, team, revision, submission flag, sheet and source row. **Template columns only** strips those six columns. Values are exported as literal text.

![Choose fields, add aliases, and choose a duplicate key](docs/templates-en.png)

See [Excel and WPS round-trip results](docs/compatibility.md) for the tested desktop versions.

## Limits and privacy

- 100 teams per batch, 30 template fields, 8 revisions per team, 20,000 data rows per submission. [Aggregate limits](docs/rules.md) also apply. Workbook size is capped at 24 MiB. Formula cells and error values block the selected sheet. Recheck a values-only copy before importing it. Lost digits cannot be reconstructed.
- Session files contain the roster and all retained revisions of mapped data. Keep them private. Masks only affect the display. The app does not send reminders, upload files or store batches in browser databases.
- Exported templates may contain sensitive names or options. Use fictional data in public bug reports.

## Development

Run `node build.cjs`, `node build.cjs --check` and `node --test` from the source directory. Tested locally with Node.js 26. No package installation required. For a manual round trip, see [the fictional intake exercise](examples/README.md).
