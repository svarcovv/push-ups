'use strict';
const Art = (() => {
  const shape={
    laptop:'M4 16V4h16v12M4 16l-3 4h22l-3-4H4ZM9 8l2 3 4-4',key:'M16 3a5 5 0 1 1-3 9L5 20H2v-4l9-8a5 5 0 0 1 5-5Zm1 4h.3',
    eye:'M2 12Q12 -3 22 12 12 27 2 12Zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0',hide:'M3 3l18 18M3 12q2-4 5-5m3-2q7 0 11 7l-4 4m-3 2q-7 3-13-6',
    clock:'M12 2a10 10 0 1 0 .1 20A10 10 0 0 0 12 2ZM12 6v6l4 2',
    home:'M3 11 12 3l9 8M5 10v10l5 .2v-6l4-.2v6h5V10',
    chart:'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
    calendar:'M5 5l14-.3q2 0 2 2L20.8 19q0 2-2 2L5 21q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M7 14h1m4 0h1m4 0h.2M7 17h1m4 0h1',
    group:'M6 17c-4-1-5 1-5 3M5 7a3 3 0 1 0 .1 6M18 7a3 3 0 1 1 0 6M18 17q5-1 5 3M5 21q0-6 7-6t7 6M12 3a4.2 4.2 0 1 0 .1 8.4A4.2 4.2 0 0 0 12 3Z',
    moon:'M20.7 14.5A9.1 9.1 0 0 1 9.6 3.2a9.3 9.3 0 1 0 11.1 11.3ZM17 2v5m-2.5-2.5h5m1 3.5v3M19 9.5h3',
    sun:'M12 7a5 5 0 1 0 .1 10A5 5 0 0 0 12 7ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
    down:'m6 9 6 6 6-6',plus:'M4 12h16M12 4v16',minus:'M4 12h16',close:'M5 5l14 14m0-14L5 19',back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',check:'m4 12 5 5L20 6',
    trash:'M3 6h18M9 5V3h6v2M6 7l1 14h10l1-14m-8 3v7m4-7v7',
    edit:'m3 21 5-1L21 7l-4-4L4 16ZM14 6l4 4',
    userPlus:'M2 21q0-7 7-7t7 7M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8Zm7 7h7m-3.5-3.5v7',
    history:'M3 10a9 9 0 1 1 2 8M2 5l.5 6L8 10m4-3v6l4 2',
    mail:'M3 5h18v14H3ZM4 6l8 7 8-7',cup:'M6 3h12v5q0 7-6 7T6 8ZM6 5H2q0 7 6 7M18 5h4q0 7-6 7m-4 3v5m-5 1h10'
  };
  function icon(name,size=22) {
    return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${shape[name]}"/></svg>`;
  }
  const faces=[
    ['#ffdc69','<path fill="#faf6ed" d="M9 34Q8 7 24 7q16 0 16 28l-6-3-5 6-5-5-6 5-4-6-5 3Z"/><path d="M17 20v3m14-3v3m-11 5q4 5 8 0" fill="none"/><path d="M12 25h3m18 0h3" stroke="#ff9a87" stroke-width="3"/>'],
    ['#c5deff','<path d="M8 25 7 10l12 6q6-2 11 0l11-6-1 17q-1 12-16 12T8 25Z" fill="#ffb456"/><path fill="#fff5da" stroke="none" d="m23 19-4 7q-9 10 5 11 13-1 4-11Z"/><path d="M16 24v2m15-2v2m-11 4q2 3 4 0 2 3 4 0m-5-3h2l-1 2Z M11 28l-6-2m6 5-5 1m30-5 6-2m-6 5 6 1"/>'],
    ['#ffe2e0','<path fill="#99cc6b" d="M7 29q-1-5 3-9c-2-10 10-13 13-5l4 .3c5-9 15-3 12 6q8 17-14 17Q9 38 7 29Z"/><path fill="white" d="M12 19a4 4 0 1 1 8 0 4 4 0 1 1-8 0m17 0a4 4 0 1 1 8 0 4 4 0 1 1-8 0"/><path d="M16 18v2m17-2v2M14 28q10 6 20-1"/><path stroke="#f68271" stroke-width="3" d="m11 26 3-1m20 0 3 1"/>'],
    ['#d4ebce','<path fill="#ae8565" d="M11 19C0 10 17 4 18 14q6-2 11 0c6-11 17 0 9 6 11 26-40 25-27-1Z"/><path fill="#ffe1b9" d="M16 31q1-6 8-6t8 6q-1 6-8 6t-8-6Z"/><path d="M17 22v2m14-2v2m-9 4h4l-2 2Z M24 30v2m-3 0q1 2 3 0 2 2 3 0"/>'],
    ['#e1ddfa','<path fill="#fffcf9" d="M12 24Q4 6 12 6q4 0 9 14h6Q30 2 37 7q4 4-1 17c16 21-40 22-24 0Z"/><path d="M17 28v2m14-2v2m-10 3q2 3 3 0 2 3 3 0"/><path d="m13 12 3 6m17 0 2-6" stroke="#fe918a"/>'],
    ['#ffd4ab','<path fill="#aaa9c1" d="M9 24Q7 7 15 16q9-4 16 0 10-10 8 9 4 13-15 14Q6 38 9 24Z"/><path fill="#fff" d="M10 24q4-8 14-2 8-6 14 2v6q-6 12-14 3-10 10-14-3Z"/><path d="M16 25v2m16-2v2m-11 2h6l-3 3Z"/>'],
    ['#9fded5','<path fill="#ffdf53" d="M10 30Q6 15 20 14l-2-5 6 3 4-5 1 7q13 2 11 16-2 10-15 10T10 30Z"/><path d="M17 22v3m14-3v3"/><path fill="#ff9345" d="m20 28 5-3 5 3-6 4Z"/>']
  ];
  function avatar(n,size=44) {
    const [bg,face]=faces[n]||faces[0];
    return `<svg class="avatar" style="--s:${size}px" viewBox="0 0 48 48" aria-hidden="true" stroke="#282626" fill="#282626" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.9"><path fill="${bg}" d="M24 2C54 1 53 47 24 46-5 46-5 3 24 2Z"/>${face}</svg>`;
  }
  const pictures={
    fire:'<path fill="#ff684e" d="M22 3q12 6 10 19l6-6q10 22-10 27C8 49-1 27 15 15q0 5 4 6 6-8 3-18Z"/><path fill="#ffdc54" d="M25 25q12 14-1 18-11-3-4-13l2 4Z"/>',
    cup:'<path fill="#ffd457" d="m10 8 27-1-1 12C33 38 11 30 11 18Zm11 21h5l1 8 7 1v4H14v-4l6-1Z"/><path d="M10 12H4q-1 12 10 11m23-12h6q1 11-10 12"/><path fill="#fff6c1" d="m23 11 2 4 5 1-4 3 1 5-4-3-5 3 1-5-3-3 5-1Z"/>',
    arm:'<path fill="#ffb37c" d="M9 36q-4-8 1-17l6-12q5-4 11 0l2 8-6 2-4-3-1 11q6-6 11-2 11-8 15 6v8Q28 46 9 36Z"/><path d="M19 24q-2 3-1 6m11-7 3 3m-7-10-2-5m13 0 3-6m0 10 5-3"/>',
    crown:'<path fill="#ffd855" d="M8 32 4 13l11 8 8-15 9 14 12-9-5 20ZM9 36l29-1-1 5-27 1Z"/><path d="m20 25 3-4 4 4-3 4Z" fill="#ff7356"/>',
    graph:'<path d="M5 6 6 41l37-1"/><path fill="#8bbafa" d="M11 35V24h6v10Zm11 0-1-18 6-1 1 18Zm11-1-1-23 6-1 2 24Z"/><path d="m10 18 11-7 3 1 9-8"/>',
    star:'<path fill="#ffda54" d="m23 3 6 13 14 1-10 11 3 15-13-7-13 8 3-16L2 18l15-2Z"/><path d="M19 23v3m8-3v3m-7 4q4 3 7 0"/>'
  };
  function pic(type,size=38) {
    return `<svg aria-hidden="true" class="pic" width="${size}" height="${size}" viewBox="0 0 48 48" stroke="#292622" fill="none" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${pictures[type]}</svg>`;
  }
  return {icon,avatar,pic};
})();
