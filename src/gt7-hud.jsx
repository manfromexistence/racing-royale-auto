import { createRoot } from 'react-dom/client';
import { RacingRoyaleHUD } from '../hud/components/RacingRoyaleHUD';
import '../hud/app/globals.css';
import './gt7-hud.css';


// Mounts the real GT7 HUD React source (hud/) as a transparent overlay on top
// of the existing Three.js game. Telemetry is pushed imperatively from the
// game loop through window.RacingRoyaleHUD (see src/gt7-telemetry.js).
export function mountGt7Hud() {
  let host = document.getElementById('gt7-hud-root');
  if (!host) {
    host = document.createElement('div');
    host.id = 'gt7-hud-root';
    document.body.appendChild(host);
  }
  if (!window.__gt7HudRoot) {
    window.__gt7HudRoot = createRoot(host);
  }
  window.__gt7HudRoot.render(
    <RacingRoyaleHUD initialDemoMode={false} embedGame={false} />
  );
}
