import type { Locale } from "./i18n";

const en = {
  author: "Author name", phrase: "Exact phrase", shown: "On this page", unavailable: "Search is temporarily unavailable.",
  dateRange: "Publication date range", invalidDates: "Choose a valid date range.",
  history: "Recent searches", noHistory: "Your search history is empty.", clear: "Clear search history",
  thesis: "Thesis", dissertation: "Dissertation", conference_paper: "Conference paper", book: "Book",
  chapter: "Book chapter", preprint: "Preprint", other: "Other", keywords: "Keywords",
} as const;
type Copy = { [Key in keyof typeof en]: string };
const dari: Copy = {
  author: "نام نویسنده", phrase: "عبارت دقیق", shown: "در این صفحه", unavailable: "جستجو موقتاً در دسترس نیست.",
  dateRange: "بازهٔ تاریخ نشر", invalidDates: "بازهٔ تاریخی معتبر را انتخاب کنید.",
  history: "جستجوهای اخیر", noHistory: "سابقهٔ جستجوی شما خالی است.", clear: "پاک‌کردن سابقهٔ جستجو",
  thesis: "پایان‌نامه", dissertation: "رسالهٔ دکترا", conference_paper: "مقالهٔ کنفرانس", book: "کتاب",
  chapter: "فصل کتاب", preprint: "پیش‌چاپ", other: "سایر", keywords: "کلیدواژه‌ها",
};
const ps: Copy = {
  author: "د لیکوال نوم", phrase: "کره عبارت", shown: "پر دې پاڼه", unavailable: "لټون اوس مهال شتون نه لري.",
  dateRange: "د خپرېدو نېټو موده", invalidDates: "د نېټو سمه موده وټاکئ.",
  history: "وروستي لټونونه", noHistory: "د لټون تاریخچه مو تشه ده.", clear: "د لټون تاریخچه پاکول",
  thesis: "تیزس", dissertation: "د دوکتورا رساله", conference_paper: "د کنفرانس مقاله", book: "کتاب",
  chapter: "د کتاب څپرکی", preprint: "له چاپ مخکې لیکنه", other: "نور", keywords: "کلیدي ټکي",
};

export const searchCopy = (locale: Locale): Copy => locale === "fa-AF" ? dari : locale === "ps-AF" ? ps : en;
export const academicTypes = ["article", "thesis", "dissertation", "conference_paper", "book", "chapter", "preprint", "report", "dataset", "other"] as const;
