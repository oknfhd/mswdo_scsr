const { app, BrowserWindow, ipcMain, Menu } = require("electron");
const isDev = !app.isPackaged;
const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { shell } = require("electron");
const { dialog } = require("electron");
const PizZip = require("pizzip");
const Docxtemplater = require("docxtemplater");

// ========================
// SETTINGS (userData/settings.json)
// ========================
function getSettingsPath() {
    return path.join(app.getPath("userData"), "settings.json");
}

function readSettings() {
    try {
        const raw = fs.readFileSync(getSettingsPath(), "utf8");
        return JSON.parse(raw);
    } catch {
        return {};
    }
}

function writeSettings(settings) {
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2), "utf8");
}

function getRootFolderSetting() {
    const settings = readSettings();
    const rootFolder = settings?.rootFolder;
    return typeof rootFolder === "string" && rootFolder.trim() ? rootFolder : null;
}

// ========================
// DATABASE
// ========================
const dbPath = path.join(app.getPath("userData"), "scsr.db");
const db = new Database(dbPath);

db.prepare(`
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    control_no INTEGER,
    date_created TEXT,
    name TEXT,
    sex TEXT,
    age INTEGER,
    civil_status TEXT,
    assistance TEXT,
    referral TEXT,
    filepath TEXT,
    status TEXT DEFAULT 'new'
  )
`).run();


// ========================
// IPC: SAVE ENTRY
// ========================
ipcMain.handle("save-entry", (event, data) => {

    console.log("SAVE ENTRY DATA:", data);

    const {
        id,
        source,
        control_no,
        date_created,
        name,
        sex,
        age,
        civil_status,
        assistance,
        referral
	    } = data;

	    const numericId = id ? parseInt(id, 10) : null;
	    const normalizedDateCreated = normalizeDateCreatedInput(date_created);

    // ========================
    // UPDATE MODE
    // ========================
    if (numericId && numericId > 0) {

        const existing = db.prepare(
            `SELECT status, date_created, control_no FROM entries WHERE id = ?`
        ).get(numericId);

        if (!existing) {
            console.error("No entry found for id:", numericId);
            return { success: false, error: "Entry not found" };
        }

        let controlNo;

        // -------------------------------------------
        // CASE 1: Editing an imported file (status = 'new')
	        // Update data, flip status to 'processed', NO docx generated
	        // -------------------------------------------
		        if (existing.status === "new") {

		            controlNo =
		                coercePositiveInt(control_no) ??
		                coercePositiveInt(existing.control_no) ??
		                getNextControlNo();

		            const finalDateCreated =
		                normalizedDateCreated ??
		                existing.date_created ??
		                new Date().toISOString();

	            db.prepare(`
	        UPDATE entries SET
	          control_no  = ?,
	          date_created = ?,
	          name        = ?,
	          sex         = ?,
	          age         = ?,
	          civil_status = ?,
	          assistance  = ?,
	          referral    = ?,
	          status      = 'processed'
	        WHERE id = ?
	      `).run(
	                controlNo,
	                finalDateCreated,
	                name,
	                sex,
	                age,
	                civil_status,
	                assistance,
	                referral,
	                numericId
	            );

            console.log("Updated imported file → processed, id:", numericId);
            return { success: true, mode: "unedited-updated" };
        }

        // -------------------------------------------
        // CASE 2: Editing an already-processed entry
        // Update DB only — NO docx generated, NO file opened
	        // BUG 2 FIX: removed shell.openPath from edit path
	        // -------------------------------------------
		        const finalDateCreated =
		            normalizedDateCreated ??
		            existing.date_created ??
		            new Date().toISOString();
		        controlNo =
		            coercePositiveInt(control_no) ??
		            coercePositiveInt(existing.control_no) ??
		            getNextControlNo();

        db.prepare(`
            UPDATE entries SET
                control_no   = ?,
                date_created = ?,
                name         = ?,
                sex          = ?,
                age          = ?,
                civil_status = ?,
                assistance   = ?,
                referral     = ?,
                status       = 'processed'
            WHERE id = ?
            `).run(
            controlNo,
            finalDateCreated,
            name,
            sex,
            age,
            civil_status,
            assistance,
            referral,
            numericId
        );


        console.log("Updated processed entry, id:", numericId);
        return { success: true, mode: "processed-updated" };
    }

    // ========================
	    // INSERT MODE (new entry, no id)
	    // ========================
	    const now = new Date();
	    const createdDate = normalizedDateCreated ?? now.toISOString();
	    const created = new Date(createdDate);
	    const year = String(created.getUTCFullYear());
	    const monthName = created.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
	    let controlNo =
            coercePositiveInt(control_no) ??
            getNextControlNo();


    // Build output folder: <RootFolder>/2026/April
    // Fallback: Documents/SCSR Cases/2026/April
    const rootFolder = getRootFolderSetting();
    const baseDir = rootFolder
        ? path.join(rootFolder, year, monthName)
        : path.join(os.homedir(), "Documents", "SCSR Cases", year, monthName);
    fs.mkdirSync(baseDir, { recursive: true });

    // Choose template
    const templateBaseDir = app.isPackaged
        ? path.join(process.resourcesPath, "template")
        : path.join(__dirname, "public", "template");

    const templatePath =
        String(referral || "").includes("Provincial Government thru the PSWDO")
            ? path.join(templateBaseDir, "template.docx")
            : path.join(templateBaseDir, "template_noGen.docx");


    const content = fs.readFileSync(templatePath, "binary");
    const zip = new PizZip(content);

    const doc = new Docxtemplater(zip, {
        paragraphLoop: true,
        linebreaks: true
    });

    doc.render({
        date_created: formatDateLong(createdDate),
        name: name.toUpperCase(),
        age,
        sex: sex.toUpperCase(),
        civil_status: civil_status.toUpperCase(),
        assistance: assistance.toLowerCase(),
        referral
    });

    // function upperCase (input) {
    //     return String(input || "").toUpperCase();
    // }

    const cleanName = normalizeName(name);
    const fileName = `${year}_${cleanName}.docx`;
    const filePath = path.join(baseDir, fileName);

    const buffer = doc.getZip().generate({ type: "nodebuffer" });
    fs.writeFileSync(filePath, buffer);

    const result = db.prepare(`
    INSERT INTO entries (
      control_no, date_created, name, sex, age,
      civil_status, assistance, referral, filepath, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'processed')
  `).run(
        controlNo,
        createdDate,
        name,
        sex,
        age,
        civil_status,
        assistance,
        referral,
        filePath
    );

    // Only open the file on fresh INSERT
    shell.openPath(filePath);

    return {
        success: true,
        mode: "inserted",
        id: result.lastInsertRowid,
        filepath: filePath
    };
});

ipcMain.handle("delete-entry", (event, id) => {
    const entry = db.prepare("SELECT filepath FROM entries WHERE id = ?").get(id);

    if (!entry) return { success: false };

    // Optional: delete file too
    // if (entry.filepath && fs.existsSync(entry.filepath)) {
    //     try {
    //         fs.unlinkSync(entry.filepath);
    //     } catch (err) {
    //         console.error("Failed to delete file:", err);
    //     }
    // }

    db.prepare("DELETE FROM entries WHERE id = ?").run(id);

    return { success: true };
});


// ========================
// FILTERS
// ========================

ipcMain.handle("filter-entries", (event, filters) => {
    let query = `SELECT * FROM entries WHERE status = 'processed'`;
    const params = [];

    // ========================
    // DYNAMIC FILTERS
    // ========================

    if (filters.sex) {
        query += " AND sex = ?";
        params.push(filters.sex);
    }

    if (filters.civil_status) {
        query += " AND civil_status = ?";
        params.push(filters.civil_status);
    }

    if (filters.assistance) {
        query += " AND assistance = ?";
        params.push(filters.assistance);
    }

    if (filters.referral) {
        query += " AND referral LIKE '%' || ? || '%'";
        params.push(filters.referral);
    }

    // Age range
    if (filters.age_min) {
        query += " AND age >= ?";
        params.push(filters.age_min);
    }

    if (filters.age_max) {
        query += " AND age <= ?";
        params.push(filters.age_max);
    }

    // Search (name or control no)
    if (filters.search) {
        query += " AND (name LIKE ? OR control_no LIKE ?)";
        params.push(`%${filters.search}%`, `%${filters.search}%`);
    }

    query += " ORDER BY id DESC";

    return db.prepare(query).all(...params);
});



// ========================
// IPC: READ
// ========================
ipcMain.handle("get-entries", () => {
    return db.prepare(
        "SELECT * FROM entries WHERE status = 'processed' ORDER BY id DESC"
    ).all();
});

ipcMain.handle("get-entry-by-id", (event, id) => {
    const numericId = parseInt(id, 10);
    if (!numericId) return null;

    const entry = db.prepare("SELECT * FROM entries WHERE id = ?").get(numericId);
    if (!entry) return null;

    // Auto-assign a control number when opening an imported (unprocessed) entry in edit mode.
    // This "reserves" the next number to avoid duplicates across multiple imported files.
    if (
        entry.status === "new" &&
        (entry.control_no == null || entry.control_no === "")
    ) {
        const allocated = getNextControlNo();
        db.prepare(`
            UPDATE entries
            SET control_no = ?
            WHERE id = ? AND (control_no IS NULL OR control_no = '')
        `).run(allocated, numericId);

        return db.prepare("SELECT * FROM entries WHERE id = ?").get(numericId);
    }

    return entry;
});

ipcMain.handle("get-next-control-no", () => {
    return getNextControlNo();
});

ipcMain.handle("get-unedited-files", () => {
    return db.prepare("SELECT * FROM entries WHERE status = 'new'").all();
});



// ========================
// IPC: FILE SYSTEM
// ========================
ipcMain.handle("open-file-location", (event, filePath) => {
    if (!filePath) return;
    shell.showItemInFolder(filePath);
});

ipcMain.handle("pick-files", async () => {
    const result = await dialog.showOpenDialog({
        properties: ["openFile", "multiSelections"]
    });
    if (result.canceled) return [];
    return result.filePaths;
});

ipcMain.handle("pick-folder", async () => {
    const result = await dialog.showOpenDialog({
        properties: ["openDirectory"]
    });
    if (result.canceled) return null;
    return result.filePaths[0];
});

ipcMain.handle("get-root-folder", () => {
    return getRootFolderSetting();
});

ipcMain.handle("set-root-folder", (event, folderPath) => {
    if (!folderPath || typeof folderPath !== "string") return null;
    const resolved = path.resolve(folderPath);

    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        throw new Error("Selected path is not a folder");
    }

    const settings = readSettings();
    settings.rootFolder = resolved;
    writeSettings(settings);
    return resolved;
});

ipcMain.handle("insert-unedited-file", (event, filePath) => {
    const name = path.basename(filePath);
    const stats = fs.statSync(filePath);
    const originalDate = stats.birthtime;

    db.prepare(`
    INSERT INTO entries (name, filepath, status, date_created)
    VALUES (?, ?, 'new', ?)
  `).run(name, filePath, originalDate.toISOString());

    return { success: true };
});



// ========================
// CHARTS
// ========================
ipcMain.handle("get-dashboard-stats", (event, filters) => {

    let where = `WHERE status = 'processed'`;
    const params = [];

    // ========================
    // TIME FILTER
    // ========================
    if (filters?.year && filters.year !== "all") {
        where += " AND strftime('%Y', date_created) = ?";
        params.push(filters.year);
    }

    if (filters?.month && filters.month !== "all") {
        where += " AND strftime('%m', date_created) = ?";
        params.push(filters.month.padStart(2, "0"));
    }

    // ========================
    // QUERIES
    // ========================

    const total = db.prepare(`
        SELECT COUNT(*) as count FROM entries ${where}
    `).get(...params).count;

    const sex = db.prepare(`
        SELECT sex, COUNT(*) as count FROM entries
        ${where}
        GROUP BY sex
    `).all(...params);

    const civil = db.prepare(`
        SELECT civil_status, COUNT(*) as count FROM entries
        ${where}
        GROUP BY civil_status
    `).all(...params);

    const assistance = db.prepare(`
        SELECT assistance, COUNT(*) as count FROM entries
        ${where}
        GROUP BY assistance
    `).all(...params);

    const referralLabels = [
        "AICS Fund of LGU Tublay",
        "DSWD-CAR and Office of Congressman-YAP",
        "Provincial Government thru the PSWDO",
        "LGU-Burial",
        "Other Agencies"
    ];

    const referralCounts = db.prepare(`
        SELECT
            SUM(CASE WHEN referral LIKE '%' || ? || '%' THEN 1 ELSE 0 END) as aics,
            SUM(CASE WHEN referral LIKE '%' || ? || '%' THEN 1 ELSE 0 END) as dswd,
            SUM(CASE WHEN referral LIKE '%' || ? || '%' THEN 1 ELSE 0 END) as pswdo,
            SUM(CASE WHEN referral LIKE '%' || ? || '%' THEN 1 ELSE 0 END) as lguburial,
            SUM(CASE WHEN referral LIKE '%' || ? || '%' THEN 1 ELSE 0 END) as other
        FROM entries
        ${where}
    `).get(...params, ...referralLabels);

    const referral = [
        { referral: referralLabels[0], count: referralCounts?.aics ?? 0 },
        { referral: referralLabels[1], count: referralCounts?.dswd ?? 0 },
        { referral: referralLabels[2], count: referralCounts?.pswdo ?? 0 },
        { referral: referralLabels[3], count: referralCounts?.lguburial ?? 0 },
        { referral: referralLabels[4], count: referralCounts?.other ?? 0 }
    ];

    const age = db.prepare(`
        SELECT
            SUM(CASE WHEN age BETWEEN 0 AND 17 THEN 1 ELSE 0 END) as youth,
            SUM(CASE WHEN age BETWEEN 18 AND 59 THEN 1 ELSE 0 END) as adult,
            SUM(CASE WHEN age >= 60 THEN 1 ELSE 0 END) as senior
        FROM entries
        ${where}
    `).get(...params);

    return { total, sex, civil, assistance, referral, age };
});

ipcMain.handle("get-dashboard-years", () => {
    const rows = db.prepare(`
        SELECT DISTINCT strftime('%Y', date_created) AS year
        FROM entries
        WHERE status = 'processed'
          AND date_created IS NOT NULL
          AND date_created <> ''
          AND strftime('%Y', date_created) IS NOT NULL
        ORDER BY year DESC
    `).all();

    return rows.map(r => r.year).filter(Boolean);
});

ipcMain.handle("get-dashboard-months", (event, year) => {
    const selectedYear = typeof year === "string" ? year : "all";

    let where = `WHERE status = 'processed'
      AND date_created IS NOT NULL
      AND date_created <> ''
      AND strftime('%m', date_created) IS NOT NULL`;
    const params = [];

    if (selectedYear !== "all") {
        where += " AND strftime('%Y', date_created) = ?";
        params.push(selectedYear);
    }

    const rows = db.prepare(`
        SELECT DISTINCT strftime('%m', date_created) AS month
        FROM entries
        ${where}
        ORDER BY month ASC
    `).all(...params);

    return rows.map(r => r.month).filter(Boolean);
});



// ========================
// HELPERS
// ========================
function formatDateLong(dateString) {
    if (!dateString) return "";
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric"
    });
}

function normalizeName(name) {
    return (name || "")
        .trim()
        .replace(/\s+/g, "_");
}

function normalizeDateCreatedInput(value) {
    if (value == null) return null;
    const s = String(value).trim();
    if (!s) return null;

    // Accept <input type="date"> value (YYYY-MM-DD) and store as ISO in UTC midnight.
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const d = new Date(`${s}T00:00:00.000Z`);
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }

    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function coercePositiveInt(value) {
    const n = typeof value === "number" ? value : parseInt(String(value), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function getNextControlNo() {
    const row = db.prepare(
        "SELECT MAX(CAST(NULLIF(control_no, '') AS INTEGER)) as maxNo FROM entries"
    ).get();
    return (row?.maxNo || 0) + 1;
}


// ========================
// WINDOW
// ========================
let mainWindow;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 900,
        minHeight: 600,
        autoHideMenuBar: false,
        show: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });

    if (isDev) {
        mainWindow.loadURL("http://localhost:5173");
        mainWindow.webContents.openDevTools({ mode: "detach" });
    } else {
        mainWindow.loadFile(path.join(__dirname, "dist/index.html"));
    }

    mainWindow.once("ready-to-show", () => mainWindow.show());
    mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(() => {
    createWindow();

    Menu.setApplicationMenu(
        Menu.buildFromTemplate([
            {
                label: "Dev",
                submenu: [
                    { role: "reload" },
                    { role: "toggledevtools" }
                ]
            }
        ])
    );

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
