// Social icons. ONE place to edit: paste each profile address below (leave "" to hide that icon).
// Every page shows the icons that have an address, in the footer, wherever <div data-social> appears.
window.RS_SOCIAL = Object.assign({ instagram: "https://www.instagram.com/runserv", x: "https://x.com/runserv", facebook: "https://www.facebook.com/runserv", linkedin: "https://www.linkedin.com/company/runserv", youtube: "https://www.youtube.com/@runserv", tiktok: "https://www.tiktok.com/@runserv" }, window.RS_SOCIAL || {});
(function () {
  var S = window.RS_SOCIAL, NS = "http://www.w3.org/2000/svg";
  var ICONS = {
    instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor"/>',
    x: '<path d="M5 4.5l14 15M19 4.5l-14 15" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/>',
    facebook: '<path d="M13.5 20v-7h2.4l.4-3h-2.8V8.2c0-.9.3-1.4 1.5-1.4h1.4V4.1c-.3 0-1.1-.1-2.1-.1-2.1 0-3.6 1.3-3.6 3.7V10H8.4v3h2.3v7z" fill="currentColor"/>',
    linkedin: '<rect x="4" y="9" width="3.2" height="10.5" fill="currentColor"/><circle cx="5.6" cy="5.6" r="1.9" fill="currentColor"/><path d="M10 9h3v1.5c.5-1 1.7-1.8 3.3-1.8 3 0 3.7 2 3.7 4.6v6.2h-3.2v-5.5c0-1.3-.1-2.5-1.6-2.5s-1.8 1.2-1.8 2.4v5.6H10z" fill="currentColor"/>',
    youtube: '<rect x="3" y="6" width="18" height="12" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10.5 9.5v5l4.3-2.5z" fill="currentColor"/>',
    tiktok: '<path d="M14 4v10.2a3.2 3.2 0 1 1-3.2-3.2M14 4c.3 2.2 1.8 3.7 4 3.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'
  };
  var LABEL = { instagram: "Instagram", x: "X", facebook: "Facebook", linkedin: "LinkedIn", youtube: "YouTube", tiktok: "TikTok" };
  var css = document.createElement("style");
  css.textContent = ".social{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.social a{display:grid;place-items:center;width:38px;height:38px;border:1px solid var(--line);border-radius:10px;color:var(--mute);margin:0!important;transition:color .15s,border-color .15s}.social a:hover{color:var(--ink);border-color:var(--accent)}.social svg{width:20px;height:20px}";
  document.head.appendChild(css);
  var links = Object.keys(ICONS).filter(function (k) { return /^https:\/\//.test(S[k] || ""); });
  [].slice.call(document.querySelectorAll("[data-social]")).forEach(function (box) {
    if (!links.length) { box.hidden = true; return; }
    links.forEach(function (k) {
      var a = document.createElement("a");
      a.href = S[k]; a.target = "_blank"; a.rel = "noopener noreferrer me"; a.setAttribute("aria-label", "Runserv on " + LABEL[k]);
      var s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = ICONS[k];
      a.appendChild(s); box.appendChild(a);
    });
  });
})();
