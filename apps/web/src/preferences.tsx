import { useState, useLayoutEffect, useEffect } from "react";

import { language, defaultLocale, type Locale } from "@bunyan/i18n";
export function usePreferences() {
  const [locale, setLocale] = useState<Locale>(
    localStorage.getItem("locale") === "en" ? "en" : defaultLocale,
  );
  const [dark, setDark] = useState(
    (localStorage.getItem("theme") ??
      (matchMedia("(prefers-color-scheme:dark)").matches
        ? "dark"
        : "light")) === "dark",
  );
  const ar = locale === "ar";
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const themeLabel = dark
    ? t("الوضع الفاتح", "Light mode")
    : t("الوضع الداكن", "Dark mode");
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = language[locale].direction;
    root.dataset.theme = dark ? "dark" : "light";

    localStorage.setItem("locale", locale);
    localStorage.setItem("theme", root.dataset.theme);
  }, [locale, dark]);
  return { locale, setLocale, ar, t, dark, setDark, themeLabel };
}
export type Translate = ReturnType<typeof usePreferences>["t"];
export function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 44" fill="currentColor">
      <path d="M2 12 20 2l18 10v8L20 10 9 16v15l-7-4Z" />
      <path d="m13 18 7-4 18 10v8L20 22v10l7-4 7 4-14 9-7-4Z" />
    </svg>
  );
}
