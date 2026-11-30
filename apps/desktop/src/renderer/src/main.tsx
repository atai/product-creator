import { initRendererErrorReporting } from './sentry';
import './api-bridge';
import './globals.css';
import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import Header from '@/components/Header';
import { setUiLanguage } from '@/i18n';
import { PAGES } from '@/routes';

initRendererErrorReporting();

// Header and pages read apps/projects once; reload when the set of opened projects changes
window.pc.onWorkspaceChanged(() => window.location.reload());

function render() {
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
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

// the interface language comes from the app settings (PRODUCTCREATOR-37); a change reloads the window
void window.pc.ui
  .language()
  .then(({ language }) => setUiLanguage(language))
  .catch(() => setUiLanguage('en'))
  .finally(render);
