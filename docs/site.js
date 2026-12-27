const language = document.documentElement.lang;
const base = new URL(language === "es" ? "../" : "./", location.href);
try {
	const preferred =
		localStorage.getItem("language") || (navigator.language.toLowerCase().startsWith("es") ? "es" : "en");
	if (language !== preferred) location.replace(new URL(preferred === "es" ? "es/index.html" : "index.html", base));
} catch {}
document.addEventListener("click", (e) => {
	const a = e.target.closest("[hreflang]");
	if (a) {
		try {
			localStorage.setItem("language", a.hreflang);
		} catch {}
	}
});
