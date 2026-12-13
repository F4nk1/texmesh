import React from 'react';
import ReactDOM from 'react-dom/client';
import './overleaf/stylesheets/overleaf-main.scss';
import { App } from './App.js';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
