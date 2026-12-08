import type { Locale } from "./i18n";

const en = {
  login: "Sign in", register: "Create an account", verify: "Finish registration",
  forgot: "Forgot password?", reset: "Choose a new password",
  loginHint: "Access your research library and profile.",
  registerHint: "We’ll email a secure link to verify your address and set up your account.",
  verifyHint: "Choose your password and tell us how you use AfghanScholar.",
  forgotHint: "Enter the email address you use to sign in.",
  resetHint: "Set a new password for your AfghanScholar account.",
  email: "Email address", password: "Password", passwordHint: "Use at least 15 characters.",
  confirm: "Confirm password", mismatch: "The passwords must match.",
  name: "Full name", role: "Account type", student: "Student", researcher: "Researcher",
  administrator: "Administrator", send: "Send email", checkEmail: "Check your inbox",
  mailHint: "If the address is eligible, you’ll receive an email with the next step.",
  verified: "Your email is verified. You can sign in now.", resetDone: "Your password has been changed.", 
  invalidLink: "This link is invalid or has expired. Request a new email.",
  invalidCredentials: "Check your email address and password, then try again.",
  invalidCode: "Check your sign-in details and authenticator code, then try again.",
  authenticator: "Authenticator code", codeHint: "Use the six-digit code from your authenticator app.",
  unavailable: "This service is temporarily unavailable. Try again later.",
  invalid: "Check the information you entered and try again.", slow: "Too many attempts. Try again later.",
  conflict: "These details are already in use or conflict with another record.",
  forbidden: "You don’t have permission to perform this action.",
  account: "My account", editAccount: "Account details", save: "Save changes", saved: "Changes saved.",
  signOut: "Sign out", profile: "Researcher profile", createProfile: "Create researcher profile",
  biography: "Biography", university: "University", department: "Department", noSelection: "Select an option",
  interests: "Research interests", interestsHint: "Separate interests with commas.", publications: "Publications",
  academicLinks: "Academic links", linkHint: "Add one entry per line in the format Title | https://example.org",
  public: "Make this profile public", viewProfile: "View public profile", selfReported: "Self-reported researcher profile",
  adminRestricted: "You need an administrator account and authenticator verification to open that page.",
} as const;

type Copy = { [Key in keyof typeof en]: string };
const dari: Copy = {
  login: "ورود", register: "ایجاد حساب", verify: "تکمیل ثبت‌نام", forgot: "رمز عبور را فراموش کرده‌اید؟", reset: "انتخاب رمز عبور جدید",
  loginHint: "به کتابخانه و نمایهٔ پژوهشی خود دسترسی داشته باشید.",
  registerHint: "برای تأیید آدرس و ایجاد حساب، پیوند امنی به ایمیل‌تان می‌فرستیم.",
  verifyHint: "رمز عبور و نوع حساب خود را انتخاب کنید.", forgotHint: "آدرس ایمیل حساب خود را وارد کنید.",
  resetHint: "برای حساب افغان اسکالر خود رمز تازه‌ای تعیین کنید.", email: "آدرس ایمیل", password: "رمز عبور",
  passwordHint: "دست‌کم ۱۵ نویسه استفاده کنید.", confirm: "تأیید رمز عبور", mismatch: "دو رمز عبور باید یکسان باشند.",
  name: "نام کامل", role: "نوع حساب", student: "محصل", researcher: "پژوهشگر", administrator: "مدیر",
  send: "فرستادن ایمیل", checkEmail: "ایمیل خود را بررسی کنید", mailHint: "اگر آدرس واجد شرایط باشد، ایمیل راهنما دریافت خواهید کرد.",
  verified: "ایمیل‌تان تأیید شد. اکنون می‌توانید وارد شوید.", resetDone: "رمز عبور شما تغییر کرد.",
  invalidLink: "پیوند نامعتبر یا منقضی است. ایمیل تازه‌ای درخواست کنید.", invalidCredentials: "ایمیل و رمز عبور را بررسی و دوباره تلاش کنید.",
  invalidCode: "اطلاعات ورود و کُد را بررسی و دوباره تلاش کنید.", authenticator: "کُد تأیید", codeHint: "کُد شش‌رقمی برنامهٔ تأیید را وارد کنید.",
  unavailable: "این سرویس موقتاً در دسترس نیست. بعداً تلاش کنید.", invalid: "اطلاعات واردشده را بررسی کنید.",
  slow: "تلاش‌های زیادی انجام شده است. بعداً تلاش کنید.", conflict: "این اطلاعات قبلاً استفاده شده یا با اطلاعات دیگری تداخل دارد.",
  forbidden: "شما اجازهٔ انجام این کار را ندارید.", account: "حساب من", editAccount: "مشخصات حساب", save: "ذخیرهٔ تغییرات", saved: "تغییرات ذخیره شد.",
  signOut: "خروج", profile: "نمایهٔ پژوهشگر", createProfile: "ایجاد نمایهٔ پژوهشگر", biography: "زندگی‌نامه", university: "دانشگاه",
  department: "دیپارتمنت", noSelection: "انتخاب کنید", interests: "علاقه‌های پژوهشی", interestsHint: "علاقه‌ها را با ویرگول جدا کنید.",
  publications: "آثار منتشرشده", academicLinks: "پیوندهای علمی", linkHint: "هر سطر یک مورد با قالب عنوان | https://example.org",
  public: "این نمایه عمومی باشد", viewProfile: "نمایش نمایهٔ عمومی", selfReported: "نمایهٔ خوداظهاری پژوهشگر",
  adminRestricted: "برای باز کردن این صفحه، حساب مدیر و تأیید دومرحله‌ای لازم است.",
};
const pashto: Copy = {
  login: "ننوتل", register: "حساب جوړول", verify: "نوم‌لیکنه بشپړه کړئ", forgot: "پټنوم مو هېر شوی؟", reset: "نوی پټنوم وټاکئ",
  loginHint: "خپل کتابتون او څېړنیز پروفایل ته لاسرسی ومومئ.",
  registerHint: "د برېښنالیک د تایید او حساب جوړولو لپاره خوندي تړونی دراستوو.",
  verifyHint: "خپل پټنوم او د حساب ډول وټاکئ.", forgotHint: "د حساب برېښنالیک پته ولیکئ.",
  resetHint: "د افغان سکالر حساب لپاره نوی پټنوم وټاکئ.", email: "برېښنالیک", password: "پټنوم",
  passwordHint: "لږ تر لږه ۱۵ کرکټرونه وکاروئ.", confirm: "پټنوم تایید کړئ", mismatch: "پټنومونه باید یو شان وي.",
  name: "بشپړ نوم", role: "د حساب ډول", student: "محصل", researcher: "څېړونکی", administrator: "مدیر",
  send: "برېښنالیک ولېږئ", checkEmail: "خپل برېښنالیک وګورئ", mailHint: "که پته د شرایطو وړ وي، د بل ګام لارښوونې درلېږل کېږي.",
  verified: "ستاسې برېښنالیک تایید شو. اوس ننوتلی شئ.", resetDone: "ستاسې پټنوم بدل شو.",
  invalidLink: "تړونی ناسم دی یا پای ته رسېدلی. نوی برېښنالیک وغواړئ.", invalidCredentials: "برېښنالیک او پټنوم وګورئ او بیا هڅه وکړئ.",
  invalidCode: "د ننوتلو معلومات او کوډ وګورئ او بیا هڅه وکړئ.", authenticator: "د تایید کوډ", codeHint: "د تایید له اپلیکیشن څخه شپږ عددي کوډ وکاروئ.",
  unavailable: "دا خدمت موقتاً نشته. وروسته بیا هڅه وکړئ.", invalid: "داخل شوي معلومات وګورئ.",
  slow: "ډېرې هڅې شوې دي. وروسته بیا هڅه وکړئ.", conflict: "دا معلومات له شته معلوماتو سره ټکر لري یا مخکې کارول شوي.",
  forbidden: "تاسې د دې کار اجازه نه لرئ.", account: "زما حساب", editAccount: "د حساب معلومات", save: "بدلونونه خوندي کړئ", saved: "بدلونونه خوندي شول.",
  signOut: "وتل", profile: "د څېړونکي پروفایل", createProfile: "د څېړونکي پروفایل جوړول", biography: "ژوندلیک", university: "پوهنتون",
  department: "څانګه", noSelection: "یو انتخاب وکړئ", interests: "څېړنیزې علاقې", interestsHint: "علاقې په کامه سره جلا کړئ.",
  publications: "خپرې شوې لیکنې", academicLinks: "علمي تړوني", linkHint: "په هره کرښه کې یو توکی په دې بڼه ولیکئ: سرلیک | https://example.org",
  public: "پروفایل عام کړئ", viewProfile: "عام پروفایل وګورئ", selfReported: "د څېړونکي خپله ورکړل شوې پېژندنه",
  adminRestricted: "دې پاڼې ته د مدیر حساب او دوه پړاوه تایید اړین دي.",
};

export const authCopy = (locale: Locale): Copy => locale === "fa-AF" ? dari : locale === "ps-AF" ? pashto : en;

export function authError(locale: Locale, code: string, usingMfa = false) {
  const m = authCopy(locale);
  switch (code) {
    case "INVALID_LINK": return m.invalidLink;
    case "INVALID_CREDENTIALS": return usingMfa ? m.invalidCode : m.invalidCredentials;
    case "INVALID_INPUT": return m.invalid;
    case "TRY_LATER": return m.slow;
    case "RECORD_CONFLICT": return m.conflict;
    case "FORBIDDEN": return m.forbidden;
    default: return m.unavailable;
  }
}
