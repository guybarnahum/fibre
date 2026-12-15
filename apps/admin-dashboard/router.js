const cleanPath = location.pathname.replace(/\/+$/u, "") || "/";
const threadMatch = cleanPath.match(/^\/thread\/([^/]+)$/u);

if (threadMatch) {
  document.title = "Fibre Admin · Thread";
  import("/thread-page.js").then(({ renderThreadPage }) => renderThreadPage(decodeURIComponent(threadMatch[1])));
} else if (cleanPath === "/" && !new URLSearchParams(location.search).has("mode") && !new URLSearchParams(location.search).has("kind")) {
  document.title = "Fibre Admin · Mission Cockpit";
  import("/cockpit-ui.js").then(({ renderCockpitPage }) => renderCockpitPage());
} else if (cleanPath === "/goals") {
  document.title = "Fibre Admin · Goal Scorecard";
  import("/goals-ui.js").then(({ renderGoalsPage }) => renderGoalsPage());
} else if (cleanPath === "/society") {
  document.title = "Fibre Admin · Society View";
  import("/society-ui.js").then(({ renderSocietyPage }) => renderSocietyPage());
} else if (cleanPath === "/economy") {
  document.title = "Fibre Admin · Economy & Banking";
  import("/economy-ui.js").then(({ renderEconomyPage }) => renderEconomyPage());
} else if (cleanPath === "/conduct") {
  document.title = "Fibre Admin · Conduct Monitoring";
  import("/conduct-ui.js").then(({ renderConductPage }) => renderConductPage());
} else if (cleanPath === "/providers") {
  document.title = "Fibre Admin · AI Providers";
  import("/providers-ui.js").then(({ renderProvidersPage }) => renderProvidersPage());
} else if (cleanPath === "/lab/rehearsals") {
  document.title = "Fibre Admin · Rehearsal Lab";
  import("/rehearsal-lab-ui.js").then(({ renderRehearsalLabPage }) => renderRehearsalLabPage());
} else if (cleanPath === "/library" || cleanPath === "/libraries") {
  document.title = "Fibre Admin · Libraries";
  import("/library-ui.js").then(({ renderLibraryPage }) => renderLibraryPage());
} else if (cleanPath === "/threads") {
  location.replace("/activity?mode=threads");
} else if (cleanPath === "/ops/births") {
  location.replace("/activity?mode=birth-center");
} else if (cleanPath === "/ops/appearance") {
  location.replace("/appearance");
} else if (cleanPath === "/ops/activity") {
  location.replace("/activity");
} else if (cleanPath === "/life") {
  document.title = "Fibre Admin · Life & Causes";
  const birth = new URLSearchParams(location.search).get("birth");
  if (birth !== null) {
    document.title = "Fibre Admin · Birth execution";
    import("/life-genesis-ui.js").then(({ renderGenesisExecutionPage }) => renderGenesisExecutionPage(birth));
  } else {
    import("/life-causes-ui.js").then(({ renderLifeCausesPage }) => renderLifeCausesPage());
  }
} else if (cleanPath === "/world-events") {
  document.title = "Fibre Admin · World Events";
  import("/world-events-ui.js").then(({ renderWorldEventsPage }) => renderWorldEventsPage());
} else if (cleanPath === "/model-quality" || cleanPath === "/lab/model-quality") {
  document.title = "Fibre Admin · Model Quality";
  import("/model-quality-ui.js").then(({ renderModelQualityPage }) => renderModelQualityPage());
} else {
  import("/app.js").then(() => import("/thread-population-ui.js"));
}
