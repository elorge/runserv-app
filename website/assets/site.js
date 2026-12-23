/* Shared: light/dark theme + mobile menu (same behaviour as the home page). */
(function(){
  var r=document.documentElement,s=null;
  try{s=localStorage.getItem("theme")}catch(e){}
  r.dataset.theme=s||(window.matchMedia&&matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light");
  function init(){
    var t=document.getElementById("theme"),m=document.getElementById("menu"),n=document.getElementById("nav");
    if(t)t.onclick=function(){var v=r.dataset.theme==="dark"?"light":"dark";r.dataset.theme=v;try{localStorage.setItem("theme",v)}catch(e){}};
    if(m&&n){
      m.onclick=function(){var o=n.classList.toggle("open");m.setAttribute("aria-expanded",o)};
      Array.prototype.forEach.call(n.querySelectorAll("a"),function(a){a.addEventListener("click",function(){n.classList.remove("open");m.setAttribute("aria-expanded","false")})});
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
