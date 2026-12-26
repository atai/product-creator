import { initRendererErrorReporting } from './sentry';
import './api-bridge';
import './globals.css';
import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { catalogRefresh } from '@/catalogRefresh';
import Header from '@/components/Header';
import { setUiLanguage } from '@/i18n';
import { PAGES } from '@/routes';
import { loadScreenStates, ScreenStateSync } from '@/screenState';

initRendererErrorReporting();

// A catalog write refreshes the open screens in place (app.ui.refresh, PRODUCTCREATOR-91); the window reloads
// only when the set of projects or their components changes (or the interface language, which the main
// process reloads itself)
catalogRefresh();

function render() {
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <ScreenStateSync />
      <Suspense fallback={null}>
        <div className="app-shell">
          <Header />
          <main className="app-main">
            <Routes>
              {PAGES.map((page) => (
                <Route key={page.path} path={page.path} element={page.element} />
              ))}
            </Routes>
          </main>
        </div>
      </Suspense>
    </HashRouter>
  </StrictMode>
);
}

// the interface language comes from the app settings (PRODUCTCREATOR-37); a change reloads the window.
// The saved screen state (PRODUCTCREATOR-50) is loaded before the first render, so a screen opens restored.
void Promise.all([
  window.pc.ui
    .language()
    .then(({ language }) => setUiLanguage(language))
    .catch(() => setUiLanguage('en')),
  loadScreenStates(),
]).finally(render);
