import * as THREE from 'three';

/* Suasana pagi habis hujan: langit berawan, matahari rendah dari timur, dan kabut tipis dekat tanah.
   Warna kabut memakai fungsi yang sama dengan cakrawala langit, jadi keduanya menyatu.
   Modul ini harus diimpor sebelum material pertama dikompilasi (ShaderChunk kabut diganti). */

export const sunDir = new THREE.Vector3(.80, .36, .30).normalize();
export const uTime = { value: 0 };

const f3 = v => `vec3(${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)})`;

// noise dari tekstur kecil: jauh lebih ringan daripada menghitung hash per piksel
const nd = new Uint8Array(256 * 256 * 4);
{ let s = 12345; for (let i = 0; i < nd.length; i++) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; nd[i] = s >> 16; } }
const noiseTex = new THREE.DataTexture(nd, 256, 256);
noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping; noiseTex.magFilter = noiseTex.minFilter = THREE.LinearFilter; noiseTex.needsUpdate = true;
export const uNoise = { value: noiseTex };

export const NOISE_GLSL = `
uniform sampler2D uNoise;
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return texture2D(uNoise,(i+f+.5)/256.).r; }
float fbm3(vec2 p){ return vnoise(p)*.55+vnoise(p*2.13+7.1)*.29+vnoise(p*4.37+3.7)*.16; }
`;

const AIR_GLSL = `
const vec3 AIR_SUN=${f3(sunDir)};
vec3 airColor(vec3 rd){
  float s=max(dot(rd,AIR_SUN),0.);
  vec2 a=normalize(rd.xz+1e-5); float az=dot(a,normalize(AIR_SUN.xz))*.5+.5;
  vec3 c=mix(vec3(.47,.58,.72),vec3(1.02,.80,.56),az*az);
  return c+vec3(1.,.62,.30)*(pow(s,8.)*.40+pow(s,48.)*.55);
}`;

THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
  varying vec3 vFogView;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogView = mvPosition.xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
  varying vec3 vFogView;
  ${AIR_GLSL}
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  {
    float fd=length(vFogView);
    vec3 frd=(vec4(vFogView/max(fd,1e-4),0.)*viewMatrix).xyz;
    float hk=.11*frd.y*fd;
    float mist=.0040*exp(-.11*max(cameraPosition.y,0.))*(abs(hk)>1e-3?(1.-exp(-hk))/hk:1.)*fd;
    float ff=1.-exp(-(mist+.0009*fd));
    ff=max(ff,smoothstep(fogNear,fogFar,fd));
    gl_FragColor.rgb=mix(gl_FragColor.rgb,airColor(frd),ff);
  }
#endif`;

const SKY_FRAG = `
varying vec3 vd; uniform float uTime; uniform float uDisc;
${NOISE_GLSL}
${AIR_GLSL}
float fbm(vec2 p){ float a=.5,s=0.; mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<OCT;i++){ s+=a*vnoise(p); p=m*p+3.1; a*=.5; } return s; }
float cum(vec2 p){ float b=fbm(p); return smoothstep(.53,.76,b+.16*(vnoise(p*.35+9.)-.5)); }
void main(){
  vec3 rd=normalize(vd); float h=max(rd.y,0.), s=max(dot(rd,AIR_SUN),0.);
  vec3 hz=airColor(normalize(vec3(rd.x,0.,rd.z)));
  vec3 zen=vec3(.075,.20,.50), mid=vec3(.22,.42,.74);
  vec3 c=mix(mid,zen,smoothstep(.1,.75,h));
  c=mix(hz,c,1.-exp(-h*9.));
  c+=vec3(1.,.66,.36)*(pow(s,6.)*.16+pow(s,40.)*.35);
  if(rd.y>.015){
    // awan tinggi tipis
    vec2 q=rd.xz/(rd.y+.22);
    float ci=smoothstep(.45,.95,fbm(vec2(q.x*.9+q.y*.4,q.y*2.6)+uTime*.004));
    c=mix(c,vec3(1.,.94,.87),ci*.26*smoothstep(.05,.3,rd.y));
    // awan kumulus: gelap di bawah, terang di sisi matahari
    vec2 p=rd.xz/(rd.y+.13)*.85+vec2(uTime*.006,4.3);
    float d=cum(p);
    if(d>.003){
      vec2 l=normalize(AIR_SUN.xz)*.17;
      float occ=cum(p+l)*.6+cum(p+l*2.1)*.4;
      vec3 lit=mix(vec3(1.25,1.10,.94),vec3(.50,.55,.66),clamp(occ*.95+d*.12,0.,1.));
      lit+=vec3(1.,.7,.4)*pow(s,10.)*(1.-d)*1.3;
      float fade=smoothstep(.015,.16,rd.y);
      c=mix(c,mix(hz,lit,.35+.65*fade),d*.94*fade);
    }
  }
  if(uGround>.5) c=mix(vec3(dot(c,vec3(.3,.5,.2))),c,.55)*vec3(1.12,1.02,.92); // pantulan: biru langit diredam
  c+=vec3(1.,.86,.64)*smoothstep(.99955,.99985,s)*uDisc;
  if(rd.y<0.) c=mix(hz,GROUND,min(-rd.y*3.,1.)*uGround);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function skyMaterial(oct, disc, ground) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    defines: { OCT: oct, GROUND: 'vec3(.17,.155,.13)', uGround: ground.toFixed(1) },
    uniforms: { uTime, uNoise, uDisc: { value: disc } },
    vertexShader: 'varying vec3 vd; void main(){ vd=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: SKY_FRAG,
  });
}

export function buildSky(scene, renderer, far, lite) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(far * .8, 32, 16), skyMaterial(lite ? 4 : 6, 26, 0));
  sky.frustumCulled = false; sky.renderOrder = 5;             // setelah benda padat, supaya piksel tertutup tidak dihitung
  scene.add(sky);
  // pantulan lingkungan untuk krom, cat, dan aspal basah
  const es = new THREE.Scene();
  es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMaterial(5, 8, 1)));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(es, .01).texture;
  scene.environmentIntensity = 1;
  pm.dispose();
  return sky;
}
