import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en";
import es from "./es";

export type AppLanguage = "es" | "en";
export type LanguagePreference = "auto" | AppLanguage;

/** Spanish when the device language is Spanish, English otherwise. */
export function getDeviceLanguage(): AppLanguage {
  try {
    const code = getLocales()[0]?.languageCode?.toLowerCase();
    return code === "es" ? "es" : "en";
  } catch {
    return "en";
  }
}

export function resolveLanguage(pref: LanguagePreference): AppLanguage {
  return pref === "auto" ? getDeviceLanguage() : pref;
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, es: { translation: es } },
  lng: getDeviceLanguage(),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function setAppLanguage(pref: LanguagePreference): void {
  const lng = resolveLanguage(pref);
  if (i18n.language !== lng) {
    i18n.changeLanguage(lng);
  }
}

export default i18n;
