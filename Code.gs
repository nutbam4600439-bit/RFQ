const SHEETS = {
  quotes: "Quotes",
  users: "Users",
  projects: "Projects"
};

const QUOTE_FIELDS = [
  "ID",
  "Project",
  "Supplier",
  "Price",
  "Days",
  "Remark",
  "SubmittedAt",
  "PriceHistory",
  "SupplierCode",
  "FileUrl"
];

const USER_FIELDS = ["SupplierCode", "SupplierName", "Passcode", "Active"];
const PROJECT_FIELDS = ["ProjectName", "Active"];
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_FILE_EXTENSIONS = /\.(pdf|xlsx|xls|csv|doc|docx|png|jpe?g)$/i;

function doGet(e) {
  try {
    const user = authenticate_(String((e && e.parameter && e.parameter.pin) || ""));
    if (!user) return json_({ error: "Invalid PIN" });
    const quotes = listQuotes_(user);

    return json_({
      role: user.role,
      userName: user.userName,
      supplierName: user.userName,
      supplierCode: user.supplierCode || "",
      projects: listProjects_(),
      quotes,
      managedProjects: user.role === "admin" ? listManagedProjects_(quotes) : [],
      managedSuppliers: user.role === "admin" ? listManagedSuppliers_(quotes) : []
    });
  } catch (error) {
    console.error(error);
    return json_({ error: "Unable to load data" });
  }
}

function doPost(e) {
  try {
    const payload = JSON.parse(String(e && e.postData && e.postData.contents || "{}"));
    const user = authenticate_(String(payload.pin || ""));
    if (!user) return json_({ error: "Invalid PIN" });

    return withScriptLock_(() => {
      if (payload.action === "addProject") {
        requireAdmin_(user);
        return json_({ ok: true, project: addProject_(payload.project) });
      }

      if (payload.action === "addSupplier") {
        requireAdmin_(user);
        return json_({ ok: true, supplier: addSupplier_(payload) });
      }

      if (payload.action === "setSupplierActive") {
        requireAdmin_(user);
        setSupplierActive_(payload.supplierCode, payload.active);
        return json_({ ok: true });
      }

      if (payload.action === "deleteSupplier") {
        requireAdmin_(user);
        deleteSupplier_(payload.supplierCode);
        return json_({ ok: true });
      }

      if (payload.action === "setSupplierPin") {
        requireAdmin_(user);
        setSupplierPin_(payload.supplierCode, payload.newPin);
        return json_({ ok: true });
      }

      if (payload.action === "changeOwnPin") {
        changeOwnPin_(user, String(payload.pin || ""), payload.newPin);
        return json_({ ok: true });
      }

      if (payload.action === "setProjectActive") {
        requireAdmin_(user);
        setProjectActive_(payload.project, payload.active);
        return json_({ ok: true });
      }

      if (payload.action === "deleteProject") {
        requireAdmin_(user);
        deleteProject_(payload.project);
        return json_({ ok: true });
      }

      if (payload.action === "deleteQuote") {
        requireAdmin_(user);
        deleteQuote_(payload.id);
        return json_({ ok: true });
      }

      saveQuote_(user, payload);
      return json_({ ok: true });
    });
  } catch (error) {
    console.error(error);
    return json_({ error: String(error.message || "Unable to save data") });
  }
}

function authenticate_(pin) {
  if (!pin) return null;

  const properties = PropertiesService.getScriptProperties();
  const adminPin = properties.getProperty("ADMIN_PIN");
  if (adminPin && pin === adminPin) {
    return {
      role: "admin",
      userName: properties.getProperty("ADMIN_NAME") || "Admin",
      supplierCode: ""
    };
  }

  const sheet = getSheet_(SHEETS.users);
  const data = readTable_(sheet, USER_FIELDS);
  const pinIndex = data.indexes.Passcode;
  const activeIndex = data.indexes.Active;
  const user = data.rows.find(row =>
    String(row[pinIndex]) === pin && isActive_(row[activeIndex])
  );
  if (!user) return null;

  return {
    role: "supplier",
    userName: String(user[data.indexes.SupplierName] || ""),
    supplierCode: String(user[data.indexes.SupplierCode] || "")
  };
}

function listProjects_() {
  const data = readTable_(getSheet_(SHEETS.projects), PROJECT_FIELDS);
  return data.rows
    .filter(row => isActive_(row[data.indexes.Active]))
    .map(row => String(row[data.indexes.ProjectName] || "").trim())
    .filter(Boolean);
}

function listManagedProjects_(quotes) {
  const data = readTable_(getSheet_(SHEETS.projects), PROJECT_FIELDS);
  const quoteCounts = {};
  quotes.forEach(quote => {
    quoteCounts[quote.project] = (quoteCounts[quote.project] || 0) + 1;
  });
  return data.rows
    .map(row => {
      const name = String(row[data.indexes.ProjectName] || "").trim();
      return {
        name,
        active: isActive_(row[data.indexes.Active]),
        quoteCount: quoteCounts[name] || 0
      };
    })
    .filter(project => project.name);
}

function listManagedSuppliers_(quotes) {
  const data = readTable_(getSheet_(SHEETS.users), USER_FIELDS);
  const updatedAtIndex = data.headers.indexOf("PinUpdatedAt");
  const quoteCounts = Object.create(null);
  quotes.forEach(quote => {
    const code = String(quote.supplierCode || "").trim().toLocaleLowerCase();
    quoteCounts[code] = (quoteCounts[code] || 0) + 1;
  });
  return data.rows
    .map(row => {
      const supplierCode = String(row[data.indexes.SupplierCode] || "");
      return {
        supplierCode,
        supplierName: String(row[data.indexes.SupplierName] || ""),
        active: isActive_(row[data.indexes.Active]),
        pinUpdatedAt: updatedAtIndex < 0 ? "" : formatDate_(row[updatedAtIndex]),
        quoteCount: quoteCounts[supplierCode.trim().toLocaleLowerCase()] || 0
      };
    })
    .filter(supplier => supplier.supplierCode);
}

function listQuotes_(user) {
  const data = readTable_(getSheet_(SHEETS.quotes), QUOTE_FIELDS);
  return data.rows
    .filter(row => user.role === "admin" || String(row[data.indexes.SupplierCode]) === user.supplierCode)
    .map(row => ({
      id: String(row[data.indexes.ID] || ""),
      project: String(row[data.indexes.Project] || ""),
      supplier: String(row[data.indexes.Supplier] || ""),
      price: Number(row[data.indexes.Price]) || 0,
      days: row[data.indexes.Days],
      remark: String(row[data.indexes.Remark] || "-"),
      submittedAt: formatDate_(row[data.indexes.SubmittedAt]),
      priceHistory: String(row[data.indexes.PriceHistory] || "-"),
      supplierCode: String(row[data.indexes.SupplierCode] || ""),
      fileUrl: String(row[data.indexes.FileUrl] || "-")
    }));
}

function addProject_(value) {
  const project = String(value || "").trim();
  if (!project || project.length > 120) throw new Error("Project name must be 1–120 characters");

  const sheet = getSheet_(SHEETS.projects);
  const data = readTable_(sheet, PROJECT_FIELDS);
  const existing = data.rows.find(row =>
    String(row[data.indexes.ProjectName] || "").trim().toLocaleLowerCase() === project.toLocaleLowerCase()
  );
  if (existing) {
    if (isActive_(existing[data.indexes.Active])) throw new Error("Project already exists");
    const rowNumber = existing.__rowNumber;
    sheet.getRange(rowNumber, data.indexes.Active + 1).setValue(true);
    return project;
  }

  appendRecord_(sheet, data.indexes, {
    ProjectName: plainText_(project),
    Active: true
  });
  return project;
}

function addSupplier_(payload) {
  const supplierCode = String(payload.supplierCode || "").trim();
  const supplierName = String(payload.supplierName || "").trim();
  const pin = validatePin_(payload.newPin);
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(supplierCode)) {
    throw new Error("Supplier code must be 2–40 letters, numbers, underscores, or hyphens");
  }
  if (!supplierName || supplierName.length > 120) throw new Error("Supplier name must be 1–120 characters");
  if (findSupplierRecord_(supplierCode)) throw new Error("Supplier code already exists");
  ensureUniquePin_(pin, "");

  const sheet = getSheet_(SHEETS.users);
  const data = readTable_(sheet, USER_FIELDS);
  appendRecord_(sheet, data.indexes, {
    SupplierCode: plainText_(supplierCode),
    SupplierName: plainText_(supplierName),
    Passcode: pin,
    Active: true
  });
  writeSupplierPin_(sheet, sheet.getLastRow(), data.indexes.Passcode, pin);
  return { supplierCode, supplierName, active: true };
}

function setSupplierActive_(supplierCode, active) {
  if (typeof active !== "boolean") throw new Error("Supplier status must be true or false");
  const supplier = findSupplierRecord_(supplierCode);
  if (!supplier) throw new Error("Supplier not found");
  supplier.sheet
    .getRange(supplier.row.__rowNumber, supplier.data.indexes.Active + 1)
    .setValue(active);
}

function deleteSupplier_(supplierCode) {
  const supplier = findSupplierRecord_(supplierCode);
  if (!supplier) throw new Error("Supplier not found");
  const code = String(supplier.row[supplier.data.indexes.SupplierCode] || "").trim().toLocaleLowerCase();
  const quotes = readTable_(getSheet_(SHEETS.quotes), QUOTE_FIELDS);
  if (quotes.rows.some(row =>
    String(row[quotes.indexes.SupplierCode] || "").trim().toLocaleLowerCase() === code
  )) {
    throw new Error("Supplier has quote history; deactivate the account instead");
  }
  supplier.sheet.deleteRow(supplier.row.__rowNumber);
}

function setSupplierPin_(supplierCode, value) {
  const supplier = findSupplierRecord_(supplierCode);
  if (!supplier) throw new Error("Supplier not found");
  const pin = validatePin_(value);
  const oldPin = String(supplier.row[supplier.data.indexes.Passcode] || "");
  if (pin === oldPin) throw new Error("New PIN must be different");
  ensureUniquePin_(pin, supplierCode);
  writeSupplierPin_(supplier.sheet, supplier.row.__rowNumber, supplier.data.indexes.Passcode, pin);
}

function changeOwnPin_(user, currentPin, value) {
  const pin = validatePin_(value);
  if (pin === currentPin) throw new Error("New PIN must be different");
  ensureUniquePin_(pin, user.role === "supplier" ? user.supplierCode : "");

  if (user.role === "admin") {
    PropertiesService.getScriptProperties().setProperty("ADMIN_PIN", pin);
    return;
  }

  const supplier = findSupplierRecord_(user.supplierCode);
  if (!supplier || !isActive_(supplier.row[supplier.data.indexes.Active])) {
    throw new Error("Active supplier account not found");
  }
  writeSupplierPin_(supplier.sheet, supplier.row.__rowNumber, supplier.data.indexes.Passcode, pin);
}

function findSupplierRecord_(supplierCode) {
  const code = String(supplierCode || "").trim();
  if (!code) return null;
  const sheet = getSheet_(SHEETS.users);
  const data = readTable_(sheet, USER_FIELDS);
  const row = data.rows.find(item =>
    String(item[data.indexes.SupplierCode] || "").trim().toLocaleLowerCase() === code.toLocaleLowerCase()
  );
  return row ? { sheet, data, row } : null;
}

function validatePin_(value) {
  const pin = String(value || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9!@#$%^&*()_.-]{7,63}$/.test(pin)) {
    throw new Error("PIN must be 8–64 characters and use letters, numbers, or !@#$%^&*()_.-");
  }
  return pin;
}

function ensureUniquePin_(pin, exceptSupplierCode) {
  if (pin === PropertiesService.getScriptProperties().getProperty("ADMIN_PIN")) {
    throw new Error("PIN is already in use");
  }
  const excludedCode = String(exceptSupplierCode || "").toLocaleLowerCase();
  const data = readTable_(getSheet_(SHEETS.users), USER_FIELDS);
  const duplicate = data.rows.some(row =>
    String(row[data.indexes.Passcode]) === pin &&
    String(row[data.indexes.SupplierCode] || "").trim().toLocaleLowerCase() !== excludedCode
  );
  if (duplicate) throw new Error("PIN is already in use");
}

function writeSupplierPin_(sheet, rowNumber, columnIndex, pin) {
  const cell = sheet.getRange(rowNumber, columnIndex + 1);
  cell.setNumberFormat("@");
  cell.setValue(pin);
  recordSupplierPinUpdate_(sheet, rowNumber);
}

function recordSupplierPinUpdate_(sheet, rowNumber) {
  const lastColumn = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(value => String(value).trim());
  let columnIndex = headers.indexOf("PinUpdatedAt");
  if (columnIndex < 0) {
    columnIndex = lastColumn;
    sheet.getRange(1, columnIndex + 1).setValue("PinUpdatedAt");
  }
  sheet.getRange(rowNumber, columnIndex + 1).setValue(new Date().toISOString());
}

function setProjectActive_(value, active) {
  if (typeof active !== "boolean") throw new Error("Project status must be true or false");
  const project = String(value || "").trim();
  if (!project) throw new Error("Project name is required");

  const sheet = getSheet_(SHEETS.projects);
  const data = readTable_(sheet, PROJECT_FIELDS);
  const row = data.rows.find(item => String(item[data.indexes.ProjectName] || "").trim() === project);
  if (!row) throw new Error("Project not found");
  sheet.getRange(row.__rowNumber, data.indexes.Active + 1).setValue(active);
}

function deleteProject_(value) {
  const project = String(value || "").trim();
  if (!project) throw new Error("Project name is required");

  const quotes = readTable_(getSheet_(SHEETS.quotes), QUOTE_FIELDS);
  if (quotes.rows.some(row => String(row[quotes.indexes.Project] || "").trim() === project)) {
    throw new Error("Project has quotes; close it instead of deleting it");
  }

  const sheet = getSheet_(SHEETS.projects);
  const data = readTable_(sheet, PROJECT_FIELDS);
  const row = data.rows.find(item => String(item[data.indexes.ProjectName] || "").trim() === project);
  if (!row) throw new Error("Project not found");
  sheet.deleteRow(row.__rowNumber);
}

function deleteQuote_(id) {
  const quoteId = String(id || "").trim();
  if (!quoteId) throw new Error("Quote ID is required");

  const sheet = getSheet_(SHEETS.quotes);
  const data = readTable_(sheet, QUOTE_FIELDS);
  const row = data.rows.find(item => String(item[data.indexes.ID]) === quoteId);
  if (!row) throw new Error("Quote not found");
  trashDriveAttachment_(row[data.indexes.FileUrl]);
  sheet.deleteRow(row.__rowNumber);
}

function trashDriveAttachment_(fileUrl) {
  const url = String(fileUrl || "").trim();
  if (!url || url === "-") return;

  const driveUrl = url.match(/^https?:\/\/drive\.google\.com\/([^#]*)/i);
  if (!driveUrl) throw new Error("Attachment is not a supported Google Drive file URL");

  const path = driveUrl[1];
  const pathMatch = path.match(/^file\/d\/([A-Za-z0-9_-]+)/i);
  const query = path.match(/^(?:open|uc)\?([^#]*)/i);
  const queryMatch = query && query[1].match(/(?:^|&)id=([A-Za-z0-9_-]+)/i);
  const fileId = pathMatch ? pathMatch[1] : queryMatch && queryMatch[1];
  if (!fileId) throw new Error("Could not identify the Drive attachment; quote was not deleted");

  DriveApp.getFileById(fileId).setTrashed(true);
}

function saveQuote_(user, payload) {
  if (user.role !== "supplier") throw new Error("Only suppliers can submit quotes");

  const project = String(payload.project || "").trim();
  const price = Number(payload.price);
  const days = Number(payload.days);
  if (!project || !listProjects_().includes(project)) throw new Error("Select an active project");
  if (!Number.isFinite(price) || price <= 0) throw new Error("Price must be greater than zero");
  if (!Number.isInteger(days) || days < 1) throw new Error("Delivery days must be at least one");

  const sheet = getSheet_(SHEETS.quotes);
  const data = readTable_(sheet, QUOTE_FIELDS);
  const quoteId = String(payload.id || "").trim();
  const existing = quoteId
    ? data.rows.find(row => String(row[data.indexes.ID]) === quoteId)
    : null;

  if (quoteId && (!existing || String(existing[data.indexes.SupplierCode]) !== user.supplierCode)) {
    throw new Error("Quote not found or access denied");
  }

  const now = new Date();
  const submittedAt = Utilities.formatDate(now, Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm:ss");
  const previousPrice = existing ? Number(existing[data.indexes.Price]) : null;
  const history = existing
    ? appendPriceHistory_(String(existing[data.indexes.PriceHistory] || ""), previousPrice, submittedAt)
    : "";
  const oldFileUrl = existing ? String(existing[data.indexes.FileUrl] || "") : "";
  const fileUrl = payload.file ? saveFile_(payload.file) : oldFileUrl;
  const record = {
    ID: existing ? quoteId : Utilities.getUuid(),
    Project: plainText_(project),
    Supplier: plainText_(user.userName),
    Price: price,
    Days: days,
    Remark: plainText_(String(payload.remark || "-").trim() || "-"),
    SubmittedAt: submittedAt,
    PriceHistory: history,
    SupplierCode: plainText_(user.supplierCode),
    FileUrl: fileUrl || "-"
  };

  if (existing) {
    writeRecord_(sheet, existing.__rowNumber, data.indexes, record);
  } else {
    appendRecord_(sheet, data.indexes, record);
  }
}

function saveFile_(file) {
  const name = String(file.name || "").trim();
  if (!name || !ALLOWED_FILE_EXTENSIONS.test(name)) throw new Error("Unsupported file type");
  const encoded = String(file.base64 || "");
  if (!encoded || encoded.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 4) {
    throw new Error("File exceeds 5 MB or is empty");
  }
  const decoded = Utilities.base64Decode(encoded);
  if (decoded.length > MAX_FILE_BYTES) throw new Error("File exceeds 5 MB");
  const blob = Utilities.newBlob(decoded, String(file.mimeType || "application/octet-stream"), name);
  const folderId = PropertiesService.getScriptProperties().getProperty("UPLOAD_FOLDER_ID");
  const created = folderId ? DriveApp.getFolderById(folderId).createFile(blob) : DriveApp.createFile(blob);
  return created.getUrl();
}

function appendPriceHistory_(history, oldPrice, submittedAt) {
  const entry = `[เดิม: ${Number(oldPrice).toLocaleString("th-TH")} บาท เมื่อ ${submittedAt}]`;
  return history ? `${history} | ${entry}` : entry;
}

function readTable_(sheet, requiredFields) {
  const values = sheet.getDataRange().getValues();
  if (!values.length) throw new Error(`Sheet "${sheet.getName()}" is missing its header row`);
  const headers = values[0].map(value => String(value).trim());
  const indexes = {};
  requiredFields.forEach(field => {
    const index = headers.indexOf(field);
    if (index < 0) throw new Error(`Missing "${field}" column in ${sheet.getName()}`);
    indexes[field] = index;
  });
  return {
    indexes,
    headers,
    rows: values.slice(1).map((row, index) => {
      row.__rowNumber = index + 2;
      return row;
    })
  };
}

function appendRecord_(sheet, indexes, record) {
  const row = Array(sheet.getLastColumn()).fill("");
  Object.keys(record).forEach(field => {
    if (indexes[field] !== undefined) row[indexes[field]] = record[field];
  });
  sheet.appendRow(row);
}

function writeRecord_(sheet, rowNumber, indexes, record) {
  Object.keys(record).forEach(field => {
    if (indexes[field] !== undefined) {
      sheet.getRange(rowNumber, indexes[field] + 1).setValue(record[field]);
    }
  });
}

function getSheet_(name) {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) throw new Error("Set SPREADSHEET_ID in Script Properties");
  const sheet = SpreadsheetApp.openById(spreadsheetId).getSheetByName(name);
  if (!sheet) throw new Error(`Sheet "${name}" was not found`);
  return sheet;
}

function isActive_(value) {
  return value === true || String(value).toLocaleLowerCase() === "true";
}

function requireAdmin_(user) {
  if (user.role !== "admin") throw new Error("Admin access required");
}

function withScriptLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

function formatDate_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm:ss");
  }
  return String(value || "");
}

function plainText_(value) {
  const text = String(value);
  return /^=/.test(text) ? `'${text}` : text;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
