/**
 * Main App component
 * Sets up routing and application layout
 */

import { useMemo } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { viVN, enUS } from '@mui/material/locale';
import { viVN as dgViVN, enUS as dgEnUS } from '@mui/x-data-grid/locales';
import CssBaseline from '@mui/material/CssBaseline';
import AppLayout from './components/Layout/AppLayout';
import { useI18n } from './i18n';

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
        <AppLayout>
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
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
