/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { Component } from 'react';

function webgl2Available() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

// Keeps the sidebar usable when a page throws, e.g. a 3D page on a browser
// without WebGL 2 (three.js has required it since r163). Reset by `key`.
export default class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const message = String((error && error.message) || error);
    // three.js throws this when it cannot get a WebGL 2 context.
    const noWebgl2 = /creating WebGL context/i.test(message) && !webgl2Available();
    return (
      <div className="page-error" role="alert" style={{ padding: 24 }}>
        <h2>This page could not be shown</h2>
        <p>
          {noWebgl2
            ? 'The 3D views need WebGL 2, which this browser or device does not provide.'
            : message}
        </p>
      </div>
    );
  }
}
