/**
 * Main App component
 * Sets up routing and application layout
 */

import { useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { viVN, enUS } from '@mui/material/locale';
import { viVN as dgViVN, enUS as dgEnUS } from '@mui/x-data-grid/locales';
import CssBaseline from '@mui/material/CssBaseline';
import AppLayout from './components/Layout/AppLayout';
import { useI18n } from './i18n';
import ActivationDialog from './components/License/ActivationDialog';
import TrialBanner from './components/License/TrialBanner';
import {
  getLicenseConfig,
  getLicenseState,
  isLicenseBlocking,
  recheckLicense,
  type LicenseState,
} from './services/licenseService';

// Import pages
import Dashboard from './pages/Dashboard';
import ClientSelection from './pages/ClientSelection';
import FileUpload from './pages/FileUpload';
import PartLibrary from './pages/PartLibrary';
import Nesting from './pages/Nesting';
import Summary from './pages/Summary';
import Settings from './pages/Settings';
import Reports from './pages/Reports';
import DxfEditorTest from './pages/DxfEditorTest';

function App() {
  const { language } = useI18n();
  const [licenseState, setLicenseState] = useState<LicenseState | null>(null);
  const [activationOpen, setActivationOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let intervalId: number | undefined;

    const loadLicense = async () => {
      try {
        const state = await recheckLicense();
        if (!cancelled) setLicenseState(state);
      } catch {
        try {
          const state = await getLicenseState();
          if (!cancelled) setLicenseState(state);
        } catch {
          if (!cancelled) setLicenseState({ state: 'NotActivated' });
        }
      }
    };

    const startPeriodicCheck = async () => {
      try {
        const config = await getLicenseConfig();
        const intervalMs = Math.max(config.check_interval_seconds, 1) * 1000;
        intervalId = window.setInterval(async () => {
          try {
            const state = await recheckLicense();
            if (!cancelled) setLicenseState(state);
          } catch (err) {
            if (!cancelled) {
              setLicenseState({
                state: 'Blocked',
                reason: err instanceof Error ? err.message : String(err),
              });
            }
          }
        }, intervalMs);
      } catch {
        // If config cannot be read, startup check still controls initial state.
      }
    };

    void loadLicense();
    void startPeriodicCheck();
    return () => {
      cancelled = true;
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, []);

  const theme = useMemo(
    () =>
      createTheme(
        {
          palette: {
            primary: {
              main: '#1976d2',
            },
            secondary: {
              main: '#dc004e',
            },
          },
          typography: {
            fontFamily: [
              '-apple-system',
              'BlinkMacSystemFont',
              '"Segoe UI"',
              'Roboto',
              '"Helvetica Neue"',
              'Arial',
              'sans-serif',
            ].join(','),
          },
        },
        language === 'vi' ? viVN : enUS,
        language === 'vi' ? dgViVN : dgEnUS,
      ),
    [language],
  );
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <AppLayout licenseState={licenseState}>
          <TrialBanner state={licenseState} onActivateClick={() => setActivationOpen(true)} />
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/client" element={<ClientSelection />} />
            <Route path="/upload" element={<FileUpload />} />
            <Route path="/library" element={<PartLibrary />} />
            <Route path="/nesting" element={<Nesting />} />
            <Route path="/summary" element={<Summary />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/dxf-editor-test" element={<DxfEditorTest />} />
          </Routes>
        </AppLayout>
        <ActivationDialog
          open={activationOpen || isLicenseBlocking(licenseState)}
          canRecheck={licenseState?.state === 'Blocked'}
          blockingReason={
            licenseState?.state === 'Blocked' || licenseState?.state === 'Expired'
              ? licenseState.reason
              : undefined
          }
          onActivated={(state) => {
            setLicenseState(state);
            setActivationOpen(false);
          }}
        />
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
