import type { SavedVocabItem } from "./types";

export function escapeCsvCell(value: string): string {
  let safe = value.replace(/\r?\n/g, " ");
  // Neutralize spreadsheet formula injection (=, +, -, @, leading tab)
  if (/^[=+\-@\t]/.test(safe)) {
    safe = `'${safe}`;
  }
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob(["\uFEFF" + content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Export saved vocabulary as standard UTF-8 CSV (Excel / Google Sheets compatible).
 */
export function exportVocabCsv(items: SavedVocabItem[]): void {
  const headers = [
    "Word / Phrase",
    "Surface Form",
    "Reading",
    "Language",
    "CEFR",
    "Category",
    "Part of Speech",
    "Contextual Meaning (EN)",
    "Burmese Meaning (MY)",
    "Literal Meaning",
    "Usage Note",
    "Example Sentence",
    "Example English",
    "Example Burmese",
    "Source Video",
    "Source Subtitle",
  ];

  const rows = items.map((item) =>
    [
      item.lemma,
      item.surfaceForm,
      item.reading || "",
      item.sourceLang.toUpperCase(),
      item.cefrLevel,
      item.category,
      item.partOfSpeech,
      item.contextualMeaning,
      item.burmeseMeaning || "",
      item.literalMeaning || "",
      item.usageNote || "",
      item.exampleSentence.target,
      item.exampleSentence.english || "",
      item.exampleSentence.burmese || "",
      item.videoTitle,
      item.sourceSubtitleLine,
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  const csv = [headers.join(","), ...rows].join("\n");
  triggerDownload(csv, `lets-learn-vocab-${Date.now()}.csv`, "text/csv;charset=utf-8");
}

/**
 * Export saved vocabulary as Anki-ready Tab-Separated Values (Front / Back / Tags).
 */
export function exportVocabAnkiTsv(items: SavedVocabItem[]): void {
  const cleanTab = (s: string) => s.replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
  const esc = (s: string) => escapeHtml(s);

  const rows = items.map((item) => {
    const front = [
      `<b>${esc(item.lemma)}</b>`,
      item.reading ? `<div style="color:#888">${esc(item.reading)}</div>` : "",
      item.sourceSubtitleLine
        ? `<div style="margin-top:6px;font-size:0.9em">${esc(item.sourceSubtitleLine)}</div>`
        : "",
    ]
      .filter(Boolean)
      .join("");

    const back = [
      `<b>${esc(item.contextualMeaning)}</b>`,
      item.burmeseMeaning ? `<div style="margin-top:4px">${esc(item.burmeseMeaning)}</div>` : "",
      `<div style="color:#888">${esc(item.partOfSpeech)} · ${esc(item.cefrLevel)}</div>`,
      item.literalMeaning ? `<div><i>Literal:</i> ${esc(item.literalMeaning)}</div>` : "",
      item.usageNote ? `<div><i>Note:</i> ${esc(item.usageNote)}</div>` : "",
      `<div style="margin-top:6px">${esc(item.exampleSentence.target)}${
        item.exampleSentence.english ? ` — ${esc(item.exampleSentence.english)}` : ""
      }${item.exampleSentence.burmese ? `<br>${esc(item.exampleSentence.burmese)}` : ""}</div>`,
    ]
      .filter(Boolean)
      .join("");

    const tags = [
      "lets-learn",
      item.sourceLang,
      item.cefrLevel,
      item.category,
    ].join(" ");

    return [cleanTab(front), cleanTab(back), cleanTab(tags)].join("\t");
  });

  const tsv = rows.join("\n");
  triggerDownload(tsv, `lets-learn-anki-${Date.now()}.tsv`, "text/tab-separated-values;charset=utf-8");
}
