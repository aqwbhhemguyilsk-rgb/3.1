
import './polyfills';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary';
import './index.css';
import {initNativePlatform} from './utils/native';
import {
  applyClientFont,
  applyClientFontSize,
  loadClientFont,
  loadClientFontSize,
} from './utils/fontSettings';
import {applyAppLanguage, loadAppLanguage} from './utils/i18n';
import {
  applyComposerBottomOffset,
  loadComposerBottomOffset,
} from './utils/composerSettings';
import {
  applyClientCustomization,
  loadClientCustomization,
} from './utils/clientCustomization';
import {applySavedCloudAccent} from './services/cloudAppearanceService';
import {initAppleButtons} from './utils/appleButtons';
import {initLiquidFlowMenus} from './utils/liquidFlowMenu';
import {initAppleModals} from './utils/appleModal';
import {scheduleAnimationWarmup} from './utils/animationWarmup';
import {applySnowEnabled, loadSnowEnabled} from './utils/snowSettings';

initNativePlatform();
initAppleButtons();
initLiquidFlowMenus();
initAppleModals();
applyClientFont(loadClientFont());
applyClientFontSize(loadClientFontSize());
applyComposerBottomOffset(loadComposerBottomOffset());
applyClientCustomization(loadClientCustomization());
applySavedCloudAccent();
applyAppLanguage(loadAppLanguage());
applySnowEnabled(loadSnowEnabled());

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary variant="fullscreen" label="Luna">
    <App />
  </ErrorBoundary>
);

const dismissBootSplash = () => {
  const splash = document.getElementById('luna-boot-splash');
  if (!splash) return;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      splash.classList.add('is-leaving');
      window.setTimeout(() => {
        splash.remove();
      }, 460);
    });
  });
};

window.setTimeout(dismissBootSplash, 260);
scheduleAnimationWarmup();
