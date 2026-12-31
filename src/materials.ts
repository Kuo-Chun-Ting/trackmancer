import * as T from 'three'

function grainMap() {
  const size = 256
  const bytes = new Uint8Array(size * size)
  let seed = 5233
  for (let i = 0; i < bytes.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0
    bytes[i] = seed >>> 24
  }
  const map = new T.DataTexture(bytes,size,size,T.RedFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}
const grain = grainMap()

function detail(m: T.MeshStandardMaterial, code: string, relief = 0) {
  m.customProgramCacheKey = () => code + relief
  m.onBeforeCompile = shader => {
    shader.uniforms.grain = { value: grain }
    shader.vertexShader = 'varying vec3 pt; varying vec3 worldP;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npt=position; worldP=(modelMatrix*vec4(position,1.)).xyz;')
    shader.fragmentShader = 'varying vec3 pt; varying vec3 worldP; uniform sampler2D grain;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', '#include <color_fragment>\nfloat tooth=.5;\n'+code)
    if (relief) shader.fragmentShader = shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor+(.5-tooth)*.18,.21,.96);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 reliefGradient=vec3(dFdx(tooth), dFdy(tooth), 0.);
        normal = normalize(normal - ${relief.toFixed(4)} * (reliefGradient - normal*dot(normal,reliefGradient)));`)
  }
}

const wood = (board: string) => `
  // Grain follows the board. Jambs and monitor cheeks are rift sawn, shelves run across.
  vec2 uv = ${board==='RoomWoodDesk' ? 'vec2(pt.x+.81*pt.y,pt.z)'
    : /Table|Sill/.test(board) ? 'vec2(pt.z+.79*pt.y,pt.x)'
    : /Trim|Rift/.test(board) ? '(abs(pt.x)<2.54 && (pt.y<.94 || pt.y>2.38) && pt.z<1. ? vec2(pt.z+.79*pt.y,pt.x) : vec2(pt.x+.82*pt.z,pt.y))'
    : 'vec2(pt.x+.82*pt.z,pt.y)'};
  float flow = texture2D(grain,uv*vec2(.026,.009)).r;
  float drift = texture2D(grain,uv*vec2(.044,.016)).r;
  uv.x += .044*flow+.013*drift+.003*sin(8.*uv.y+13.*uv.x);
  float stripe = texture2D(grain,uv*vec2(.18,.018)).r;
  float pore = texture2D(grain,uv*vec2(1.32,.067)).r;
  float ring = pow(.5+.5*cos(279.*uv.x+2.*drift),6.);
  tooth = .59*pore + .41*stripe - .14*ring;
  diffuseColor.rgb *= mix(vec3(.31,.25,.22),vec3(1.1,1.05,1.),.35*flow+.37*stripe+.28*pore)
                      * (1.-.15*ring);
  float side = abs(worldP.x);
  if (worldP.z < 1. && side > 2.45) {
    float glow = exp(-5.*abs(worldP.y-2.25)) + .65*exp(-5.*abs(worldP.y-.94));
    diffuseColor.rgb *= vec3(.34,.31,.28) + vec3(1.5,.92,.46)*glow;
  }
  if (${board==='RoomWoodTable' ? 'true' : 'false'}) {
    float contact = length(vec2(side-1.965,worldP.z-1.565));
    diffuseColor.rgb *= (.13 + .87*smoothstep(.14,.38,contact)) * (.45 + .55*smoothstep(.9,1.52,worldP.z));
  }
`
const brushed = `
  float striation = texture2D(grain, vec2(pt.x*.044,pt.z*1.36)).r;
  float reflection = smoothstep(.0,.38,pt.z);
  float grit = texture2D(grain, pt.xz*1.8).r;
  tooth = .64*striation + .36*grit;
  diffuseColor.rgb *= .65 + striation*.21 + .085*reflection + .08*grit;
`
const cloth = `
  vec2 uv=vec2(pt.x+.47*pt.z,pt.y-.63*pt.z);
  float fibre = texture2D(grain,uv*1.05).r;
  tooth = .55*fibre + .225 + .16*sin(386.*uv.x)*sin(542.*uv.y);
  diffuseColor.rgb *= .72+.45*tooth;
  if (worldP.y < .04) {
    vec2 edge=max(vec2(0.),vec2(abs(worldP.x)-1.66,worldP.z-2.59));
    diffuseColor.rgb *= .10+.72*smoothstep(.0,.71,length(edge));
  }
  if (worldP.z < -1.15) {
    float edge = max(0.,abs(worldP.x)-1.78);
    diffuseColor.rgb *= .47 + .48*exp(-10.*pow(abs(worldP.y-2.11),2.)) - .17*min(1.,edge);
  }
  if (abs(worldP.x)>3. && worldP.z>.76) {
    vec2 d=vec2(abs(worldP.x)-3.5, max(0.,abs(worldP.y-1.64)-.22));
    diffuseColor.rgb *= .36 + vec3(2.2,1.24,.43)*exp(-7.*length(d));
  }
`
export function finish(model:T.Object3D):void {
  const used = new Set<T.Material>()
  model.traverse(obj => {
    if (!(obj instanceof T.Mesh)) return
    const mat = obj.material as T.MeshStandardMaterial
    const name = mat.name
    obj.castShadow = !name.startsWith('Room') || /^RoomWood(Speaker|Desk)$/.test(name)
    obj.receiveShadow = true
    if (used.has(mat)) return
    used.add(mat)
    mat.side = T.FrontSide
    if (name === 'RoomGlass') {
      mat.transparent = true
      mat.depthWrite = false
      mat.opacity = .043
      mat.roughness = .11
      mat.envMapIntensity = .35
      mat.color.setHex(0x8da9c1)
      mat.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 r = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          float u = r.x - r.y * .39;
          float side = smoothstep(.30,.33,abs(u)) * (1. - smoothstep(.33,.39,abs(u)));
          float band = (1.-smoothstep(.0004,.002,abs(abs(u)-.294)));
          float gloss = (.078 * side + .055 * band) * smoothstep(-.21,.11,r.y);
          diffuseColor.a = .023 + gloss;
          outgoingLight = vec3(.74,.84,1.);
          #include <opaque_fragment>`)
      }
    }
    if (name.startsWith('CapVocal') || name === 'CapBack') {
      mat.emissive.copy(mat.color)
      mat.emissiveIntensity = 0
    }
    if (name==='DeskLeather') {
      mat.roughness=.62
      detail(mat,`
        vec2 hide = vec2(pt.x, pt.z-pt.y);
        float pebbles = texture2D(grain,hide*.74).r;
        float crinkles = smoothstep(.15,.55,pebbles);
        tooth = .65*crinkles + .35*texture2D(grain,hide*2.1).r;
        diffuseColor.rgb *= .55+.58*tooth;`,.21)
    }
    if (name === 'MeterLens') {
      mat.transparent=true
      mat.depthWrite=false
      mat.opacity=.25
      mat.roughness=.15
      mat.metalness=.45
      mat.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 r = reflect(-normalize(vViewPosition), normal);
          float edge = smoothstep(.55,.8,1.-abs(dot(normal,normalize(vViewPosition))));
          float band = smoothstep(.64,.69,r.y) * (1.-smoothstep(.70,.89,r.y));
          diffuseColor.a=.033+.11*band+.14*edge;
          outgoingLight=vec3(.78,.86,.96);
          #include <opaque_fragment>`)
      }
    }
    if (name === 'RoomLine') {
      mat.emissive.copy(mat.color)
      mat.emissiveIntensity = .65
    }
    if (name === 'SignalScale') {
      detail(mat, `
        vec2 uv=abs(vec2(abs(pt.x)-.2,pt.z-.282));
        float bevel=max(uv.x/.135,uv.y/.12);
        diffuseColor.rgb *= mix(1.,.41,smoothstep(.64,1.,bevel));
      `)
    }
    if (/^Desk(Strip|Aux|Alloy)$/.test(name)) {
      detail(mat,brushed,.09)
      mat.roughness=.48
      mat.metalness=name==='DeskAlloy'?.7:.34
    }
    if (/^RoomWood|RoomSill/.test(name)) {
      detail(mat,wood(name),.16)
      mat.roughness=/Speaker|Desk/.test(name) ? .44 : .63
      mat.metalness=.045
    }
    if (/^Cone$|^DustCap$/.test(name)) {
      mat.roughness=.82
      detail(mat, `
        float d = length(pt.xy);
        float pulp = texture2D(grain, pt.xy*1.34).r;
        tooth = .82*pulp+.09+.09*sin(605.*d);
        diffuseColor.rgb *= (.84+.25*tooth)*(1.-.57*smoothstep(.083,.103,d));
      `,.18)
    }
    if (/Key$|^CapVocal|CapBack/.test(name)) {
      mat.roughness=name.endsWith('Key') ? .52 : .38
      mat.metalness=.08
      if (/^CapVocal|CapBack/.test(name)) {
        detail(mat,brushed,.07)
        mat.metalness=.53
        mat.roughness=.37
      }
    }
    if (name==='Recess') mat.roughness=.98
    if (name==='SlotLip') { mat.roughness=.35; mat.metalness=.69 }
    if (name==='Surround') mat.roughness=.66
    if (name==='Baffle') {
      mat.roughness=.53
      detail(mat, 'diffuseColor.rgb *= .77 + .26 * texture2D(grain,pt.xy*1.3).r;')
    }
    if (/^RoomFabric|^Screen/.test(name)) detail(mat,cloth,.17)
    if (/^RoomLamp|RoomCove|Signal/.test(name)) {
      mat.emissive.copy(mat.color)
      mat.emissiveIntensity = name==='RoomLamp' ? 1.55 : .62
    }
    if (/Metal|Nickel|Brass|Steel|Edge|Aluminum|RoomGold|ArchTrim/.test(name)) {
      mat.metalness=.75
      mat.roughness=.28
    }
  })
}

export function toneRoom(model:T.Object3D,look:'A'|'B'):void {
  const clear=look==='A'
  const wall=model.getObjectByName('Booth')!
  wall.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return
    const mat=obj.material as T.MeshStandardMaterial
    if(mat.name.startsWith('RoomFabric'))mat.color.set(clear?0x626e7c:0x4aaf93)
    else if(mat.name.startsWith('RoomWood'))mat.color.set(clear?0x9d7658:0x52655d)
    else if(mat.name==='RoomLamp')mat.emissive.set(clear?0xfde6c3:0xaaffde)
  })
}
