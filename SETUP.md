# RFQ Google Apps Script setup

The admin actions in `test copilot.html` require the Apps Script backend in `Code.gs`. The current deployed web app does not gain these actions until you deploy this source.

## Configure the spreadsheet

The script expects these exact tabs and header rows:

- `Quotes`: `ID`, `Project`, `Supplier`, `Price`, `Days`, `Remark`, `SubmittedAt`, `PriceHistory`, `SupplierCode`, `FileUrl`
- `Users`: `SupplierCode`, `SupplierName`, `Passcode`, `Active`
- `Projects`: `ProjectName`, `Active`

In the Google Sheet, open **Extensions → Apps Script**, replace the existing script with `Code.gs`, and set the script time zone to `Asia/Bangkok`.

In Apps Script, open **Project Settings → Script Properties** and add:

| Property | Value |
| --- | --- |
| `SPREADSHEET_ID` | ID from the Google Sheet URL |
| `ADMIN_PIN` | A new, unique admin PIN (do not reuse a supplier PIN) |
| `ADMIN_NAME` | Optional display name for the admin |
| `UPLOAD_FOLDER_ID` | Optional Drive folder ID for uploaded quote files; omitted files go to the script owner's Drive |

Do not put real PINs, spreadsheet IDs, or Drive IDs in this repository. Supplier PINs continue to be read from the `Users` tab.

## Deploy and connect the page

1. Deploy the Apps Script as a **Web app**, executing as the spreadsheet owner. Choose an access setting that lets your intended users reach the page; the app validates their PIN on each request.
2. Authorize the requested Sheets and Drive permissions during deployment.
3. Copy the deployed web app URL ending in `/exec` and replace `API_URL` in `test copilot.html`.
4. Publish/reload the updated HTML page and test admin login, adding/closing/reopening a project, deleting an empty project, deleting a quote, and supplier login/submission.

Closing a project marks it inactive in `Projects`, hides it from suppliers, and preserves its quotes. A project can be permanently deleted only when it has no quotes. Deleting a quote removes its row from `Quotes` and moves its supported Google Drive attachment to the owner's Drive trash. If moving the attachment fails, the quote row is kept. Deleting an empty project has no related quote attachments to remove. Newly uploaded files inherit the Drive folder's access settings; share that folder only with the intended users.

The supplier passcodes are visible in the provided sheet screenshot. If those are active credentials, rotate them before using this deployment.
