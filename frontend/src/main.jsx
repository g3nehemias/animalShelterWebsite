import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { readRoute } from './accountNavigation.js';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App initialRoute={readRoute(window)} />
  </React.StrictMode>
);
