# Why did East fail after West submitted?

East submits a clean spreadsheet. Then West sends its file, and both teams need edits. Use these fictional requests to find the conflict, save your progress and clear both teams with one revision.

## Import the first two files

1. Open [Shouqi in English](../index.html#en) locally. If the page opens in Chinese, choose **English**. Save any work in progress before starting this exercise.
2. Choose **New batch**. Enter **Spring fair** as the batch name. Enter **East** and **West** on separate lines. Select **Supplies** and click **Start batch**.
3. Select East and import [East.xlsx](East.xlsx). Use the **Data** sheet with row **1** as the header. Confirm the import. East passes with three rows. West is still missing.
4. Select West and import [West.xlsx](West.xlsx). Use **Data** and row **1** again. Check that **Order ID** maps to **Request ID**, **Product** to **Item name** and **Units** to **Quantity**. Leave column D out. You can show the original values to verify that it contains only internal notes. Review the warnings, tick the confirmation box and accept the submission.

## Check the three flagged rows

Open **Correction note** for each team. The column numbers refer to the original workbook, even when West uses a different column order. Use **Find duplicates** to compare both locations privately.

| Source cell | What happened | What to do |
| --- | --- | --- |
| East A3 | Request `0002` belongs to the display boards. | Keep the East file as submitted. |
| West C2 | The check-in pens use the same request ID. | Change the ID to `0004`. |
| West B3 | The tablecloth quantity is missing. | Enter `3`. |

The coordinator can see both sides of a match. Each correction note contains only that team's row and column numbers and the reasons for review.

## Resume and replace one revision

1. Choose **Save progress**. Set a separate passphrase of at least 10 characters and choose **Create progress file**. Verify that the `.shouqi` file is on your device before clicking **Confirm saved**. Keep the passphrase separately.
2. Reopen Shouqi. Choose **Restore progress**, select the file, enter the passphrase and click **Unlock and check**. The preview should show two teams and three rows to fix. Choose **Restore this batch**.
3. Select West, choose **Replace revision** and import [West-revised.xlsx](West-revised.xlsx). Verify the team, the same three column mappings and the exclusion of column D. One row is unchanged. The other two contain the corrections above.
4. Confirm the replacement. **Both teams now pass.** Leave **Template columns only** unchecked, verify the source details and choose **Export batch (.xlsx)**.

The exported workbook should contain six data rows with IDs `0001` through `0006`. East contributes revision 1 and West contributes revision 2. The workbook includes the original sheet and row numbers. Internal notes stay out of the export.

To keep the corrected batch and its revision history, save progress again.
