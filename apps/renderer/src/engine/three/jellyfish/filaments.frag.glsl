varying vec3 fiber;

void main(){
  float density = (1.-smoothstep(.18,1.,abs(fiber.x)))*fiber.y;
  gl_FragColor = vec4(vec3(.44,.88,1.)*density,density*.73);
}
