varying vec3 viewPoint;
varying vec3 tissue;
varying vec3 softNormal;

void main() {
  vec3 n = normalize(softNormal);
  float rim = pow(max(0.,1.-abs(dot(n,normalize(viewPoint)))),1.65);
  float u = abs(tissue.x);
  float frill = smoothstep(.68,1.,u);
  float spine = exp(-u*9.);
  float outline = smoothstep(.93,1.,u);
  float light = .42*abs(dot(n,vec3(-.28,.93,.22)))+.37*rim+.21*frill+.18*spine;
  float threads = .5+.5*sin(68.*u+3.*sin(tissue.y*18.+2.*u+tissue.z));
  float fade = 1.-smoothstep(.18,1.,tissue.y);
  float depth = smoothstep(-10.65,-9.25,viewPoint.z);
  vec3 interior = mix(vec3(.056,.47,.89),vec3(.25,.81,1.),fade*.55+depth*.36);
  vec3 surf = mix(interior,vec3(.92,.98,1.),smoothstep(.21,.87,light));
  float density = (.25+.11*frill+.09*spine+.085*rim)*(.66+.34*fade);
  float silk = .68+.22*fade+.07*threads+.25*light+.28*outline;
  vec3 glow = vec3(.035,.091,.15)*(.22+.54*fade+.46*depth);
  gl_FragColor = vec4(surf*silk*density + glow*(.25+.68*light),density);
}
