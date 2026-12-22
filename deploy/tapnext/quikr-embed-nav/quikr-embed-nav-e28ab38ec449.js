if (window.parent !== window && new URLSearchParams(location.search).get('embed') === 'brand-preview' && /^\/p\/[^/]+\/quikr\/?$/.test(location.pathname)) {
  document.documentElement.classList.add('quikr-embed-nav');
}
