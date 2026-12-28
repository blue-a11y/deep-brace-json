import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './app.tsx';
import { waitForWorkspaceStyles } from './lib/layout/workspace-styles';
import { hydratePanelLayoutStorage } from './lib/storage/panel-layout-storage';
import { removeLegacyTabGuide } from './lib/storage/storage';
import { reportStorageIssue } from './lib/storage/storage-status';
import { hydrateTabScrollStorage } from './lib/storage/tab-scroll';
import { applyCodeFont, applyCodeStyle, applyTheme, useStore } from './store/use-store';

const renderApp = () => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
};

const initializeApp = async () => {
  removeLegacyTabGuide();
  await Promise.all([
    waitForWorkspaceStyles(),
    Promise.resolve(useStore.persist.rehydrate()).then(async () => {
      const { isFocusMode, tabs } = useStore.getState();
      document
        .querySelector('.startup-shell')
        ?.dispatchEvent(
          new CustomEvent('workspace-layout', { detail: { isFocusMode, tabCount: tabs.length } }),
        );
      const results = await Promise.allSettled([
        hydratePanelLayoutStorage(),
        hydrateTabScrollStorage(),
      ]);
      for (const result of results) {
        if (result.status === 'rejected') reportStorageIssue('database', result.reason);
      }
    }),
  ]);
  applyTheme(useStore.getState().isDark);
  applyCodeFont(useStore.getState().codeFont);
  applyCodeStyle(useStore.getState().isCodeBold, useStore.getState().isCodeItalic);
  renderApp();
};

void initializeApp().catch(error => {
  console.error('工作区启动失败。', error);
  const status = document.querySelector('.startup-shell [role="status"]');
  if (status) status.textContent = '工作区样式加载失败，请重新加载。';
});
