// 参数曲面使用同一个脉冲时钟。伞缘带动触须根部，波峰越往末梢越迟。
uniform float time;
uniform float phase;
const float TAU = 6.2831853;

float seed(float n) {
  return fract(sin(n*42.781 + 8.29) * 1765.435);
}

float stroke(float lag) {
  float p = phase - lag;
  return pow(0.5 + 0.5*cos(p + 0.32*sin(p-0.5)), 2.0);
}

vec3 bell(float angle, float v) {
  float pulse = stroke(v*.44);
  float skirt = pow(v, 6.0);
  float a = angle + .013*sin(5.*angle + v*5. - time*.52);
  float fan = 16.*a + .26*sin(5.*angle+v*3.5) + .28*sin(4.*v+time*.7);
  float curl = .5+.5*cos(fan);
  float h = v*(1.62 + pulse*.105);
  float radius = 1.185*sin(h)*(1. - (.042 + .143*v*v)*pulse);
  radius *= 1.+.028*sin(3.*a+.7)+.02*sin(5.*a+.5*time);
  radius += v*v*.026*sin(8.*a+.6*v) + skirt*(.037*curl+.019*sin(2.*fan+.5));
  float y = (.91 + .11*pulse)*cos(h) - .05*v*v;
  y += v*v*(.045*sin(3.*a+time*.6)+.025*cos(a*7.));
  y += skirt*(.13*pow(curl,2.1)-.06+.019*sin(2.*fan+.5));
  return vec3(radius*cos(a), y, radius*sin(a));
}

// 共享的大尺度水流让口腕和细丝朝同一个方向舒展。
vec3 current(float d) {
  float t = time*.71;
  return vec3(.235*(sin(2.23*d-t)-sin(-t)) + .17*sin(1.32*d-.56*t),
              .10*sin(d*2.-t),
              .26*sin(1.84*d - t*.85 + 1.1))*smoothstep(0.,1.15,d);
}
