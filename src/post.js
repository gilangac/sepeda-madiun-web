import * as THREE from 'three';
import { sunDir, uNoise, NOISE_GLSL } from './atmos.js';

/* Pasca-render laptop: HDR + MSAA, bayangan sudut (AO), pantulan aspal basah (SSR), bloom, berkas matahari,
   blur gerak di tepi layar, dan koreksi warna. HP tidak memakai ini. */

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const DEPTH = `uniform sampler2D tD; uniform mat4 uPI; uniform mat4 uPM;
vec3 vpos(vec2 uv,float d){ vec4 p=uPI*vec4(vec3(uv,d)*2.-1.,1.); return p.xyz/p.w; }
// posisi dihitung dari tengah texel kedalaman; tanpa ini AO setengah resolusi jatuh di batas texel dan muncul garis di jalan
// kamera simetris: posisi = arah piksel x kedalaman, sama persis dengan mengalikan matriks penuh tapi jauh lebih ringan
float zOf(float d){ return -1./(uPI[2][3]*(d*2.-1.)+uPI[3][3]); }
vec3 vposAt(vec2 uv){ vec2 s=vec2(textureSize(tD,0)); ivec2 i=ivec2(clamp(floor(uv*s-.25),vec2(0.),s-1.)); float z=zOf(texelFetch(tD,i,0).r); uv=(vec2(i)+.5)/s*2.-1.; return vec3(uv*vec2(uPI[0][0],uPI[1][1])*-z,z); }
float zAt(vec2 uv){ vec2 s=vec2(textureSize(tD,0)); return zOf(texelFetch(tD,ivec2(clamp(floor(uv*s-.25),vec2(0.),s-1.)),0).r); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }`;

export class Post {
  constructor(renderer, scene, camera) {
    Object.assign(this, { renderer, scene, camera, level: 2, speed: 0 });
    const HF = { type: THREE.HalfFloatType, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
    this.main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.ao = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.ray = new THREE.WebGLRenderTarget(4, 4, HF);
    this.mips = Array.from({ length: 6 }, () => new THREE.WebGLRenderTarget(4, 4, HF));
    this.ups = Array.from({ length: 5 }, () => new THREE.WebGLRenderTarget(4, 4, HF));
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.quad);
    const U = this.U = { uNoise,
      tD: { value: this.main.depthTexture }, uPI: { value: new THREE.Matrix4() }, uPM: { value: new THREE.Matrix4() },
      uUp: { value: new THREE.Vector3() }, uCW: { value: new THREE.Matrix4() }, uSun: { value: new THREE.Vector3() }, uRes: { value: new THREE.Vector2() },
      tC: { value: this.main.texture }, tAO: { value: this.ao.texture }, tB: { value: this.ups[0].texture }, tQ: { value: this.mips[1].texture }, tR: { value: this.ray.texture },
      uSpeed: { value: 0 }, uLevel: { value: 2 }, uT: { value: 0 },
    };
    const M = (fragmentShader, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms: { ...U, ...extra }, depthTest: false, depthWrite: false, toneMapped: false });

    this.mAO = M(`varying vec2 vUv; ${DEPTH}
      void main(){
        float d=texture2D(tD,vUv).r; if(d>=.99999){ gl_FragColor=vec4(1.); return; }
        vec3 P=vposAt(vUv); if(P.z<-72.){ gl_FragColor=vec4(1.); return; } vec2 e=1./vec2(textureSize(tD,0));
        vec3 r=vposAt(vUv+vec2(e.x,0.)),l=vposAt(vUv-vec2(e.x,0.)),t=vposAt(vUv+vec2(0.,e.y)),b=vposAt(vUv-vec2(0.,e.y));
        vec3 dx=abs(r.z-P.z)<abs(l.z-P.z)?r-P:P-l, dy=abs(t.z-P.z)<abs(b.z-P.z)?t-P:P-b;
        vec3 N=normalize(cross(dx,dy)); float R=.85, a0=ign(gl_FragCoord.xy)*6.2832, o=0.;
        float px=min(R*uPM[1][1]/-P.z*.5,.22); vec2 asp=vec2(uPM[0][0]/uPM[1][1],1.);
        for(int i=0;i<12;i++){ float k=(float(i)+.5)/12., a=a0+float(i)*2.39996;
          vec3 v=vposAt(vUv+vec2(cos(a),sin(a))*asp*px*k)-P; float dd=dot(v,v);
          o+=max(0.,dot(v,N)/sqrt(dd+1e-5)-.10)*max(0.,1.-dd/(R*R)); }
        gl_FragColor=vec4(vec3(clamp(1.-o/12.*2.6,0.,1.)),1.); }`);

    this.src = { value: null }; this.sz = { value: new THREE.Vector2() }; this.first = { value: 0 }; this.prev = { value: null };
    this.mDown = M(`varying vec2 vUv; uniform sampler2D tS; uniform vec2 uS; uniform float uFirst;
      void main(){ vec2 e=.5/uS; vec3 c=vec3(0.); 
        for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.)*e*2.; c+=min(texture2D(tS,vUv+o).rgb,vec3(uFirst>.5?14.:99.)); }
        gl_FragColor=vec4(c*.25,1.); }`, { tS: this.src, uS: this.sz, uFirst: this.first });
    this.mUp = M(`varying vec2 vUv; uniform sampler2D tS; uniform sampler2D tP; uniform vec2 uS;
      void main(){ vec2 e=1./uS; vec3 c=texture2D(tS,vUv).rgb*4.;
        c+=(texture2D(tS,vUv+vec2(e.x,0.)).rgb+texture2D(tS,vUv-vec2(e.x,0.)).rgb+texture2D(tS,vUv+vec2(0.,e.y)).rgb+texture2D(tS,vUv-vec2(0.,e.y)).rgb)*2.;
        c+=texture2D(tS,vUv+e).rgb+texture2D(tS,vUv-e).rgb+texture2D(tS,vUv+vec2(e.x,-e.y)).rgb+texture2D(tS,vUv+vec2(-e.x,e.y)).rgb;
        gl_FragColor=vec4(mix(texture2D(tP,vUv).rgb,c/16.,.62),1.); }`, { tS: this.src, uS: this.sz, tP: this.prev });
    this.mRay = M(`varying vec2 vUv; uniform sampler2D tQ; uniform vec3 uSun; ${DEPTH}
      void main(){ vec3 s=vec3(0.); vec2 d=(uSun.xy-vUv)/28.; vec2 p=vUv+d*ign(gl_FragCoord.xy); float w=1.;
        for(int i=0;i<28;i++){ vec2 q=clamp(p,0.,1.); if(texture2D(tD,q).r>=.99999) s+=min(texture2D(tQ,q).rgb,vec3(3.))*w; w*=.955; p+=d; }
        float f=exp(-length((vUv-uSun.xy)*vec2(1.5,1.))*1.7); gl_FragColor=vec4(s/28.*f*uSun.z,1.); }`);

    this.mFin = M(`varying vec2 vUv; ${DEPTH} ${NOISE_GLSL}
      uniform sampler2D tC,tAO,tB,tQ,tR; uniform vec3 uUp,uSun; uniform mat4 uCW; uniform vec2 uRes; uniform float uSpeed,uLevel,uT;
      vec3 aces(vec3 v){ v*=EXPO/.6;
        v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
        v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
        return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
      float aoAt(vec2 uv,float z){ vec2 e=2./uRes; float s=0.,w=0.;
        for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 q=uv+vec2(x,y)*e*1.2; float k=exp(-abs(zAt(q)-z)*4./max(1.,-z*.12)); s+=texture2D(tAO,q).r*k; w+=k; }
        return s/max(w,1e-3); }
      vec3 shade(vec2 uv){
        vec4 c=texture2D(tC,uv); float d=texture2D(tD,uv).r; vec3 col=c.rgb;
        if(d>=.99999||uLevel<.5) return col;
        vec3 P=vpos(uv,d); 
        float wet=clamp((1.-c.a)/.96,0.,1.), pud=smoothstep(.35,.9,wet); vec3 V=normalize(P);
        // kuat pantulan akhir; di bawah batas ini (jalan lembap dilihat dari atas) pantulannya tidak terlihat, jadi tidak dicari
        float F=.04+.96*pow(1.-max(dot(-V,uUp),0.),3.2), amt=F*mix(wet*.9,.95,pud);
        if(wet>.04&&amt>.02){
          vec3 w=(uCW*vec4(P,1.)).xyz; float dist=-P.z;
          float j=ign(gl_FragCoord.xy);
          vec2 rp=(vec2(vnoise(w.xz*7.+uT*.5),vnoise(w.xz*7.+31.-uT*.4))-.5)*mix(.09,.012,pud);
          vec3 N=normalize(uUp+(vec4(rp.x,0.,rp.y,0.)*uCW).xyz), R=reflect(V,N);
          vec4 h0=uPM*vec4(P,1.), hR=uPM*vec4(R,0.); float t=.10+dist*.012, st=t, pt=0.; vec3 hit=vec3(0.); float ok=0.;
          for(int i=0;i<26;i++){
            float tt=t+st*j*.8; float qz=P.z+R.z*tt; vec4 h=h0+hR*tt; if(h.w<.05) break; vec2 u=h.xy/h.w*.5+.5;
            if(u.x<0.||u.x>1.||u.y>1.||u.y<0.) break;
            float sz=zAt(u), df=sz-qz;
            if(df>0.&&df<st*1.6+.25){
              float a=pt,b=tt; for(int k=0;k<5;k++){ float m=(a+b)*.5; vec4 hh=h0+hR*m; vec2 uu=hh.xy/hh.w*.5+.5; if(zAt(uu)>P.z+R.z*m) b=m; else a=m; u=uu; }
              vec2 ed=smoothstep(vec2(0.),vec2(.07),u)*smoothstep(vec2(0.),vec2(.07),1.-u);
              ok=ed.x*ed.y; hit=mix(texture2D(tQ,u).rgb,texture2D(tC,u).rgb,pud); break; }
            pt=tt; st*=1.21; t+=st; }
          col=mix(col,hit,ok*amt*smoothstep(.02,.035,amt));
        }
        if(-P.z<70.) col*=mix(1.,aoAt(uv,P.z),.85*(1.-smoothstep(40.,70.,-P.z)));
        return col; }
      void main(){
        vec2 c=vUv-.5; vec3 col=shade(vUv); float e=dot(c,c);
        float mb=uSpeed*smoothstep(.10,.42,e);
        if(mb>.02){ float j=ign(gl_FragCoord.xy); vec3 b0=texture2D(tC,vUv).rgb, s=b0; for(int i=1;i<7;i++) s+=texture2D(tC,vUv-c*mb*.085*(float(i)-j)/6.).rgb; col=max(col+s/7.-b0,0.); }
        col=mix(col,texture2D(tB,vUv).rgb,.075);
        col+=texture2D(tR,vUv).rgb*vec3(1.,.82,.58)*.62;
        col*=1.-e*.52;
        col=aces(col);
        col=pow(col,vec3(1./2.2));
        float l=dot(col,vec3(.299,.587,.114));
        col=mix(vec3(l),col,1.09);
        col+=mix(vec3(.004,.003,.006),vec3(.016,.006,-.016),smoothstep(.15,.8,l));
        col=mix(col,col*col*(3.-2.*col),.20);
        col+=(ign(gl_FragCoord.xy+fract(uT)*61.)-.5)*.014;
        gl_FragColor=vec4(col,1.); }`);
    this.mFin.defines = { EXPO: '1.0' };
    this.sunP = new THREE.Vector3();
  }

  setSize(w, h) {
    w = Math.max(8, Math.floor(w)); h = Math.max(8, Math.floor(h));
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h; this.main.setSize(w, h); this.U.uRes.value.set(w, h);
    const d = n => [Math.max(2, Math.ceil(w / n)), Math.max(2, Math.ceil(h / n))];
    this.ao.setSize(...d(2)); this.ray.setSize(...d(4)); this.rayOn = true;
    this.mips.forEach((t, i) => t.setSize(...d(2 << i))); this.ups.forEach((t, i) => t.setSize(...d(2 << i)));
  }

  pass(m, target) { this.quad.material = m; this.renderer.setRenderTarget(target); this.renderer.render(this.qs, this.cam); }

  render(time) {
    const { renderer: r, camera: c, U } = this;
    r.info.autoReset = false; r.info.reset();
    r.setRenderTarget(this.main); r.render(this.scene, c);
    U.uPI.value.copy(c.projectionMatrixInverse); U.uPM.value.copy(c.projectionMatrix); U.uCW.value.copy(c.matrixWorld);
    U.uUp.value.set(0, 1, 0).transformDirection(c.matrixWorldInverse);
    U.uSpeed.value = this.speed; U.uLevel.value = this.level; U.uT.value = time;
    const s = this.sunP.copy(sunDir).transformDirection(c.matrixWorldInverse), front = -s.z;
    s.applyMatrix4(c.projectionMatrix);
    U.uSun.value.set(s.x * .5 + .5, s.y * .5 + .5, front > 0 ? Math.min(1, front * 2.2) * Math.max(0, 1 - Math.max(0, Math.max(Math.abs(s.x), Math.abs(s.y)) - 1) * .9) : 0);
    const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    if (this.level > 0) this.pass(this.mAO, this.ao);
    let src = this.main;
    this.mips.forEach((t, i) => { this.src.value = src.texture; this.sz.value.set(src.width, src.height); this.first.value = i ? 0 : 1; this.pass(this.mDown, t); src = t; });
    for (let i = 4; i >= 0; i--) { this.src.value = src.texture; this.sz.value.set(src.width, src.height); this.prev.value = this.mips[i].texture; this.pass(this.mUp, this.ups[i]); src = this.ups[i]; }
    // matahari di belakang kamera: berkasnya hitam, cukup digambar sekali
    const lit = U.uSun.value.z > 0; if (lit || this.rayOn !== false) this.pass(this.mRay, this.ray); this.rayOn = lit;
    this.pass(this.mFin, null);
    r.shadowMap.autoUpdate = auto;
  }
}
