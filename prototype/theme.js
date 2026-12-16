// Only the theme is kept between reviews. File previews can run without storage.
const themeKey='buslogger.design-preview.theme';
function setTheme(value){
  document.documentElement.dataset.theme=value;
  if(window.parent!==window && location.protocol!=='file:'){
    try { window.parent.document.documentElement.dataset.theme=value; } catch {}
  }
}
let preferred='dark';
try { if(localStorage.getItem(themeKey)==='light')preferred='light'; } catch {}
setTheme(preferred);
