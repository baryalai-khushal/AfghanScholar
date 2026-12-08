"use client";

import { useId, useRef, useState } from "react";
import { Clipboard, Download, Quote, X } from "lucide-react";
import { Button } from "./ui/button";
import { t, type Locale } from "@/lib/i18n";
import { discoveryCopy } from "@/lib/discovery-copy";
import { citationDownloads, citationFormats, citationLabels, type CitationFormat } from "@/lib/citation-formats";
import type { CitationMissing } from "@/server/citation-export";

export function CitationDialog({ locale, formats, missing = [], id, apa, bibtex }: {
  locale: Locale; id: string; formats?: Record<CitationFormat, string>; missing?: CitationMissing[]; apa?: string; bibtex?: string;
}) {
  const m = t(locale);
  const c = discoveryCopy(locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const labelId = useId();
  const formatId = useId();
  const [format, setFormat] = useState<CitationFormat>("apa");
  const [status, setStatus] = useState("");
  const text = (formats ? formats[format] : format === "bibtex" ? bibtex : apa) ?? "";
  const missingLabels: Record<CitationMissing, string> = {
    authors: c.missingAuthors, date: c.missingDate, venue: c.missingVenue, identifier: c.missingIdentifier, nameParts: c.missingNameParts,
    doi: c.missingDoi, editors: c.missingEditors, publisher: c.missingPublisher,
  };

  async function copy() {
    try { await navigator.clipboard.writeText(text); setStatus(m.copied); }
    catch { setStatus(m.clipboardError); }
  }

  function download() {
    if (format !== "bibtex" && format !== "ris") return;
    const file = citationDownloads[format];
    const blob = new Blob([text], { type: file.mediaType + ";charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = id + "." + file.extension;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <>
    <Button size="small" variant="ghost" onClick={() => { setStatus(""); dialog.current?.showModal(); }}>
      <Quote size={16} aria-hidden />{m.cite}
    </Button>
    <dialog className="dialog" ref={dialog} aria-labelledby={labelId}>
      <div className="dialog-header">
        <h2 id={labelId}>{m.export}</h2>
        <Button size="icon" variant="ghost" aria-label={m.close} onClick={() => dialog.current?.close()} autoFocus><X size={20} aria-hidden /></Button>
      </div>
      <fieldset className="format-picker">
        <legend className="sr-only">{m.export}</legend>
        {(formats ? citationFormats : ["apa", "bibtex"] as const).map((value) => <label key={value}>
          <input type="radio" name={formatId} checked={format === value} onChange={() => { setFormat(value); setStatus(""); }} />
          <span>{citationLabels[value]}</span>
        </label>)}
      </fieldset>
      <pre dir="auto" tabIndex={0}>{text}</pre>
      {missing.length > 0 && <div className="citation-missing"><p><strong>{c.missing}</strong></p>
        <ul>{missing.map((key) => <li key={key}>{missingLabels[key]}</li>)}</ul></div>}
      <div className="dialog-actions">
        <Button onClick={copy}><Clipboard size={16} aria-hidden />{m.copy}</Button>
        {(format === "bibtex" || format === "ris") &&
          <Button variant="outline" onClick={download}><Download size={16} aria-hidden />{m.download}</Button>}
      </div>
      <p role="status" className="dialog-status">{status}</p>
    </dialog>
  </>;
}
