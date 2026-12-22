import { setLang, useLang, useT, type Lang } from "./i18n";

/** Each language is listed in its own name, the way language pickers usually do. */
const OPTIONS: Array<{ value: Lang; label: string }> = [
  { value: "zh", label: "简体中文" },
  { value: "en", label: "English" },
];

export default function SettingsPane() {
  const t = useT();
  const lang = useLang();

  return (
    <>
      <div className="panel-header">
        <h1>{t("Settings")}</h1>
      </div>

      <div className="settings-pane">
        <div className="settings-group">
          <span className="settings-label">{t("Interface language")}</span>
          <p className="settings-hint">{t("Choose the language used by the interface. Changes apply immediately.")}</p>
          <div className="settings-options" role="radiogroup" aria-label={t("Interface language")}>
            {OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={lang === option.value}
                className={`settings-option ${lang === option.value ? "active" : ""}`}
                onClick={() => setLang(option.value)}
              >
                <span className="settings-radio" aria-hidden="true" />
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}