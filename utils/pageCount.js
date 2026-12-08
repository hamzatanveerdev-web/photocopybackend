const fs = require("fs");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const AdmZip = require("adm-zip");

async function getPageCount(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return 1;

  if (ext === ".pdf") {
    const pdf = await PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
    return pdf.getPageCount();
  }

  if (ext === ".docx") {
    const xml = new AdmZip(filePath).readAsText("docProps/app.xml");
    const m = /<Pages>(\d+)<\/Pages>/.exec(xml);
    return m ? Number(m[1]) : 1;
  }

  return 1;
}

module.exports = { getPageCount };