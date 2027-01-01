import { HP } from './ringan.js';
import { NOISE_GLSL, uNoise, uTime } from './atmos.js';

/* Tambahan shader untuk material standar: aspal basah dengan genangan, dinding kusam, rumput bervariasi. */

function patch(m, id, { frag = '', color = '', rough = '', normal = '', end = '' }) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime; sh.uniforms.uNoise = uNoise;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform float uTime;\n${NOISE_GLSL}\n${frag}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${end}`);
  };
  m.customProgramCacheKey = () => id;
  return m;
}

// alpha keluaran = 1 - kekuatan pantul; dibaca post.js untuk pantulan layar (SSR)
export function wetRoad(m, { puddle = 1, detail = 1, mask = true } = {}) {
  const k = puddle.toFixed(2), d = detail.toFixed(2);
  return patch(m, `wet${k}${d}${mask}`, {
    frag: `float gPud=0., gDamp=0.;
      float fbmFar(vec2 p,float k){ return vnoise(p)*.55+vnoise(p*2.13+7.1)*.29+(k>0. ? mix(.5,vnoise(p*4.37+3.7),k) : .5)*.16; }`,
    color: `{
      vec2 w=vWP.xz;
      // makin jauh makin sedikit hitungannya; bergeser halus supaya tidak ada garis batas di jalan
      float dist=length(vViewPosition), near=1.-smoothstep(35.,60.,dist);
      float big=fbmFar(w*.085+3.,near), md=fbmFar(w*.31+11.,near);
      gPud=smoothstep(.565,.625,big*.62+md*.38)*${k};
      gDamp=clamp(smoothstep(.30,.56,big*.5+md*.5),0.,1.);
      ${detail ? `if(dist<130.){
        float patchy=smoothstep(.60,.615,vnoise(floor(w*vec2(.23,.16)+vnoise(w*.05)*2.)*7.7))*${d}*(1.-smoothstep(90.,130.,dist));
        diffuseColor.rgb*=mix(vec3(1.),vec3(.72,.71,.70),patchy*.7);
      }
      float ca=near>0. ? smoothstep(.5,.7,vnoise(w*.13+20.))*near : 0.;   // retakan hanya ada di sebagian tempat; di luar itu tidak dihitung
      if(ca>0.){ float ck=abs(vnoise(w*.55+vnoise(w*1.7)*.9)-.5); diffuseColor.rgb*=1.-(1.-smoothstep(.0,.011,ck))*ca*${d}*.55; }` : ''}
      diffuseColor.rgb*=vec3(1.12,1.02,.90)*mix(1.05,.66,gDamp);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.46,.44,.41),gPud);
    }`,
    rough: 'roughnessFactor=mix(mix(roughnessFactor,.40,gDamp),.045,gPud);',
    normal: !mask && HP ? 'normal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);' : `{
      vec2 w=vWP.xz; mat2 rt=mat2(.8,.6,-.6,.8); float e=.006; vec2 ex=vec2(e,0.), ez=vec2(0.,e);
      #define GR(q) (vnoise(rt*(q)*95.)*.6+vnoise((q)*171.)*.4)
      float vd=length(vViewPosition), amp=mix(.30,.0,gPud)*exp(-vd*vd*.012);
      vec3 wn=vec3(0.,1.,0.);
      if(amp>.002){ float a=GR(w), bx=GR(w+ex)-a, bz=GR(w+ez)-a; wn=normalize(vec3(-bx*amp,1.,-bz*amp)); }   // jauh atau tergenang: butirnya tidak terlihat
      normal=normalize((viewMatrix*vec4(wn,0.)).xyz);
    }`,
    end: mask ? 'gl_FragColor.a=1.-clamp(mix(gDamp*.34,1.,gPud),0.,1.)*.96;' : '',
  });
}

export function weather(m) {
  return patch(m, 'weather', {
    color: `{
      float wn=vnoise(vec2(vWP.x+vWP.z,vWP.y*.35)*1.7), wb=vnoise(vWP.xz*.12+vWP.y*.09);
      float low=smoothstep(0.,1.25,vWP.y+wn*.7-.2);
      diffuseColor.rgb*=mix(vec3(.60,.56,.50),vec3(1.),low)*(.87+.19*wb);
      float st=smoothstep(.62,.95,vnoise(vec2((vWP.x-vWP.z)*3.1,vWP.y*.16)));
      diffuseColor.rgb*=1.-st*.13;
    }`,
  });
}

export function lawn(m) {
  return patch(m, 'lawn', {
    color: `{
      float a=fbm3(vWP.xz*.07), b=vnoise(vWP.xz*.6);
      diffuseColor.rgb*=mix(vec3(.62,.78,.52),vec3(1.05,.98,.72),a)*(.80+.34*b);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.095,.055),smoothstep(.66,.80,fbm3(vWP.xz*.23+40.))*.6);
    }`,
  });
}
