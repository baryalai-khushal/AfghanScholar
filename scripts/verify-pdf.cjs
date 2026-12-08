const { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFStream, PDFString } = require("pdf-lib");

const prohibited = new Set(["AA", "OpenAction", "Launch", "JavaScript", "JS", "EmbeddedFiles", "XFA", "RichMedia",
  "SubmitForm", "ImportData", "GoToR", "GoToE", "Filespec", "FileAttachment", "Sound", "Movie", "3D", "AcroForm", "EmbeddedFile", "RichMediaExecute"]);
const invalid = () => { throw Error("unsupported PDF"); };

async function verify() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) invalid();
    chunks.push(chunk);
  }
  const parsed = await PDFDocument.load(Buffer.concat(chunks), { throwOnInvalidObject: true, updateMetadata: false });
  const visited = new Set();
  function visit(value, depth) {
    if (!(value instanceof PDFName || value instanceof PDFDict || value instanceof PDFArray || value instanceof PDFStream) || visited.has(value)) return;
    if (depth > 50 || visited.size >= 150000) invalid();
    visited.add(value);
    if (value instanceof PDFName && prohibited.has(value.decodeText())) invalid();
    if (value instanceof PDFDict) for (const [key, child] of value.entries()) {
      if (key.decodeText() === "URI" && value.get(PDFName.of("S")) === PDFName.of("URI")) {
        const target = parsed.context.lookup(child);
        if (!(target instanceof PDFString || target instanceof PDFHexString)) invalid();
        const url = new URL(target.decodeText());
        if (!["https:", "http:", "mailto:"].includes(url.protocol) || url.username || url.password) invalid();
      }
      visit(key, depth + 1);
      visit(child, depth + 1);
    }
    if (value instanceof PDFArray) for (const child of value.asArray()) visit(child, depth + 1);
    if (value instanceof PDFStream) visit(value.dict, depth + 1);
  }
  const objects = parsed.context.enumerateIndirectObjects();
  if (objects.length > 30000) invalid();
  for (const [, value] of objects) visit(value, 0);
  const pages = parsed.getPageCount();
  if (pages < 1 || pages > 500) invalid();
}

verify().catch(() => { process.exitCode = 2; });
