import { useEffect, useRef } from "react";
import { accentOf, hueOf, useSettings } from "./settings";

const FRAG = `precision highp float;
uniform vec2 r; uniform float t;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<2;i++){ s+=a*noise(p); p=p*2.03+17.; a*=.5; } return s; }
void main(){
  float y=1.-gl_FragCoord.y/r.y;
  float x=gl_FragCoord.x/r.y;
  float sway=fbm(vec2(x*1.5,y*1.2-t*.35))-.37;
  vec2 q=vec2(x*6.+sway*1.8*(.4+y),y*1.5-t*.7);
  float n=.45*fbm(q)+.62*(1.-abs(2.*noise(vec2(q.x*1.15,q.y*.55))-1.))*.75;
  float len=.5+.6*noise(vec2(x*1.9+3.,t*.22));
  float h=(n*1.5+.22-y/len)*(1.-smoothstep(.8,1.,y));
  float e=2.2/r.y;
  vec3 c=vec3(.36,.07,.04);
  c=mix(c,vec3(.74,.15,.05),smoothstep(.24-e,.24+e,h));
  c=mix(c,vec3(.95,.38,.09),smoothstep(.48-e,.48+e,h));
  c=mix(c,vec3(1.,.66,.2),smoothstep(.74-e,.74+e,h));
  float a=smoothstep(.04-e,.04+e,h);
  gl_FragColor=vec4(c*a,a);
}`;
const FPS = 24;
const SCALE = 1;

export function Fire({ moving }: { moving: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const move = useRef(moving);
  const refresh = useRef(() => {});
  useEffect(() => {
    const cv = ref.current!;
    const gl = cv.getContext("webgl", { antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) return;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}"], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.bindAttribLocation(prog, 0, "p");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const uR = gl.getUniformLocation(prog, "r");
    const uT = gl.getUniformLocation(prog, "t");

    let time = 20;
    let timer: number | undefined;
    let visible = true;
    const draw = () => {
      gl.uniform1f(uT, time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      const run = visible && !document.hidden && document.hasFocus() && move.current && !still.matches;
      if (run && timer === undefined) timer = window.setInterval(() => { time += 1 / FPS; draw(); }, 1000 / FPS);
      else if (!run && timer !== undefined) { clearInterval(timer); timer = undefined; }
    };
    const size = new ResizeObserver(() => {
      cv.width = Math.max(1, Math.round(cv.clientWidth * SCALE));
      cv.height = Math.max(1, Math.round(cv.clientHeight * SCALE));
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(uR, cv.width, cv.height);
      draw();
    });
    size.observe(cv);
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; update(); });
    seen.observe(cv);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    still.addEventListener("change", update);
    refresh.current = update;
    update();
    return () => {
      clearInterval(timer);
      size.disconnect();
      seen.disconnect();
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
      still.removeEventListener("change", update);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);
  useEffect(() => { move.current = moving; refresh.current(); }, [moving]);
  const hue = Math.round(hueOf(accentOf(useSettings())) - 25);
  return <canvas ref={ref} className="fire" style={{ filter: hue ? `hue-rotate(${hue}deg)` : undefined }} aria-hidden />;
}
