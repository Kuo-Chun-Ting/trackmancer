import { RATE } from './song'

export const framesPerSecond=50
const samplesPerFrame=RATE/framesPerSecond

export function analyzeVoice(samples:Float32Array, right:Float32Array) {
  const peaks=new Float32Array(Math.ceil(samples.length/samplesPerFrame))
  const rms=new Float32Array(peaks.length)
  let highest=0
  for(let frame=0;frame<peaks.length;frame++){
    const start=frame*samplesPerFrame
    const end=Math.min(samples.length,start+samplesPerFrame)
    let energy=0
    for(let i=start;i<end;i++){
      peaks[frame]=Math.max(peaks[frame],Math.abs(samples[i]),Math.abs(right[i]))
      energy+=(samples[i]**2+right[i]**2)/2
    }
    highest=Math.max(highest,peaks[frame])
    rms[frame]=Math.sqrt(energy/(end-start))
  }
  if(highest>0)peaks.forEach((peak,i)=>peaks[i]=peak/highest)
  return {peaks, rms, levels:vocalEnvelope(rms)}
}

// The meters share a reference. Per-singer normalized envelopes would overstate quiet voices.
export function meterLevels(channels: readonly { id: number; rms: Float32Array; gain: number }[], frame: number) {
  let backing = 0
  let vocalPower = 0
  for (const channel of channels) {
    const level = (channel.rms[frame] ?? 0) * channel.gain
    if (channel.id === 0) backing = level
    else vocalPower += level * level
  }
  return { backing, vocals: Math.sqrt(vocalPower) }
}

// Decide the gate once in source time. Seeking, looping and dropped frames
// must find the same weak phrase, regardless of which frame preceded it.
function vocalEnvelope(rms:Float32Array):Float32Array {
  const reference=rms.slice().sort()[Math.floor(rms.length*.95)]
  const levels=new Float32Array(rms.length)
  if(!reference)return levels
  let singing=false,quiet=0
  for(let i=0;i<rms.length;i++){
    const left=rms[i-1]??rms[i],right=rms[i+1]??rms[i]
    const level=Math.sqrt((left**2+rms[i]**2+right**2)/3)/reference
    if(level>.14)singing=true
    quiet=level<.10?quiet+1:0
    if(quiet>=4)singing=false
    if(singing)levels[i]=Math.min(level,1)
  }
  return levels
}
