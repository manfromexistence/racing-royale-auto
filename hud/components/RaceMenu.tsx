import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {Flag, ChevronRight} from 'lucide-react'
import {Button} from './ui/button'
import {Badge} from './ui/badge'
import {Card} from './ui/card'
import {Separator} from './ui/separator'

// Keep the native modal and form controls used by the game input router.
export function mountRaceMenu(dialog: HTMLDialogElement) {
  const root=createRoot(dialog)
  flushSync(()=>root.render(<Card className="rr-entry">
    <header><Flag size={15}/> Lago di Sera <Badge>4.00 km</Badge></header>
    <h1>Racing Royale Auto</h1>
    <Separator/>
    <form>
      <label>Event<select name="event"><option value="race">Point-to-point race</option><option value="drive">Free drive</option><option value="trial">Time trial</option></select></label>
      <label>Garage<select name="car"/></label>
      <label>Rivals<select name="bots" defaultValue="10"><option>6</option><option>10</option><option>12</option></select></label>
      <Separator/>
      <div className="rr-modes">
        <label><input type="checkbox" name="pressure" defaultChecked/>Pressure</label>
        <label><input type="checkbox" name="gyro"/>Gyro</label>
        <label><input type="checkbox" name="haptics" defaultChecked/>Haptics</label>
        <label><input type="checkbox" name="rig" defaultChecked/>Cockpit rig</label>
      </div>
      <small>M · Mouse-FFB　 K · Rig　 L · Sound</small>
      <Button type="submit"><span>Start race</span><ChevronRight size={16}/></Button>
    </form>
    <section hidden/>
  </Card>))
}
