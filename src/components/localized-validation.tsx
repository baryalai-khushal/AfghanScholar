"use client";

import { useEffect } from "react";
import type { Locale } from "@/lib/i18n";
import { problemCopy } from "@/lib/problem-copy";

export function LocalizedValidation({ locale }: { locale: Locale }) {
  useEffect(() => {
    function field(event: Event) {
      const target = event.target;
      return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement ? target : null;
    }
    function setText(event: Event) {
      const input = field(event);
      if (!input) return;
      const state = input.validity;
      const key = state.valueMissing ? "required" :
        state.rangeOverflow || state.rangeUnderflow || state.tooShort || state.tooLong ? "length" : "format";
      input.setCustomValidity(problemCopy(locale, key));
    }
    function clear(event: Event) { field(event)?.setCustomValidity(""); }
    document.addEventListener("invalid", setText, true);
    document.addEventListener("input", clear);
    document.addEventListener("change", clear);
    return () => {
      document.removeEventListener("invalid", setText, true);
      document.removeEventListener("input", clear);
      document.removeEventListener("change", clear);
    };
  }, [locale]);
  return null;
}
