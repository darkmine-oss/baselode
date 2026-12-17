/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { Link, useLocation } from 'react-router-dom';
import './Sidebar.css';
import { useZoomContext } from '../context/ZoomContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';

const MENU = [
  { path: '/', label: 'Map' },
  { path: '/drillhole', label: '3D Scene' },
  { path: '/drillhole-2d', label: 'Strip Log' },
  { path: '/strip-log-gallery', label: 'Strip Log Gallery' },
  { path: '/block-model', label: 'Block Models' },
  { path: '/polygon-blocks', label: 'Polygon Blocks' },
  { path: '/core-photo', label: 'Core Photos' },
  { path: '/analytics', label: 'Analytics Plots' },
  { path: '/idw-volume', label: 'IDW Volume' },
  { path: '/geophysics-raster', label: 'Geophysics Raster' },
  { path: '/chat-helpers', label: 'Chat Helpers' },
  // { path: '/raster-demo', label: 'Raster Overlay' },
];

// Layout and theme switch follow baselode-frontend's sidebar; the look comes
// from the baselode-style tokens.
function Sidebar() {
  const location = useLocation();
  const { zoomLevel } = useZoomContext();
  const { theme, setTheme, glass, setGlass } = useTheme();

  return (
    <nav className="sidebar">
      <div className="sidebar-header">
        <div className="brand-eyebrow">Darkmine</div>
        <h1 className="brand-title">Baselode Demo</h1>
        <span className="sidebar-version">v{__APP_VERSION__}</span>
      </div>

      <ul className="sidebar-menu">
        {MENU.map((item) => (
          <li key={item.path}>
            <Link to={item.path} className={location.pathname === item.path ? 'active' : ''}>
              <span className="label">{item.label}</span>
            </Link>
          </li>
        ))}
      </ul>

      <div id="map-controls-slot" className="sidebar-slot" />

      <div className="sidebar-footer">
        <div id="data-source-slot" className="data-source-info" />
        {location.pathname === '/' && (
          <span className="zoom-label">Zoom: {zoomLevel}</span>
        )}
      </div>

      <div className="sidebar-footer-actions">
        <div className="theme-toggle" role="group" aria-label="Theme">
          <button
            type="button"
            className={`theme-toggle-btn${theme === 'light' ? ' active' : ''}`}
            onClick={() => setTheme('light')}
            aria-pressed={theme === 'light'}
            aria-label="Light theme"
            title="Light theme"
          >
            <SunIcon />
          </button>
          <button
            type="button"
            className={`theme-toggle-btn${theme === 'dark' ? ' active' : ''}`}
            onClick={() => setTheme('dark')}
            aria-pressed={theme === 'dark'}
            aria-label="Dark theme"
            title="Dark theme"
          >
            <MoonIcon />
          </button>
          <span className="theme-toggle-divider" aria-hidden="true" />
          <button
            type="button"
            className={`theme-toggle-btn${glass ? ' active' : ''}`}
            onClick={() => setGlass(!glass)}
            aria-pressed={glass}
            aria-label="Liquid glass"
            title="Liquid glass"
          >
            <GlassIcon />
          </button>
        </div>
        <Link to="/attribution" className={`source-link${location.pathname === '/attribution' ? ' active' : ''}`}>
          Data Attribution
        </Link>
        <a href="https://github.com/darkmine-oss/baselode" target="_blank" rel="noopener noreferrer" className="source-link">
          Source Code
        </a>
      </div>
    </nav>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="M4.93 4.93l1.41 1.41" />
      <path d="M17.66 17.66l1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="M4.93 19.07l1.41-1.41" />
      <path d="M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function GlassIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.7c3.6 4.1 6 7.4 6 10.3a6 6 0 0 1-12 0c0-2.9 2.4-6.2 6-10.3z" />
      <path d="M9.2 13.6a2.9 2.9 0 0 0 2.4 2.6" />
    </svg>
  );
}

export default Sidebar;
