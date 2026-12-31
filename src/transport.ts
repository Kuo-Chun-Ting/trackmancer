import { createElement, RotateCcw, RotateCw, Play, Pause, Square, X, Repeat2, Minus, Plus, Undo2 } from 'lucide'
import type {Player} from './player'

const get=<T extends HTMLElement=HTMLElement>(id:string):T=>document.getElementById(id) as T

function clock(t:number):string {
  return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
}

export function transport(player:Player, wake:()=>void) {
  const play=get<HTMLButtonElement>('play')
  const seek=get<HTMLInputElement>('position')
  const speed=get<HTMLSelectElement>('speed')
  const a=get<HTMLButtonElement>('markA'),b=get<HTMLButtonElement>('markB')
  const clear=get<HTMLButtonElement>('clearLoop')
  const stop=get<HTMLButtonElement>('stop')
  const rail=get('rail')
  const now=get('elapsed')
  let start:number|null=null,end:number|null=null
  const percent=(time:number):string=>100*time/(player.duration || 1)+'%'
  let timer=0

  function message(text:string):void {
    clearTimeout(timer)
    get('notice').textContent=text
    timer=window.setTimeout(()=>{get('notice').textContent=''},2300)
  }
  function mark():void {
    a.setAttribute('aria-pressed',String(start!==null))
    b.setAttribute('aria-pressed',String(end!==null))
    b.disabled=start===null
    clear.disabled=start===null
    stop.title=end===null?'停止並回到開頭':'停止並回到 A 點'
    get('loop').setAttribute('aria-pressed',String(end!==null))
    get('loopSign').classList.toggle('active',end!==null)
    get('pointA').hidden=start===null
    get('pointB').hidden=get('region').hidden=end===null
    get('pointA').style.left=get('region').style.left=percent(start??0)
    get('pointB').style.left=percent(end??0)
    get('region').style.width=percent((end??0)-(start??0))
    a.title=start===null?'A · 設定循環起點':'A · '+clock(start)+'，按一下重設起點'
    b.title=end===null?'B · 設定循環終點':'B · '+clock(end)+'，按一下重設終點'
    a.setAttribute('aria-label',a.title)
    b.setAttribute('aria-label',b.title)
    wake()
  }
  a.onclick=()=>{
    const t=player.time
    if(t>player.duration-.25)return message('請在結尾前至少 0.25 秒設定起點')
    player.setLoop(null)
    start=t
    end=null
    mark()
    message('A '+clock(t)+'，到結尾按 B')
  }
  b.onclick=()=>{
    const t=player.time
    if(start===null||t-start<.25)return message('終點須比起點晚至少 0.25 秒')
    end=t
    player.setLoop([start,end])
    mark()
    message('循環 '+clock(start)+' – '+clock(end))
  }
  clear.onclick=()=>{
    start=end=null
    player.setLoop(null)
    mark()
    message('已清除循環')
  }
  get('loopSign').append(createElement(Repeat2))
  stop.append(createElement(Square))
  stop.onclick=()=>player.stop()
  clear.append(createElement(X))
  mark()

  seek.oninput=()=>{
    const t=seek.valueAsNumber
    player.seek(t)
    wake()
  }
  bindSpeed(speed, rate => {
    player.setSpeed(rate)
    wake()
  })
  play.onclick=()=>player.playing?player.pause():void player.play()
  get('back').append(createElement(RotateCcw))
  get('forward').append(createElement(RotateCw))
  get('back').onclick=()=>player.seek(player.time-5)
  get('forward').onclick=()=>player.seek(player.time+5)
  function update():void {
    const label=player.playing?'暫停':'播放'
    play.setAttribute('aria-label',label)
    play.title=label
    progress(player.time)
    play.replaceChildren(createElement(player.playing?Pause:Play))
    wake()
  }
  function progress(time:number):void {
    seek.value=String(time)
    const label=clock(time)
    if(now.textContent!==label) {
      now.textContent=label
      seek.setAttribute('aria-valuetext',label)
    }
    rail.style.setProperty('--time',percent(time))
  }

  function loadSelection(range?: {start:number,end:number}):void {
    play.disabled=false
    seek.max=String(player.duration)
    get('duration').textContent=clock(player.duration)
    update()
    clearTimeout(timer)
    get('notice').textContent=''
    speed.value='1'
    speed.dispatchEvent(new Event('change'))
    start=range?.start??null
    end=range?.end??null
    player.setLoop(range?[range.start,range.end]:null)
    if(!range)player.seek(0)
    mark()
    progress(player.time)
  }
  return {update,progress,loadSelection}
}

export function drawWave(peaks:Float32Array[],gains:number[]):void{
  const c=get<HTMLCanvasElement>('wave')
  const ctx=c.getContext('2d')!
  const d=Math.min(devicePixelRatio,2)
  c.width=c.clientWidth*d
  c.height=c.clientHeight*d
  const bars=Math.floor(c.clientWidth/3.3)
  const values=Array.from({length:bars},(_,bar)=>{
    const from=Math.floor(bar*peaks[0].length/bars)
    const to=Math.ceil((bar+1)*peaks[0].length/bars)
    return peaks.reduce((sum,track,i)=>sum+Math.max(...track.subarray(from,to))**2*gains[i]**2,0)
  })
  const limit=Math.max(.001,...values)
  ctx.lineWidth=1.85*d
  ctx.lineCap='round'
  ctx.strokeStyle='#a8b9b9'
  ctx.beginPath()
  values.forEach((v,i)=>{
    const x=(i+.5)*c.width/bars
    const h=Math.max(.6*d,(c.height*.47)*v/limit)
    ctx.moveTo(x,c.height*.5-h)
    ctx.lineTo(x,c.height*.5+h)
  })
  ctx.stroke()
}


// The menu defines both the available rates and the order of the step buttons.
function bindSpeed(menu: HTMLSelectElement, apply: (rate: number) => void): void {
  const down = get<HTMLButtonElement>('slower')
  const up = get<HTMLButtonElement>('faster')
  const reset = get<HTMLButtonElement>('resetRate')
  down.append(createElement(Minus))
  up.append(createElement(Plus))
  reset.append(createElement(Undo2))
  function sync(): void {
    down.disabled = menu.selectedIndex === 0
    up.disabled = menu.selectedIndex === menu.length - 1
    reset.disabled = Number(menu.value) === 1
    apply(Number(menu.value))
  }
  function select(index: number): void {
    menu.selectedIndex = index
    sync()
  }
  down.onclick = () => select(menu.selectedIndex - 1)
  up.onclick = () => select(menu.selectedIndex + 1)
  reset.onclick = () => { menu.value = '1'; sync() }
  menu.onchange = sync
  sync()
}
