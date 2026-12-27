import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from '@/components/ThemeProvider';
import FolioEditor from '@/components/FolioEditor';
import '@/app/globals.css';
import './zoom';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <FolioEditor />
    </ThemeProvider>
  </React.StrictMode>
);
