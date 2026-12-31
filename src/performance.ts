import * as T from 'three'

export type State='muted'|'rest'|'singing'
export type Pose = {
  state:State, mouth:number, energy:number, light:number,
  bow:number, gesture:number
}

function follow(value:number,target:number,rate:number,dt:number):number{
  const next=T.MathUtils.damp(value,target,rate,dt)
  return Math.abs(next-target)<.001?target:next
}

function nextPose(previous:Pose,level:number,gain:number,dt:number):Pose{
  const state:State=gain===0?'muted':level>0?'singing':'rest'
  const drive=state==='singing'?level*gain:0
  const target=drive>0?.13*Math.min(gain*5,1)+.87*drive:0
  const reach=drive>0?.32+.68*drive:0
  return {
    state,
    mouth:follow(previous.mouth,target,target>previous.mouth?42:32,dt),
    energy:follow(previous.energy,drive,drive>previous.energy?11:8,dt),
    gesture:follow(previous.gesture,reach,reach>previous.gesture?7:9,dt),
    light:follow(previous.light,state==='muted'?0:1,14,dt),
    bow:follow(previous.bow,state==='muted'?1:0,12,dt)
  }
}

function linkedArm(arm:T.Object3D,head:T.Object3D,side:number,radius:number) {
  const ear=new T.Vector3(side*radius,.235,0)
  const from=ear.clone().add(head.position).sub(arm.position).normalize()
  const to=new T.Vector3()
  return ()=>{
    to.copy(ear).applyQuaternion(head.quaternion).add(head.position).sub(arm.position).normalize()
    arm.quaternion.setFromUnitVectors(from,to)
  }
}

// Keep the coloured inlays on the same moving surface as the cheeks and jaw.
// Compress the shadows into broad bands while preserving the curved silhouette.
function glaze(material:T.MeshStandardMaterial):void{
  material.roughness=.78
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float faceLight = dot(normal, normalize(vec3(-.55,.74,.52)));
      float planes = .79 + .12*smoothstep(-.38,-.32,faceLight)
        + .12*smoothstep(.23,.29,faceLight);
      outgoingLight *= planes;
      #include <opaque_fragment>`)
  }
}
function actor(model:T.Object3D,i:number) {
  const key='A'+i
  const part=(name:string):T.Object3D=>model.getObjectByName(name+key)!
  const root=part('Singer'),torso=part('Torso'),head=part('Head')
  const hands=['L','R'].map((side,n)=>{
    const arm=part('Arm'+side)
    const atEar=i===1&&n===0
    const ear=linkedArm(arm,head,n?1:-1,.212)
    const loose=i!==2
    const heart=n===0&&i===2
    const lowered=new T.Quaternion().setFromEuler(new T.Euler(1.78,0,0))
    return (reach:number,bow:number):void=>{
      if(atEar){
        ear()
        // A full phrase brings the hand to the earcup. Let it drop between phrases.
        const release=1-T.MathUtils.smoothstep(reach,0,.88)
        arm.quaternion.slerp(lowered,Math.max(.85*release,bow))
      }else if(loose){
        arm.rotation.set(1.28-1.53*reach,0,(n?1:-1)*(.08-.18*reach))
        arm.quaternion.slerp(lowered,bow)
      }else if(heart){
        // Sweep down in the plane of the chest, keeping the palm outside the fabric.
        arm.rotation.set(0,-.19,-.76*(1-reach),'ZYX')
      }
    }
  })
  const rest=torso.position.clone()
  const paint=new Map<T.MeshStandardMaterial,T.Color>()
  const mouthMeshes:T.Mesh[]=[]
  root.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh))return
    if(mesh.morphTargetInfluences)mouthMeshes.push(mesh)
    const mat=mesh.material.clone()
    mesh.material=mat
    glaze(mat)
    paint.set(mat,mat.color.clone())
    mesh.receiveShadow=mesh.castShadow=true
  })
  function move(pose:Pose,inward:number,reduced:boolean):void{
    const {light,energy,mouth,bow}=pose
    const lift=energy*(reduced?.32:1)
    const accent=Math.max(0,mouth-energy)*(reduced?0:1)
    const exposure=.067+.93*light
    paint.forEach((base,mat)=>mat.color.copy(base).multiplyScalar(exposure))
    const lean=i%2===0?-1:1
    torso.position.y=rest.y+.046*lift-.023*bow
    torso.rotation.set(.046*bow+.063*lift,inward+lean*.072*lift,
      lean*(.088*lift+.066*accent),'YXZ')
    head.rotation.set(.6*bow-.33*lift-.1*accent,
      lean*(.125*lift+.08*accent)+inward*.28,-lean*(.15*lift+.096*accent+.03*bow),'YXZ')
    for(const mesh of mouthMeshes)mesh.morphTargetInfluences![0]=mouth
    const reach=reduced&&energy>0?.55:pose.gesture
    hands.forEach(moveArm=>moveArm(reach,bow))
  }
  return {move}
}

export function singer(scene:T.Scene,model:T.Object3D,i:number,reduced=false) {
  const anchor=model.getObjectByName('Station'+i)!
  const arch=model.getObjectByName('Arch'+i)!
  const mic=model.getObjectByName('Stand'+i)!
  mic.traverse(obj=>{if(obj instanceof T.Mesh)obj.castShadow=false})
  const chair=model.getObjectByName('Chair'+i)!
  chair.traverse(obj=>{if(obj instanceof T.Mesh)obj.castShadow=true})
  const performer=actor(model,i)
  const lamp=new T.SpotLight(0xfff5ea,0,3.65,.4,.88,1.55)
  const screens:T.MeshStandardMaterial[]=[]
  const accent=new T.MeshStandardMaterial({color:0x53483e,emissive:0xd7ba8b})
  arch.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return
    if(obj.material.name==='ArchLight')obj.material=accent
    if(obj.material.name.startsWith('Screen')){
      obj.material=obj.material.clone()
      screens.push(obj.material)
    }
  })
  scene.add(lamp,lamp.target)
  const still:Pose={state:'rest',mouth:0,energy:0,light:0,bow:0,gesture:0}
  let pose=still
  let assigned=false,yaw=0

  function place(x:number,z:number,heading:number):void{
    if(!assigned)pose={...still,light:1}
    assigned=anchor.visible=true
    yaw=heading
    anchor.position.set(x,0,z)
    arch.position.x=x*.11
    lamp.position.set(x+(i%2?.17:-.17),2.69,z+1.26)
    lamp.target.position.set(x,1.47,z)
  }

  function hide():void{
    assigned=anchor.visible=false
    lamp.intensity=0
  }

  function update(dt:number,raw:number,gain:number):Pose{
    pose=nextPose(pose,raw,gain,dt)
    lamp.intensity=pose.light*(.94+1.22*gain+1.46*pose.energy)
    accent.emissiveIntensity=pose.light*(.29+pose.energy*.66)
    for(const panel of screens){
      panel.color.set(panel.name==='ScreenLeft'?0xa19b89:0x233342).multiplyScalar(.15+.85*pose.light)
    }
    performer.move(pose,yaw,reduced)
    return pose
  }
  return {place,hide,update}
}
