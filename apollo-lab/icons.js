const paths = {
  wave:'M12 8v7m0-4-4 3-2-2m6-1 4-3V4m-7 17 3-6 4 6M19 4l1-1m-1 4 2 1',
  walk:'m10 9 4 2 2 4m-6-6-3 5H4m6-5 2 7-4 5m4-5 5 4',
  jump:'M12 9v6m0-4-5-3-2-4m7 7 5-3 2-4m-7 11-4 4-3-1m7-3 4 4 3-1M6 22h12',
  look:'M7 20v-3a5 5 0 0 1 10 0v3M9 6h6m2-3 3 3-3 3m3-3h-4',
  reach:'M12 9v6m0-4-5 1-4-2m9 1 5 1 4-2m-12 11 3-6 3 6',
  idle:'M12 9v6m0-4-5 4m5-4 5 4m-8 6 3-6 3 6',
  play:'m9 5 10 7-10 7z',
  pause:'M9 5v14M15 5v14',
  reset:'M4 10a8 8 0 1 1 1.5 7M4 4v6h6',
};
export function icon(name) {
  const head = ['wave','walk','jump','reach','idle'].includes(name) ? '<circle cx="12" cy="5" r="2"/>' : name === 'look' ? '<rect x="8" y="3" width="7" height="7" rx="2"/>' : '';
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${head}<path d="${paths[name] || paths.idle}"/></svg>`;
}
