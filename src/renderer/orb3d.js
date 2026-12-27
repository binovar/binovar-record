/* GRAVA 3D object: a bubble of liquid mother of pearl, drawn in WebGL with no libraries.
 * A slow current rolls its surface into folds, and the light on them goes round the brand's aqua, ivory and lilac.
 * The voice moves it: low sounds swell the folds, middle ones add waves, high ones a fine shimmer, and a louder voice runs the current faster.
 * It leans towards the pointer, turns when dragged and ripples where it is touched.
 * GravaOrb(host, { bands }) puts a canvas inside host; bands() returns [low, mid, high], 0..1. Without WebGL it returns null
 * and the page keeps its flat drawing. GravaVoice(t, n) is a made-up voice (n bars, 0..1) for when nobody is speaking. */
(function () {
  const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const FS = `precision highp float;
uniform vec2 uRes;uniform float uT,uRipT;uniform mat3 uRot;uniform vec3 uRip,uB;
/* silk: a direction on the sphere is carried along by a slow current, turn after turn, so level lines roll up into folds */
vec3 flow(vec3 p,float t){
  p*=1.15;
  p+=.62*sin(p.yzx*1.7+vec3(0.,1.7,3.1)+t*.21);
  p+=.46*sin(p.zxy*2.1+vec3(2.3,.4,4.2)-t*.17);
  p+=(.30+.16*uB.y)*sin(p.yzx*2.9+vec3(1.1,5.,.6)+t*.26);
  return p;
}
float folds(vec3 q){
  vec3 p=flow(q,uT);
  float s=sin(p.x*1.9+p.y*1.1),r=1.-sqrt(s*s+.16);        /* r: a narrow ridge where the current closes on itself */
  return .55*sin(p.z*1.6+p.x*.7)+.95*r*r;
}
float body(vec3 q){
  float a=.028+.055*uB.x;
  return a*(folds(q)-.25)+(.010+.028*uB.x)*sin(q.x*1.9+uT*.6)*sin(q.y*2.1-uT*.5);
}
float map(vec3 p){float l=length(p);return (l-1.-body(uRot*(p/l)))*.80;}
/* small waves of the voice and of a touch; they only bend the light */
float fine(vec3 n){
  float r=acos(clamp(dot(n,uRip),-1.,1.));vec3 p=flow(n,uT);
  float k=sin(p.x*3.1-p.z*2.3+1.4*sin(p.y*1.7)),w=1.-sqrt(k*k+.02);     /* a second, finer family of folds beside the large ones */
  return .034*w*w+uB.z*uB.z*.011*sin(p.x*11.+p.z*8.+uT*2.)+uB.y*uB.y*.020*sin(p.y*6.-p.z*5.-uT*1.5)
    +.016*exp(-uRipT*1.2)*sin(r*26.-uRipT*12.)*exp(-pow((r-uRipT*.75)*2.6,2.));
}
/* mother of pearl in the brand colours only: Aqua #85CED1, Lilac #C7B4DA and Ivory #F4EBDD, with their deep tones where the film is thickest.
   Aqua and lilac meet through ivory, so no blue or pink appears between them */
vec3 pearl(float x){
  float s=cos(x*6.2832),m=abs(s);
  vec3 c=s>0.?vec3(.522,.808,.820):vec3(.780,.706,.855),d=s>0.?vec3(.373,.702,.718):vec3(.663,.588,.769);
  return mix(mix(vec3(.985,.950,.900),c,smoothstep(-.12,.95,m)),d,.30*smoothstep(.80,1.,m));
}
/* a soft photo studio around the drop: long lamps that the folds pull into ribbons */
float lamps(vec3 r){
  float a=smoothstep(.30,.95,sin(r.y*3.4+r.x*1.6+.6)),b=smoothstep(.55,1.,dot(r,normalize(vec3(-.5,.75,.45))));
  return .62*a+.55*b;
}
void main(){
  vec2 uv=(gl_FragCoord.xy*2.-uRes)/min(uRes.x,uRes.y)*1.36;
  vec3 ro=vec3(0.,0.,4.6),rd=normalize(vec3(uv,-4.6));
  float b=dot(ro,rd),c=dot(ro,ro)-1.40,h=b*b-c,px=2.72/min(uRes.x,uRes.y),near=9.,t;
  if(h<=0.){gl_FragColor=vec4(0.);return;}
  t=-b-sqrt(h);
  for(int i=0;i<20;i++){float d=map(ro+rd*t);near=min(near,d);if(d<.0008)break;t+=d;if(t>5.4)break;}
  float al=1.-smoothstep(0.,px*1.6,near);
  if(al<=0.){gl_FragColor=vec4(0.);return;}
  vec3 p=ro+rd*t;vec2 e=vec2(1.,-1.);const float D=.008;
  vec3 g=normalize(e.xyy*map(p+e.xyy*D)+e.yyx*map(p+e.yyx*D)+e.yxy*map(p+e.yxy*D)+e.xxx*map(p+e.xxx*D));
  vec3 s=normalize(p),q=uRot*s,ta=normalize(cross(q,abs(q.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.))),tb=cross(q,ta);
  const float E=.012;
  vec3 gr=(ta*(fine(normalize(q+ta*E))-fine(normalize(q-ta*E)))+tb*(fine(normalize(q+tb*E))-fine(normalize(q-tb*E))))/(2.*E);
  vec3 n=normalize(s+(g-s)*2.1-gr*uRot),v=-rd;                /* the folds read deeper than they are */
  float f=folds(q),nv=clamp(dot(n,v),0.,1.),edge=1.-clamp(dot(s,v),0.,1.);
  vec3 r=reflect(rd,n);
  float film=.34*n.x-.42*n.y+.46*(1.-nv)+.20*f+.16*r.x+uT*.012;
  vec3 col=pearl(film+.08);
  col=mix(col,pearl(film*1.5+.35),.30*smoothstep(.15,.75,edge));
  float shade=.5+.5*dot(n,normalize(vec3(-.35,.8,.5)));
  col*=mix(vec3(.93,.94,.95),vec3(1.09),smoothstep(.1,.85,shade));
  float L=lamps(r);
  col=mix(col,vec3(1.,.995,.985),clamp(L,0.,1.)*.72);
  col+=.55*pow(max(dot(r,normalize(vec3(-.50,.72,.52))),0.),90.);
  /* the wall of the bubble: a deeper line just inside, then a lit rim */
  float wall=smoothstep(.45,.78,edge)*(1.-smoothstep(.80,.97,edge));
  col=mix(col,col*vec3(.78,.82,.86),.50*wall);
  col=mix(col,vec3(1.,.985,.96),.75*smoothstep(.80,1.,edge));
  gl_FragColor=vec4(clamp(col,0.,1.)*al,al);
}`;
  // a made-up voice: words with short breaks, low sounds on one side of the spectrum and sharp ones on the other
  window.GravaVoice = (t, n) => {
    const word = Math.pow(Math.max(0, 0.5 + 0.5 * Math.sin(t * 2.1 + Math.sin(t * 0.63) * 1.8)), 0.7), phrase = 0.42 + 0.58 * Math.min(1, Math.max(0, Math.sin(t * 0.52) * 1.6 + 0.75));
    const tone = 0.5 + 0.5 * Math.sin(t * 0.9 + Math.sin(t * 0.37) * 2), out = [];
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1), near = Math.exp(-Math.pow((x - 0.12 - tone * 0.66) * 2.6, 2)), grain = 0.62 + 0.38 * Math.sin(t * (3.1 + (i % 5) * 0.7) + i * 1.9);
      out.push(Math.min(1, 0.1 + phrase * (0.25 + 0.75 * word) * (0.22 + 0.78 * near) * grain));
    }
    return out;
  };
  // the three bands of a list of bars
  window.GravaBands = (bars) => [0, 1, 2].map((k) => { const a = Math.floor((bars.length * k) / 3), b = Math.floor((bars.length * (k + 1)) / 3); let m = 0; for (let i = a; i < b; i++) m += bars[i]; return m / (b - a); });
  // sound as a ribbon of thin lines from one point to another. at(x) is how loud it is x px away from the start, fade the opacity along the way
  window.GravaRibbon = (g, o) => {
    const dx = o.to[0] - o.from[0], dy = o.to[1] - o.from[1], len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, N = o.lines, t = o.t, ph = o.ph || 0, side = o.side || 1;
    const grd = g.createLinearGradient(o.from[0], o.from[1], o.to[0], o.to[1]);
    for (const [p, a] of o.fade) grd.addColorStop(p, 'rgba(' + o.rgb + ',' + a + ')');
    g.strokeStyle = grd; g.lineWidth = 1.2;
    for (let l = 0; l < N; l++) {
      g.beginPath();
      for (let x = 0; x <= len; x += o.step || 6) {
        const v = o.at(x), e = o.taper ? Math.pow(Math.sin((x / len) * Math.PI), 0.8) : 1, w = Math.sin(x * 0.019 - t * 2.1 + l * 0.17 + ph) * 0.76 + Math.sin(x * 0.041 - t * 3.1 + l * 0.1) * 0.24;
        const y = side * e * ((l - (N - 1) / 2) * (0.9 + v * 3.4) * (o.spread || 1) + w * v * o.amp * (0.35 + 0.65 * l / N)), px = o.from[0] + ux * x - uy * y, py = o.from[1] + uy * x + ux * y;
        if (x) g.lineTo(px, py); else g.moveTo(px, py);
      }
      g.stroke();
    }
  };
  const still = matchMedia('(prefers-reduced-motion:reduce)');

  window.GravaOrb = function (host, opts) {
    const cv = document.createElement('canvas'); cv.className = 'orb3d'; cv.setAttribute('aria-hidden', 'true');
    const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const U = {}; for (const k of ['uRes', 'uT', 'uB', 'uRipT', 'uRot', 'uRip']) U[k] = gl.getUniformLocation(pr, k);
    host.appendChild(cv); host.classList.add('has3d');

    // yaw/pitch: where the object looks. The pointer sets a gentle lean, a drag adds a spin that slows down by itself.
    let yaw = 0, pitch = 0, lx = 0, ly = 0, tx = 0, ty = 0, vy = 0, vx = 0, drag = null, moved = 0;
    let lv = [0, 0, 0], clock = 0, stream = 4, last = 0, ripAt = -9, rip = [0, 0, 1], scale = 1, slow = 0, seen = true, dirty = true, dead = false;
    const rot = () => {
      // the figure faces the viewer, a little up and to the side, and turns slowly on itself
      const y = 0.30 + yaw + lx * 0.5 + Math.sin(clock * 0.23) * 0.12, x = 0.26 + pitch + ly * 0.4 + Math.sin(clock * 0.31) * 0.08, z = clock * 0.07;
      const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x), cz = Math.cos(z), sz = Math.sin(z);
      const m = (A, B) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(A[r * 3] * B[c] + A[r * 3 + 1] * B[c + 3] + A[r * 3 + 2] * B[c + 6]); return o; };
      return m([cz, -sz, 0, sz, cz, 0, 0, 0, 1], m([1, 0, 0, 0, cx, -sx, 0, sx, cx], [cy, 0, sy, 0, 1, 0, -sy, 0, cy]));
    };
    const at = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]; };
    addEventListener('pointermove', (e) => {
      if (drag) { const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY]; moved += Math.abs(dx) + Math.abs(dy); yaw += dx * 0.009; pitch += dy * 0.009; vy = dx * 0.55; vx = dy * 0.55; dirty = true; return; }
      if (e.pointerType !== 'mouse') return;
      const q = at(e); tx = Math.max(-1, Math.min(1, q[0] * 0.4)); ty = Math.max(-1, Math.min(1, -q[1] * 0.4)); dirty = true;
    }, { passive: true });
    cv.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; moved = 0; cv.classList.add('grab'); });
    const up = (e) => {
      if (!drag) return; drag = null; cv.classList.remove('grab');
      if (moved < 6 && e.type === 'pointerup') { // a click: a wave leaves from the point that was touched
        const q = at(e), x = q[0] * 1.3, y = q[1] * 1.3, z = Math.sqrt(Math.max(0.05, 1 - x * x - y * y)), l = Math.hypot(x, y, z), R = rot(), p = [x / l, y / l, z / l];
        rip = [0, 1, 2].map((i) => R[i * 3] * p[0] + R[i * 3 + 1] * p[1] + R[i * 3 + 2] * p[2]); ripAt = clock; dirty = true;
      }
    };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    if (window.IntersectionObserver) new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; dirty = true; }).observe(cv);
    if (window.ResizeObserver) new ResizeObserver(() => { dirty = true; }).observe(cv);
    cv.addEventListener('webglcontextlost', () => { dead = true; host.classList.remove('has3d'); cv.remove(); });

    function frame(now) {
      if (dead) return;
      requestAnimationFrame(frame);
      if (!seen || !cv.clientWidth) { last = now; return; }
      const quiet = still.matches ? [0.55, 0.4, 0.3] : GravaBands(GravaVoice(now / 1000, 15)).map((v) => v * 0.7);
      const want = (opts && opts.bands && opts.bands(now)) || quiet;
      const calm = still.matches && !drag && clock - ripAt > 3 && want.every((v, i) => Math.abs(v - lv[i]) < 0.01);
      if (calm && !dirty) { last = now; return; }
      const gap = now - last; last = now; const dt = Math.min(0.05, gap / 1000);
      if (gap > 45 && gap < 400) { if (++slow > 12 && scale > 0.45) { scale *= 0.8; slow = 0; } } else if (slow > 0) slow--;
      clock += dt; dirty = false;
      lv = lv.map((v, i) => v + (want[i] - v) * Math.min(1, dt * (want[i] > v ? 7 : 2.6))); lx += (tx - lx) * Math.min(1, dt * 4); ly += (ty - ly) * Math.min(1, dt * 4); stream += dt * (0.7 + 2.2 * Math.max(...lv));
      if (still.matches && Math.abs(tx - lx) + Math.abs(ty - ly) > 0.004) dirty = true;
      if (!drag) { yaw += vy * dt; pitch += vx * dt; vy *= Math.pow(0.12, dt); vx *= Math.pow(0.12, dt); pitch *= Math.pow(0.45, dt); yaw *= Math.pow(0.45, dt); }
      const W = Math.max(2, Math.round(cv.clientWidth * Math.min(2, devicePixelRatio || 1) * scale)), H = Math.max(2, Math.round((W * cv.clientHeight) / cv.clientWidth));
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; gl.viewport(0, 0, W, H); }
      const R = rot();
      gl.uniform2f(U.uRes, W, H); gl.uniform1f(U.uT, stream); const top = Math.max(0.05, lv[0], lv[1], lv[2]), fig = lv.map((v) => v * (0.25 + 0.75 * Math.pow(v / top, 2))); // the strongest band decides the figure, the others only touch it
      gl.uniform3f(U.uB, fig[0], fig[1], fig[2]); gl.uniform1f(U.uRipT, Math.min(9, clock - ripAt)); gl.uniform3f(U.uRip, rip[0], rip[1], rip[2]);
      gl.uniformMatrix3fv(U.uRot, false, [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    requestAnimationFrame(frame);
    return { canvas: cv };
  };
})();
