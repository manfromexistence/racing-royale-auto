import {mountGt7Hud} from './gt7-hud.jsx'
import {launch} from './main.js'
import fontsCss from './fonts.css?inline'

mountGt7Hud()
launch()

// Self-hosted HUD webfonts are non-critical for the loading screen: inject
// their @font-face rules once the first playable frame is ready, during the
// idle time before the grid countdown ends. This keeps cold startup free of
// font parsing/layout while removing the old render-blocking Google Fonts
// request (and making the HUD typography work offline).
let fontsLoaded=false
function loadHudFonts(){
  if(fontsLoaded||typeof document==='undefined')return
  fontsLoaded=true
  if(document.getElementById('rr-fonts'))return
  const style=document.createElement('style')
  style.id='rr-fonts'
  style.textContent=fontsCss
  document.head.appendChild(style)
}
if(typeof window!=='undefined'){
  const schedule=()=>{
    if(typeof requestIdleCallback==='function')requestIdleCallback(loadHudFonts,{timeout:1200})
    else setTimeout(loadHudFonts,0)
  }
  if(window.ready)schedule()
  else window.addEventListener('rr-ready',schedule,{once:true})
  // Fallback in case the ready event fires before this listener attaches.
  const poll=setInterval(()=>{
    if(window.ready){clearInterval(poll);schedule()}
  },250)
}
