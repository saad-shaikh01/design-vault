import { clamp } from "./timeline";
import { orbit } from "./effects";
// Compatible with a Three.js PerspectiveCamera. Keep model and renderer ownership with the host.
type Camera = {
  position: { set: (x: number, y: number, z: number) => unknown };
  lookAt: (x: number, y: number, z: number) => unknown;
};
export function frameProduct(
  camera: Camera,
  t: number,
  radius: number,
  height: number,
  turns = 0.5,
) {
  const { x, z } = orbit(t, radius, turns);
  camera.position.set(x, height, z);
  camera.lookAt(0, 0, 0);
}
// Pass options to THREE.ShaderMaterial on a full-screen plane. Provide linear textures.
export function liquidWipe<Texture>(from: Texture, to: Texture) {
  const uniforms = {
    beforeMap: { value: from },
    afterMap: { value: to },
    progress: { value: 0 },
  };
  const options = {
    uniforms,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    vertexShader: `varying vec2 st;
 void main(){st=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `varying vec2 st;
 uniform sampler2D beforeMap;
 uniform sampler2D afterMap;
 uniform float progress;
 void main(){
 float wave=.05*sin(16.*st.x+progress*9.)+.02*sin(37.*st.x-7.*progress);
 float d=mix(-.15,1.15,progress)-st.y+wave;
 float bend=.035*exp(-80.*abs(d));
 vec4 a=texture2D(beforeMap,st+vec2(0.,bend));
 vec4 b=texture2D(afterMap,st-vec2(0.,bend));
 gl_FragColor=mix(a,b,smoothstep(-.035,.035,d));
 #include <colorspace_fragment>
 }`,
  };
  return {
    options,
    seek(t: number) {
      uniforms.progress.value = clamp(t);
    },
  };
}
export function scatter(t: number, index: number, count: number) {
  const a = index * 2.39996323,
    k = clamp(t);
  const radius = Math.sqrt((index + 0.5) / count) * k;
  return {
    x: Math.cos(a) * radius,
    y: Math.sin(a) * radius + 0.5 * k * (1 - k),
    z: Math.cos(a * 0.5) * k,
  };
}
