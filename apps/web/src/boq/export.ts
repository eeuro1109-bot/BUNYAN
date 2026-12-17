import { zipSync, strToU8 } from "fflate";
export type Cell = string | number | null;
export type Sheet = { name: string; rows: Cell[][] };
export function csv(rows: Cell[][]) {
  return (
    "\ufeff" +
    rows
      .map((row) =>
        row
          .map((v) => {
            const s = String(v ?? "");
            return (
              '"' +
              (typeof v === "string" && /^\s*[=+@\-\t\r\n]/.test(s)
                ? "'"
                : "") +
              s.replaceAll('"', '""') +
              '"'
            );
          })
          .join(","),
      )
      .join("\r\n")
  );
}
const esc = (s: string) =>
  s
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
function relations(targets: string[]) {
  return (
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    targets
      .map(
        (target, i) =>
          '<Relationship Id="r' +
          i +
          '" Type="' +
          rel +
          "/" +
          (target.startsWith("xl/")
            ? "officeDocument"
            : target === "styles.xml"
              ? "styles"
              : "worksheet") +
          '" Target="' +
          target +
          '"/>',
      )
      .join("") +
    "</Relationships>"
  );
}
// Only numeric and inline string cells are emitted. User content is never a formula.
export function workbook(sheets: Sheet[], rtl: boolean) {
  const files: Record<string, Uint8Array> = {};
  function put(path: string, xml: string) {
    files[path] = strToU8('<?xml version="1.0" encoding="UTF-8"?>' + xml);
  }
  const paths = sheets.map((_, i) => "worksheets/sheet" + (i + 1) + ".xml");
  put("_rels/.rels", relations(["xl/workbook.xml"]));
  put("xl/_rels/workbook.xml.rels", relations([...paths, "styles.xml"]));
  put(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      [...paths, "styles.xml", "workbook.xml"]
        .map(
          (p) =>
            '<Override PartName="/xl/' +
            p +
            '" ContentType="' +
            mime +
            (p === "styles.xml"
              ? "styles"
              : p === "workbook.xml"
                ? "sheet.main"
                : "worksheet") +
            '+xml"/>',
        )
        .join("") +
      "</Types>",
  );
  put(
    "xl/workbook.xml",
    '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      rel +
      '"><sheets>' +
      sheets
        .map(
          (s, i) =>
            '<sheet name="' +
            esc(s.name) +
            '" sheetId="' +
            (i + 1) +
            '" r:id="r' +
            i +
            '"/>',
        )
        .join("") +
      "</sheets></workbook>",
  );
  put(
    "xl/styles.xml",
    '<styleSheet xmlns="' +
      ns +
      '"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00 &quot;IQD&quot;"/></numFmts><fonts count="2"><font><sz val="11"/></font><font><b/><color rgb="FFFFFFFF"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF00796F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"><alignment wrapText="1"/></xf><xf xfId="0" fontId="1" fillId="2" applyFill="1" applyFont="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  );
  sheets.forEach(({ rows }, i) => {
    put(
      "xl/" + paths[i]!,
      '<worksheet xmlns="' +
        ns +
        '"><sheetViews><sheetView workbookViewId="0" rightToLeft="' +
        Number(rtl) +
        '"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="50" customWidth="1"/><col min="3" max="24" width="23" customWidth="1"/></cols><sheetData>' +
        rows
          .map(
            (row, j) =>
              '<row r="' +
              (j + 1) +
              '">' +
              row
                .map((v, k) =>
                  typeof v === "number"
                    ? '<c s="' +
                      (/IQD|د\.ع/.test(String(rows[0]?.[k])) ? 2 : 0) +
                      '"><v>' +
                      v +
                      "</v></c>"
                    : '<c t="inlineStr" s="' +
                      (j ? 0 : 1) +
                      '"><is><t xml:space="preserve">' +
                      esc(v ?? "") +
                      "</t></is></c>",
                )
                .join("") +
              "</row>",
          )
          .join("") +
        "</sheetData></worksheet>",
    );
  });
  return zipSync(files);
}
export function download(ext: string, data: string | Uint8Array) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([typeof data === "string" ? data : new Uint8Array(data)], {
      type: ext === "csv" ? "text/csv;charset=utf-8" : mime + "sheet",
    }),
  );
  a.download = "BUNYAN-BOQ." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
