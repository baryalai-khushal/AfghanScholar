import type { Locale } from "./i18n";

export const subjects = ["water", "education", "agriculture", "society"] as const;
export type Subject = (typeof subjects)[number];
export const workTypes = ["article", "report", "dataset"] as const;
export type WorkType = (typeof workTypes)[number];
export const accessTypes = ["open", "restricted", "unknown"] as const;
export type Access = (typeof accessTypes)[number];

const universityData = {
  "kabul-university": {
    name: { en: "Kabul University", "fa-AF": "دانشگاه کابل", "ps-AF": "کابل پوهنتون" },
    place: { en: "Kabul, Afghanistan", "fa-AF": "کابل، افغانستان", "ps-AF": "کابل، افغانستان" },
    url: "https://www.ku.edu.af/en",
  },
  "badghis-university": {
    name: { en: "Badghis University", "fa-AF": "دانشگاه بادغیس", "ps-AF": "بادغیس پوهنتون" },
    place: { en: "Badghis, Afghanistan", "fa-AF": "بادغیس، افغانستان", "ps-AF": "بادغیس، افغانستان" },
  },
  "ghalib-university": {
    name: { en: "Ghalib University", "fa-AF": "دانشگاه غالب", "ps-AF": "غالب پوهنتون" },
    place: { en: "Herat, Afghanistan", "fa-AF": "هرات، افغانستان", "ps-AF": "هرات، افغانستان" },
    url: "https://ghalib.edu.af",
  },
} satisfies Record<string, { name: Record<Locale, string>; place: Record<Locale, string>; url?: string }>;

export type UniversityId = keyof typeof universityData;
export type University = { id: UniversityId; name: Record<Locale, string>; place: Record<Locale, string>; url?: string };
export const universities: University[] = Object.entries(universityData).map(([id, details]) => ({
  id: id as UniversityId, ...details,
}));

export type Contributor = {
  id: string | null;
  name: string;
  initialsName: string;
  affiliation?: UniversityId;
};

function person(given: string, family: string, affiliation?: UniversityId): Contributor {
  const name = given + " " + family;
  return {
    id: name.toLowerCase().replace(/[^a-z\s-]/g, "").replace(/\s+/g, "-"),
    name,
    initialsName: family + ", " + given.split(/\s+/).map((part) => part[0] + ".").join(" "),
    affiliation,
  };
}

const institutionAuthor = (name: string): Contributor => ({ id: null, name, initialsName: name });
const ku: UniversityId = "kabul-university";
const jns = "Journal of Natural Sciences – Kabul University";
const jssh = "Journal of Social Sciences and Humanities";

export type Paper = {
  id: string;
  title: string;
  alternateTitle?: { text: string; language: Locale };
  language: Locale;
  authors: Contributor[];
  year: number;
  type: WorkType;
  access: Access;
  topics: Subject[];
  venue: string;
  summary: string;
  url: string;
  doi?: string;
  volume?: string;
  issue?: string;
  pages?: string;
};

type JournalPaper = Omit<Paper, "url" | "type" | "venue">;
function journalPaper(record: JournalPaper, articleId: number, social = false): Paper {
  return { ...record, type: "article", venue: social ? jssh : jns,
    url: social ? "https://jssh.edu.af/jssh/article/view/" + articleId : "https://jns.edu.af/jns/article/view/" + articleId };
}

// Titles, author order, publication details, and access are based on the linked
// publishers. Summaries are editorial paraphrases. Affiliations are work-specific.
export const papers: Paper[] = [
  journalPaper({
    id: "water-management-afghanistan", title: "Sustainable Water Resource Management in Afghanistan: Challenges and Solutions",
    alternateTitle: { text: "مدیریت پایدار منابع آب در افغانستان: چالش‌ها و راه‌کارها", language: "fa-AF" },
    language: "fa-AF", authors: [person("Rafiullah", "Azimi", "ghalib-university"), person("Hamid", "Dehghani")],
    year: 2026, access: "open", topics: ["water", "agriculture", "society"],
    summary: "This review examines pressures on Afghanistan’s water supply and considers how conservation, irrigation efficiency, and regional cooperation could improve long-term management.",
    doi: "10.62810/jns.v8iSpecial.Issue.504", volume: "8", issue: "Special Issue",
  }, 504),
  journalPaper({
    id: "academic-writing-kabul", title: "Academic Writing Challenges Among English Majors at Kabul University: Anxiety, Idea Organization, and Feedback",
    language: "en", authors: [person("Murtaza", "Malekzada"), person("Abdul Basit", "Alimyar"), person("Qyamudin", "Ziar")],
    year: 2026, access: "open", topics: ["education"],
    summary: "The authors examine factors that make academic writing difficult for English majors at Kabul University, including writing anxiety, ordering ideas, and responding to feedback.",
    doi: "10.62810/jssh.v3i4.450", volume: "3", issue: "4", pages: "1154–1168",
  }, 450, true),
  journalPaper({
    id: "harirud-climate", title: "Assessment of the Effects of Climate Change on the Surface Water of Harirud River Basin",
    alternateTitle: { text: "د هریرود سیندیزې حوزې پر سطحي اوبو باندې د اقلیمي بدلون د اغېزو ارزونه", language: "ps-AF" },
    language: "ps-AF", authors: [person("Samiullah", "Esmati", "badghis-university"), person("Mohammad Dawod", "Shirzad", ku)],
    year: 2026, access: "open", topics: ["water"],
    summary: "This study examines changes in precipitation, temperature, and surface water in the Harirud basin and discusses storage options for water management.",
    doi: "10.62810/jns.v9i1.546", volume: "9", issue: "1", pages: "177–193",
  }, 546),
  journalPaper({
    id: "north-river-drought", title: "Assessment of Drought Impacts in the North River Basin",
    alternateTitle: { text: "تحلیل و ارزیابی اثرات خشکسالی در حوزۀ دریایی شمال", language: "fa-AF" },
    language: "ps-AF", authors: [person("Fazalhaq", "Hassanzay", ku), person("Sediqullah", "Reshteen", ku), person("Asadullah", "Rahmatzai", ku)],
    year: 2026, access: "open", topics: ["water"],
    summary: "Using rainfall measurements from 13 stations, the researchers compare statistical drought indices and estimate how often drought events of different severities may recur.",
    doi: "10.62810/jns.v8iSpecial.Issue.507", volume: "8", issue: "Special Issue", pages: "207–240",
  }, 507),
  journalPaper({
    id: "kabul-rainwater-harvesting", title: "Assessment of Potential for Groundwater Recharge Using Rainwater Harvesting from Building Rooftops at Kabul University",
    alternateTitle: { text: "د کابل پوهنتون د چتونو باراني اوبو په واسطه د ځمکې لاندې اوبو د تغذيې ارزونه", language: "ps-AF" },
    language: "ps-AF", authors: [person("Sediqullah", "Danish"), person("Ahmad Fawad", "Ehsas", ku)],
    year: 2026, access: "open", topics: ["water"],
    summary: "The authors use building footprints, rainfall estimates, and terrain analysis to examine whether rooftop rainwater at Kabul University could replenish groundwater.",
    doi: "10.62810/jns.v9i1.567", volume: "9", issue: "1", pages: "155–175",
  }, 567),
  journalPaper({
    id: "kabul-river-water", title: "Water Assessment in Kabul River Basin",
    alternateTitle: { text: "د کابل سیند په حوزه کې د اوبو آرزونه", language: "ps-AF" },
    language: "ps-AF", authors: [person("Abdul Ghias", "Safi", ku)],
    year: 2021, access: "restricted", topics: ["water"],
    summary: "The paper examines water flow and precipitation in the Kabul River Basin and considers the effects of changing water availability on infrastructure.",
    doi: "10.62810/jns.v4i2.206", volume: "4", issue: "2", pages: "47–65",
  }, 206),
  journalPaper({
    id: "sanjab-surface-runoff", title: "Estimation of Surface Runoff Using SCS-CN Remote Sensing and GIS in Sanjab Watershed",
    alternateTitle: { text: "تخمین جریان سطحی حوزه آبریز سنجاب با استفاده از سنجش از دور اس سی اس- سی ان و جی آی اس", language: "fa-AF" },
    language: "en", authors: [person("Mujeebullah", "Mujeeb", ku), person("Shafiullah", "Hushmand")],
    year: 2026, access: "open", topics: ["water", "agriculture"],
    summary: "The study models runoff in the Sanjab watershed in Herat using satellite information and the curve number method to inform irrigation and watershed planning.",
    doi: "10.62810/jns.v8iSpecial.Issue.514", volume: "8", issue: "Special Issue", pages: "303–320",
  }, 514),
  journalPaper({
    id: "eurasian-connectivity", title: "Contested Connectivity: Afghanistan in Eurasian Geoeconomic Networks and Development Scenarios",
    language: "en", authors: [person("Ziaulhaq", "Zargham")],
    year: 2026, access: "open", topics: ["society"],
    summary: "The article considers Afghanistan’s place in Eurasian economic networks and the development scenarios associated with regional connectivity.",
    doi: "10.62810/jssh.v3i4.431", volume: "3", issue: "4", pages: "962–987",
  }, 431, true),
  {
    id: "afghanistan-learning-poverty", title: "Afghanistan Learning Poverty Brief",
    language: "en", authors: [institutionAuthor("World Bank")], year: 2024, access: "open", type: "report",
    topics: ["education", "society"], venue: "World Bank",
    summary: "This country brief uses the learning poverty indicator to describe barriers to school attendance and basic reading proficiency in Afghanistan.",
    url: "https://documents1.worldbank.org/curated/en/099090524113029149/pdf/P179209-1dc2081b-5262-4828-b5b9-13244dd517e2.pdf",
  },
  {
    id: "central-asia-hydrologic-monitoring", title: "A Central Asia hydrologic monitoring dataset for food and water security applications in Afghanistan",
    language: "en", authors: [
      person("Amy", "McNally"), person("Jossy", "Jacob"), person("Kristi", "Arsenault"), person("Kimberly", "Slinski"),
      person("Daniel P.", "Sarmiento"), person("Andrew", "Hoell"), person("Shahriar", "Pervez"), person("James", "Rowland"),
      person("Mike", "Budde"), person("Sujay", "Kumar"), person("Christa", "Peters-Lidard"), person("James P.", "Verdin"),
    ], year: 2022, access: "open", type: "article", topics: ["water", "agriculture"],
    summary: "Two hydrologic data streams supply information on precipitation, snow, and other environmental conditions for routine food and water security monitoring.",
    venue: "Earth System Science Data", doi: "10.5194/essd-14-3115-2022", volume: "14", issue: "7", pages: "3115–3135",
    url: "https://essd.copernicus.org/articles/14/3115/2022/",
  },

  {
    id: "fldas-central-asia", title: "FLDAS Noah Land Surface Model L4 Central Asia Daily 0.01 x 0.01 degree",
    language: "en", authors: [person("Jossy", "Jacob"), person("Kimberly", "Slinski")],
    year: 2021, access: "open", type: "dataset", topics: ["water", "agriculture"],
    venue: "NASA Goddard Earth Sciences Data and Information Services Center",
    summary: "Daily gridded hydrologic model output for Central Asia supports drought monitoring and water availability analysis across Afghanistan and neighboring regions.",
    doi: "10.5067/VQ4CD3Y9YC0R", url: "https://doi.org/10.5067/VQ4CD3Y9YC0R",
  },
];
