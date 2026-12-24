/* 패킷 가드 — WebGL2 렌더러. HDR 장면 → 블룸 → 톤매핑 → 선명한 확대.
   도형·그림·글자를 인스턴스 하나의 셰이더로 그린다(층 전체가 그리기 호출 1~2번). */
(function (PG) {
  'use strict';

  var FL = 20, STRIDE = FL * 4;                 // 인스턴스 하나 = float 20개
  var HALF_X = 1300, HALF_Y = 760;              // 바닥을 굽는 범위(월드 단위, ±)
  var STEPS = [0.4, 0.45, 0.5, 0.56, 0.63, 0.7, 0.78, 0.88, 1];
  var K = { sprite: 0, glyph: 1, glow: 2, disc: 3, ring: 4, line: 5, quad: 6, poly: 7, shadow: 8, outline: 9 };
  var FONT = "800 56px Pretendard,'Pretendard Variable','Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif";
  var FS_PX = 56, G_PAD = 10, CELL_W = 80, CELL_H = 92, FONT_TEX = 2048, BASE_Y = G_PAD + 54;
  var TAU = Math.PI * 2;

  /* ───────── 셰이더 ───────── */
  var HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n';
  var COMMON = [
    'float max3(vec3 c){return max(c.r,max(c.g,c.b));}',
    'float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}',
    '#ifdef LDR',  // 16비트 실수 화면이 안 되는 기기: 감마 공간 그대로, 절반 밝기로 담는다
    'vec3 toLin(vec3 c){return c;} vec3 toSrgb(vec3 c){return c;}',
    'const float ENC=.5;',
    '#else',
    'vec3 toLin(vec3 c){return c*(c*(c*.305306011+.682171111)+.012522878);}',
    'vec3 toSrgb(vec3 c){c=max(c,vec3(0.));vec3 a=sqrt(c),b=sqrt(a),d=sqrt(b);return max(.662002687*a+.684122060*b-.323583601*d-.0225411470*c,vec3(0.));}', // pow 없이 근사
    'const float ENC=1.;',
    '#endif',
    'vec3 hdrLin(vec3 c){float m=max(1.,max3(c));return toLin(max(c,vec3(0.))/m)*m;}', // 1을 넘는 배수는 그대로 곱한다
    'float h21(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}'
  ].join('\n') + '\n';

  var VS_FULL = 'out vec2 v_uv;void main(){v_uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v_uv*2.-1.,0.,1.);}';

  var VS_INST = [
    'layout(location=0)in vec4 a_pos;layout(location=1)in vec4 a_prm;layout(location=2)in vec4 a_ext;',
    'layout(location=3)in vec4 a_col;layout(location=4)in vec4 a_ex2;',
    'uniform vec4 u_view;uniform vec2 u_viewT;uniform float u_px;',
    'out vec2 v_loc;out vec2 v_uv;out vec2 v_nrm;',
    'flat out vec4 v_col;flat out vec4 v_ext;flat out vec4 v_ex2;flat out vec2 v_prm;flat out vec2 v_half;flat out int v_kind;flat out int v_layer;',
    'void main(){',
    ' vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;',
    ' int code=int(a_prm.y+.5);v_kind=code%10;v_layer=code/10;',
    ' bool img=v_kind<2||v_kind>7;',
    ' v_loc=c*(a_pos.zw+(img?0.:u_px));',
    ' if(v_kind==0)v_loc+=a_prm.zw;',                            // 투명한 둘레를 잘라 낸 그림의 치우침
    ' if(v_kind==4&&a_prm.w>0.){',                                // 큰 고리는 띠 조각(사다리꼴)으로: 빈 안쪽을 칠하지 않는다
    '  float e=a_ext.y*(v_layer==2?2.5:.5)+u_px*1.5,an=a_prm.z+c.y*a_prm.w,rr=c.x>0.?(a_ext.x+e)/cos(a_prm.w):max(a_ext.x-e,0.);',
    '  v_loc=rr*vec2(cos(an),sin(an));}',
    ' float s=sin(a_prm.x),k=cos(a_prm.x);',
    ' vec2 r=vec2(v_loc.x*k-v_loc.y*s,v_loc.x*s+v_loc.y*k);',
    ' vec2 w=a_pos.xy+r;',
    ' v_nrm=vec2(r.x,-r.y)/max(max(abs(a_pos.z),abs(a_pos.w)),1e-3);',
    ' v_uv=mix(a_ext.xy,a_ext.zw,c*.5+.5);',
    ' v_col=vec4(hdrLin(a_col.rgb),a_col.a);v_ext=a_ext;v_ex2=vec4(hdrLin(a_ex2.rgb),a_ex2.a);v_prm=a_prm.zw;v_half=a_pos.zw;',
    ' gl_Position=vec4(dot(u_view.xy,w)+u_viewT.x,dot(u_view.zw,w)+u_viewT.y,0.,1.);',
    '}'].join('\n');

  var FS_INST = [
    'uniform sampler2D u_atlas,u_font,u_light;uniform vec2 u_ires;uniform float u_px,u_gain;uniform vec3 u_amb;',
    'in vec2 v_loc;in vec2 v_uv;in vec2 v_nrm;',
    'flat in vec4 v_col;flat in vec4 v_ext;flat in vec4 v_ex2;flat in vec2 v_prm;flat in vec2 v_half;flat in int v_kind;flat in int v_layer;',
    'out vec4 o;',
    'float cov(float d){return clamp(.5-d/u_px,0.,1.);}',
    'float box(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}',
    'void main(){',
    ' vec3 c=v_col.rgb;float a=v_col.a;int k=v_kind;',
    ' if(k==0){',
    '  vec4 t=texture(u_atlas,v_uv,-.6);',
    '  if(t.a<.004)discard;',
    '  vec3 s=toLin(t.rgb/t.a);',
    '  float mx=max3(s),mn=min(s.r,min(s.g,s.b));',
    '  float em=smoothstep(.16,.62,mx)*smoothstep(.55,.9,(mx-mn)/(mx+1e-3));', // 네온 칠한 곳은 스스로 빛난다
    '  if(v_layer<2){',
    '   vec2 q=gl_FragCoord.xy*u_ires;vec2 e=vec2(.010,.0178);',
    '   vec3 L=texture(u_light,q).rgb/ENC;',
    '   float ll=lum(L);vec2 g=vec2(lum(texture(u_light,q+vec2(e.x,0.)).rgb),lum(texture(u_light,q+vec2(0.,e.y)).rgb))/ENC*2.-2.*ll;',
    '   float soft=textureLod(u_atlas,v_uv,2.6).a;vec2 en=-vec2(dFdx(soft),dFdy(soft));',
    '   float gl=length(g);vec2 gd=g/(gl+.004);',
    '   float dirk=clamp(gl/(ll*.35+.01),0.,1.);',
    '   float el=length(en);en/=max(el,1e-4);',
    '   float rim=(1.-smoothstep(.5,.97,soft))*smoothstep(0.,.004,el);',
    '   float wrap=1.+dirk*1.1*dot(v_nrm,gd);',
    '   vec3 lit=s*(u_amb+L*1.5*wrap);',
    '   lit+=L*rim*pow(max(dot(en,gd),0.),1.5)*dirk*1.15;',              // 빛 쪽 가장자리
    '   lit+=vec3(.05,.105,.16)*rim*(.35+.65*max(dot(en,vec2(-.5,.86)),0.));', // 늘 있는 약한 윗빛: 어두운 몸이 바닥에 묻히지 않게
    '   s=mix(lit,s*1.9+L*s*.4,em);',
    '  }else s*=1.+em;',
    '  c=mix(s*c,v_ex2.rgb,v_ex2.a);a*=t.a;',
    ' }else if(k==8){',
    '  a*=textureLod(u_atlas,v_uv,v_prm.x).a;',
    ' }else if(k==1||k==9){',
    '  float d=texture(u_font,v_uv,-.5).r,w=max(v_prm.x*u_px*.62,.012);',
    '  a*=smoothstep(.5-v_prm.y-w,.5-v_prm.y+w,d);',
    ' }else if(k==2){',
    '  float r2=dot(v_loc,v_loc)/(v_ext.x*v_ext.x);if(r2>=1.)discard;',
    '  float f=1.-r2;a*=f*f*(.3+.7*exp(-r2*7.));',
    ' }else if(k==3){',
    '  a*=cov(length(v_loc)-v_ext.x);',
    ' }else if(k==4){',
    '  float d;float ra=v_ext.x,th=v_ext.y;',
    '  if(v_ext.z>3.1415)d=abs(length(v_loc)-ra);',
    '  else{vec2 p=vec2(abs(v_loc.y),v_loc.x),sc=vec2(sin(v_ext.z),cos(v_ext.z));',
    '   d=sc.y*p.x>sc.x*p.y?length(p-sc*ra):abs(length(p)-ra);}',
    '  float w=max(th,u_px),e=d-w*.5;float f=cov(e)*min(1.,th/u_px);',
    '  if(v_layer==2){f+=exp(-max(e,0.)/(th*.6+u_px))*.32*(1.-smoothstep(th*1.2,th*2.+u_px,e))*(1.-f);',
    '   c=mix(c,vec3(max3(c)),smoothstep(w*.55,0.,d)*.34);}',
    '  a*=f;',
    ' }else if(k==5){',
    '  float hl=v_ext.x,wd=v_ext.y;vec2 p=v_loc;float t=clamp(p.x,-hl,hl);p.x-=t;',
    '  float w=max(wd,u_px),d=length(p),e=d-w*.5;float f=cov(e)*min(1.,wd/u_px);',
    '  if(v_layer==2){f+=exp(-max(e,0.)/(wd*.7+u_px))*.34*(1.-smoothstep(wd*1.2,wd*2.+u_px,e))*(1.-f);',
    '   c=mix(c,vec3(max3(c)),smoothstep(w*.55,0.,d)*.5);}',
    '  a=mix(a,v_ext.z,hl>0.?t/hl*.5+.5:0.)*f;',
    ' }else if(k==6){',
    '  a*=cov(box(v_loc,v_ext.xy,min(v_ext.z,min(v_ext.x,v_ext.y))));',
    ' }else{',
    '  float n=v_ext.y,an=3.14159265/n,ap=v_ext.x*cos(an);',
    '  float th=mod(atan(v_loc.y,v_loc.x),an*2.)-an;float d=length(v_loc)*cos(th)-ap;',
    '  float ho=v_ext.z;float f=cov(d);if(ho>0.)f*=1.-cov(d+(ho<=1.?ap*(1.-ho):ho));',
    '  a*=f;',
    ' }',
    ' if(a<.0015)discard;',
    ' o=vec4(c*a*(ENC*u_gain),v_layer==2?0.:a);',
    '}'].join('\n');

  var FS_LIGHT = [
    'in vec2 v_loc;in vec2 v_uv;in vec2 v_nrm;flat in vec4 v_col;flat in vec4 v_ext;flat in vec4 v_ex2;flat in vec2 v_prm;flat in vec2 v_half;flat in int v_kind;flat in int v_layer;',
    'out vec4 o;void main(){float r2=dot(v_loc,v_loc)/(v_ext.x*v_ext.x);if(r2>=1.)discard;',
    'float f=1.-r2;f*=f/(1.+6.*r2);o=vec4(v_col.rgb*f*ENC,0.);}'].join('\n');

  // 회로 홈: 선분과 점을 굽는다. r 빛나는 심, g 이름표, b 넓은 홈, a 패드
  var VS_TRACE = [
    'layout(location=0)in vec4 a_seg;layout(location=1)in vec4 a_inf;uniform vec2 u_half;',
    'out vec2 v_p;flat out float v_l;flat out vec2 v_i;',
    'void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vec2 d=a_seg.zw-a_seg.xy;float l=length(d);vec2 t=l>.001?d/l:vec2(1.,0.);',
    'float r=12.;vec2 q=c*vec2(l*.5+r,r);v_p=q;v_l=l*.5;v_i=a_inf.xy;',
    'vec2 w=(a_seg.xy+a_seg.zw)*.5+t*q.x+vec2(-t.y,t.x)*q.y;gl_Position=vec4(w/u_half,0.,1.);}'].join('\n');
  var FS_TRACE = [
    'in vec2 v_p;flat in float v_l;flat in vec2 v_i;out vec4 o;',
    'void main(){vec2 p=v_p;p.x-=clamp(p.x,-v_l,v_l);float d=length(p);',
    'if(v_i.y>.5){float r=abs(d-3.6);o=vec4(max(1.-smoothstep(.5,1.4,r),1.-smoothstep(.8,1.7,d)),v_i.x,1.-smoothstep(5.,8.,d),1.-smoothstep(5.,6.,d));}',
    'else o=vec4(1.-smoothstep(.45,1.35,d),v_i.x,1.-smoothstep(1.8,4.4,d),0.);if(o.b<=0.&&o.r<=0.)discard;}'].join('\n');

  // 바닥·벽 굽기 1단계: 색+매끈함, 높이+빛 자리+이름표
  var FS_BAKE_A = [
    'uniform sampler2D u_trace;uniform vec2 u_half;in vec2 v_uv;layout(location=0)out vec4 o0;layout(location=1)out vec4 o1;',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}',
    'float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}',
    'float ss(float a,float b,float x){return smoothstep(a,b,x);}',
    'void main(){',
    ' vec2 p=(v_uv*2.-1.)*u_half;float r=length(p);',
    ' vec2 wq=abs(p)-vec2(900.,440.);float dout=max(wq.x,wq.y);',
    ' float g1=fbm(p*.0045+3.),g2=fbm(p*.03+11.),fine=vn(p*1.3);',
    ' vec3 alb;float gloss,h=.5,em=0.,id=0.;',
    ' if(dout<0.){',
    '  vec2 q=p+vec2(900.,440.),B=vec2(180.,176.),bi=floor(q/B),f=q-bi*B,S=B;float rr=h21(bi+3.1);',
    '  if(rr>.78)S=B*.5;else if(rr>.56)S=vec2(B.x*.5,B.y);else if(rr>.34)S=vec2(B.x,B.y*.5);',
    '  vec2 si=floor(f/S),l=f-si*S,pid=bi*2.+si;float t=h21(pid+7.7),tn=h21(pid+1.9),tr=h21(pid+5.3);',
    '  vec2 ed=min(l,S-l);float d=min(ed.x,ed.y);vec2 c=l-S*.5;',
    '  h=.5+.30*ss(.8,3.4,d);',
    '  float br=tr>.5?vn(vec2(l.x*.03,l.y*1.9)+pid*9.):vn(vec2(l.x*1.9,l.y*.03)+pid*9.);',
    '  alb=mix(vec3(.168,.212,.292),vec3(.205,.250,.330),tn)*(.80+.34*g1+.10*g2);',
    '  alb*=.94+.12*br;gloss=.34+.30*tn+.16*br-.38*g2;',
    '  if(t<.15&&min(S.x,S.y)>80.){', // 미끄럼 방지 무늬
    '   vec2 u=mat2(.7071,.7071,-.7071,.7071)*l/11.;vec2 uf=fract(u)-.5;float al=mod(floor(u.x)+floor(u.y),2.)>.5?1.:0.;',
    '   vec2 e=al>.5?uf:uf.yx;float b=1.-ss(.6,1.,length(e/vec2(.40,.15)));float in_=ss(9.,11.,d);h+=.16*b*in_;alb*=1.+.10*b*in_;gloss-=.08*in_;',
    '  }else if(t<.27){',           // 환기 그릴
    '   vec2 b=S*.5-vec2(20.,24.);float in_=1.-ss(-1.,1.,max(abs(c.x)-b.x,abs(c.y)-b.y));',
    '   float sl=abs(fract(c.y/12.)-.5)*12.;float cut=(1.-ss(2.6,3.8,sl))*in_*ss(2.,4.,abs(abs(c.x)-b.x*.34));',
    '   h-=.42*cut;alb*=1.-.72*cut;gloss*=1.-.8*cut;',
    '  }else if(t<.42){',           // 안쪽으로 패인 덮개판
    '   float k=max(abs(c.x)-S.x*.5+17.,abs(c.y)-S.y*.5+17.);float k2=abs(c.x)+abs(c.y)-(S.x+S.y)*.5+48.;k=max(k,k2*.7071);',
    '   h-=.20*(1.-ss(-2.2,0.,k));alb*=k<-1.?.90:1.04;alb*=1.-.25*(1.-ss(.0,1.6,abs(k)));',
    '  }else if(t<.52){',           // 세로 골
    '   float u=S.x>S.y?c.y:c.x,v=S.x>S.y?c.x:c.y,m=(max(S.x,S.y))*.5-20.;float in_=1.-ss(-1.5,.5,abs(v)-m);in_*=1.-ss(-1.,1.,abs(u)-min(S.x,S.y)*.5+16.);',
    '   float w=abs(fract(u/9.)-.5)*2.;h-=.16*ss(.45,.85,w)*in_;alb*=1.-.16*ss(.45,.85,w)*in_;',
    '  }',
    '  vec2 sc=S*.5-9.5;float sd=length(abs(c)-sc);', // 나사
    '  if(min(S.x,S.y)>60.){float hd=1.-ss(2.6,3.5,sd);float an=h21(pid+floor(c/S+1.)*3.)*3.14;vec2 sv=(abs(c)-sc);float sl=abs(sv.x*sin(an)+sv.y*cos(an));',
    '   h=mix(h,.72+.12*(1.-sd/3.5),hd);h-=.3*hd*(1.-ss(.4,1.,sl));alb=mix(alb,vec3(.30,.35,.43),hd*.75);alb*=1.-.55*(1.-ss(.3,1.3,abs(sd-4.)));gloss=mix(gloss,.75,hd);}',
    '  float scx=vn(vec2(dot(p,vec2(.82,.57))*.012,dot(p,vec2(-.57,.82))*.9)+40.);', // 긁힌 자국
    '  float scr=ss(.90,.97,scx)*ss(.48,.62,vn(p*.012+90.));alb*=1.+.35*scr;gloss+=.2*scr;',
    '  float st=ss(.56,.74,fbm(p*.011+60.));alb*=1.-.22*st;gloss+=.30*st;', // 젖은 듯 매끈한 얼룩
    '  alb*=1.-.55*(1.-ss(0.,2.2,d));',
    // 코어 받침
    '  float da=atan(p.y,p.x);',
    '  if(r<214.){float seg=fract(da/6.2831853*12.+.5)-.5,arc=abs(seg)*6.2831853/12.*r;float m=1.-ss(205.,207.,r);',
    '   float hh=.62;vec3 a2=vec3(.150,.190,.265)*(.86+.28*g1);float g3=.52-.25*g2;',
    '   float groove=1.-ss(1.,2.6,abs(r-204.));',
    '   if(r>172.){float sg2=abs(fract(da/6.2831853*24.)-.5)*6.2831853/24.*r;hh+=.10-.32*(1.-ss(.8,2.4,6.2831853/48.*r-sg2));a2*=1.10;float bo=length(vec2(sg2-3.,r-188.));float b1=1.-ss(2.6,3.4,bo);hh+=.12*b1;a2=mix(a2,vec3(.30,.35,.43),b1*.6);}',
    '   else if(r>112.){hh-=.10;hh-=.26*(1.-ss(.8,2.2,6.2831853/24.*r-arc));float rb=abs(fract(r/7.)-.5)*2.;float pn=ss(.0,.5,cos(da*12.));hh-=.12*ss(.4,.8,rb)*(1.-pn)*ss(118.,120.,r)*(1.-ss(158.,160.,r));}',
    '   else{hh-=.22;vec2 hx=p/13.;vec2 ha=mod(hx+vec2(.866,1.5),vec2(1.732,3.))-vec2(.866,1.5),hb=mod(hx,vec2(1.732,3.))-vec2(.866,1.5);vec2 hv=dot(ha,ha)<dot(hb,hb)?ha:hb;hv=abs(hv);float he=max(hv.x,dot(hv,vec2(.5,.866)));hh-=.2*ss(.72,.84,he);a2*=.86;}',
    '   groove=max(groove,1.-ss(1.2,3.,abs(r-172.)));groove=max(groove,1.-ss(1.,2.6,abs(r-112.)));hh-=.3*groove;a2*=1.-.6*groove;',
    '   float ring=1.-ss(.8,1.9,abs(r-165.));ring*=ss(.10,.14,abs(fract(da/6.2831853*4.+.125)-.5));',
    '   float tick=(1.-ss(.7,1.5,abs(abs(fract(da/6.2831853*72.)-.5)*6.2831853/72.*r)))*(1.-ss(3.,4.,abs(r-197.)));',
    '   h=mix(h,hh,m);alb=mix(alb,a2,m);gloss=mix(gloss,g3,m);em=max(ring,tick*.35)*m;id=.965;}',
    '  vec4 tr4=texture(u_trace,v_uv);', // 회로 홈
    '  float tk=ss(209.,219.,r);tr4*=tk;',
    '  h-=.30*tr4.b*(1.-tr4.a);h+=.05*tr4.a;alb*=1.-.55*tr4.b*(1.-tr4.a);alb=mix(alb,vec3(.27,.31,.38),tr4.a*.5);gloss=mix(gloss,.6,tr4.b*.6);',
    '  if(tr4.b>.02&&r>209.){em=tr4.r;id=.02+tr4.g*.90;}',
    '  float hz=0.;', // 입구 앞 경고 무늬
    '  vec2 gp=vec2(440.-abs(p.y),abs(abs(p.x)-450.));vec2 gq=vec2(900.-abs(p.x),abs(p.y));',
    '  vec2 gg=gp.x<gq.x?gp:gq;float gw=gp.x<gq.x?84.:104.;',
    '  if(gg.x<27.&&gg.x>9.&&gg.y<gw){hz=ss(9.,10.,gg.x)*(1.-ss(26.,27.,gg.x))*(1.-ss(gw-1.,gw,gg.y));float sg=(gp.x<gq.x?p.x:p.y);float bn=abs(fract((sg+gg.x)/22.)-.5)*22.;float w=ss(5.,5.8,bn);float wear=ss(.30,.58,g2+.25*fine);alb=mix(alb,mix(vec3(.05,.06,.08),vec3(.46,.33,.10),w),hz*wear*.62);gloss-=.1*hz;}',
    '  float ao=ss(0.,46.,-dout);alb*=.40+.60*ao;', // 벽 밑 그늘
    '  float rao=ss(205.,240.,r)+1.-ss(203.,206.,r);alb*=.62+.38*clamp(rao,0.,1.);',
    ' }else{',
    // 벽: 문턱 → 네온 띠 → 서버 랙
    '  bool side=wq.x>wq.y;float u=side?p.y:p.x,sgn=side?sign(p.x):sign(p.y)*2.;float v=dout;',
    '  float gu=side?abs(p.y):abs(abs(p.x)-450.);float gw=side?100.:80.;float gd=gu-gw;',
    '  float corner=min(wq.x,wq.y);',
    '  alb=vec3(.17,.205,.275)*(.85+.3*g1);gloss=.45-.2*g2;h=.95;',
    '  if(v<17.){h=.95-.35*(1.-ss(0.,3.,v))-.35*ss(14.5,17.,v);float sg=abs(fract(u/60.)-.5)*60.;h-=.3*(1.-ss(.5,1.8,30.-sg));alb*=1.12;',
    '   em=1.-ss(1.0,2.3,abs(v-8.));h-=.25*(1.-ss(2.,3.6,abs(v-8.)));em*=ss(.8,2.,30.-sg);id=gd<0.?.94:1.;',
    '  }else if(gd<0.&&corner<-20.){', // 입구: 어두운 통로
    '   float w=v-17.;h=.25;alb=vec3(.07,.085,.12)*(1.-ss(0.,120.,w)*.6);gloss=.6;',
    '   float ch=abs(fract((w-abs(gu)*.55)/26.)-.5)*26.;float cm=(1.-ss(2.4,3.6,ch))*(1.-ss(gw*.62,gw*.66,gu));em=cm*.8;id=.93;',
    '   float jb=1.-ss(-13.,-11.,-(gw-gu));jb=ss(gw-12.,gw-10.,gu);h=mix(h,1.,jb);alb=mix(alb,vec3(.20,.235,.30),jb);em*=1.-jb;float jl=(1.-ss(.8,1.8,abs(gu-gw+6.)))*ss(4.,8.,w);em=max(em,jl);h-=.2*jl;',
    '  }else{',
    '   float w=v-17.,row=floor(w/92.),z=w-row*92.;float mu=u/58.+(row>0.?.5:0.);vec2 mi=vec2(floor(mu),row+sgn*17.);float x=(fract(mu)-.5)*58.;',
    '   float rh=h21(mi+2.7),rk=h21(mi+8.1);float ex=29.-abs(x);',
    '   vec3 rc=mix(vec3(.105,.130,.185),vec3(.150,.180,.245),rh)*(.85+.3*g2);',
    '   if(z<62.){h=.55+.4*ss(.8,2.6,ex)*ss(0.,2.,z)*(1.-ss(59.,62.,z));alb=rc;gloss=.35+.25*rk;alb*=1.-.6*(1.-ss(.6,2.2,ex));',
    '    if(z<19.){', // 앞면: LED 줄
    '     h-=.12;alb*=.72;float ly=z-4.;float lr=floor(ly/5.);float lx=(x+22.)/4.;float li=floor(lx);',
    '     if(lr>=0.&&lr<3.&&li>=0.&&li<11.){vec2 lc=vec2((fract(lx)-.5)*4.,(fract(ly/5.)-.5)*5.);float hv=h21(vec2(li+mi.x*13.,lr+mi.y*7.));float on=step(.42,hv);',
    '      float wd=h21(vec2(lr,mi.x+mi.y*3.))>.7?1.5:.75;float ld=box2(lc,vec2(wd,.75));em=on*(1.-ss(-.2,.5,ld));id=.03+.86*h21(vec2(li*3.+mi.x,lr*5.+mi.y));alb*=1.-.5*(1.-ss(.2,1.,ld));}',
    '    }else if(rk<.45){float fr=length(vec2(x,z-41.));float an=atan(z-41.,x);float in_=1.-ss(15.,16.,fr);h-=.35*in_*(.55+.45*sin(an*7.+fr*.25));h=mix(h,.9,1.-ss(3.5,4.5,fr));alb*=1.-.45*in_;float rg=1.-ss(.4,1.4,abs(fr-17.));h+=.08*rg;alb*=1.+.35*rg;}',
    '    else{float in_=1.-ss(-1.,0.,max(abs(x)-20.,abs(z-41.)-15.));float sl=ss(.35,.7,abs(fract(z/6.)-.5)*2.);h-=.3*sl*in_;alb*=1.-.45*sl*in_;}',
    '   }else{h=.05;alb=rc*.62;gloss=.3;float cb=abs(fract(z/7.5+.12*sin(u*.05+rh))-.5)*2.;h+=.22*(1.-cb);alb*=.7+.8*(1.-cb);}',
    '  }',
    '  if(corner>-20.&&v>=17.){vec2 cp=wq-17.;float cr=max(cp.x,cp.y);float st=abs(fract(cr/22.)-.5)*22.;h=.85-.3*(1.-ss(.6,2.4,11.-st))-.3*(1.-ss(.8,2.4,abs(cp.x-cp.y)));alb=vec3(.15,.18,.245)*(.85+.3*g1);gloss=.45;em=(1.-ss(.7,1.6,abs(cr-33.)))*ss(3.,5.,abs(cp.x-cp.y))*.5*step(0.,min(cp.x,cp.y)+14.);id=1.;}',
    '  float fall=ss(70.,360.,v);alb*=1.-.85*fall;em*=1.-.75*fall;',
    ' }',
    ' o0=vec4(clamp(alb,0.,1.),clamp(gloss,0.02,1.));',
    ' float hq=clamp(h,0.,.9999)*255.;o1=vec4(floor(hq)/255.,fract(hq),em,id);',
    '}'].join('\n').replace('void main(){', 'float box2(vec2 p,vec2 b){vec2 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,q.y),0.);}\nvoid main(){');

  // 굽기 2단계: 높이 → 법선, 틈새 그늘
  var FS_BAKE_B = [
    'uniform sampler2D u_a,u_h;uniform float u_den;in vec2 v_uv;layout(location=0)out vec4 o0;layout(location=1)out vec4 o1;',
    'float H(ivec2 p){vec4 t=texelFetch(u_h,clamp(p,ivec2(0),textureSize(u_h,0)-1),0);return t.r+t.g/255.;}',
    'void main(){ivec2 p=ivec2(gl_FragCoord.xy);float h=H(p);',
    'vec2 n=vec2(H(p+ivec2(1,0))-H(p-ivec2(1,0)),H(p+ivec2(0,1))-H(p-ivec2(0,1)))*u_den;',
    'int s=int(3.*u_den+.5),e=int(7.*u_den+.5);float a=0.;',
    'a+=H(p+ivec2(s,0))+H(p-ivec2(s,0))+H(p+ivec2(0,s))+H(p-ivec2(0,s));',
    'a+=H(p+ivec2(e,e))+H(p-ivec2(e,e))+H(p+ivec2(-e,e))+H(p-ivec2(-e,e));',
    'float ao=clamp(1.-(a*.125-h)*1.5,.35,1.12);',
    'vec4 c=texelFetch(u_a,p,0),t=texelFetch(u_h,p,0);',
    'n=-n*2.2;n/=max(1.,length(n));',
    'o0=vec4(c.rgb*ao,c.a);o1=vec4(n*.5+.5,t.b,t.a);}'].join('\n');

  var FS_BG = [
    'uniform sampler2D u_t0,u_t1,u_light,u_prev;uniform vec4 u_inv;uniform vec2 u_cam,u_half,u_ires;uniform vec3 u_amb;',
    'uniform float u_time,u_danger,u_boss,u_pulse,u_wave;uniform vec3 u_nc,u_gc;in vec2 v_uv;out vec4 o;',
    'void main(){',
    ' vec2 px=gl_FragCoord.xy;vec2 p=vec2(dot(u_inv.xy,px),dot(u_inv.zw,px))+u_cam;',
    ' vec2 uv=p/u_half*.5+.5;vec4 A=texture(u_t0,uv,-.5),B=texture(u_t1,uv,-.5);',
    ' vec2 q=px*u_ires;vec2 n=B.xy*2.-1.;n.y=-n.y;',               // 화면 위쪽이 +y
    ' vec3 alb=toLin(A.rgb);float gloss=A.a;',
    ' vec3 L=texture(u_light,q).rgb/ENC;vec2 e=vec2(.012,.0213);',
    ' vec2 g=vec2(lum(texture(u_light,q+vec2(e.x,0.)).rgb),lum(texture(u_light,q+vec2(0.,e.y)).rgb))/ENC-lum(L);',
    ' vec2 gd=g/(length(g)+.006+lum(L)*.05);',
    ' float key=max(0.,1.+.75*dot(n,vec2(-.55,.83)));',
    ' vec3 col=alb*(u_amb*key+L*max(0.,1.+1.25*dot(n,gd)));',
    ' vec3 cy=vec3(.012,.62,.86),am=vec3(.95,.34,.012),rd=vec3(1.,.045,.09),mg=vec3(.86,.03,.42);float dg=u_danger;',
    ' vec2 aw=abs(p)-vec2(900.,440.);float dout=max(aw.x,aw.y);',
    ' vec3 nc=u_nc;',
    ' float gate=aw.x>aw.y?1.-smoothstep(60.,150.,abs(p.y)):1.-smoothstep(40.,130.,abs(abs(p.x)-450.));vec3 sc=mix(nc,u_gc,gate);',
    ' float sd=dout-8.;',
    ' if(sd>-240.){float nl=exp(-abs(sd)/(sd<0.?46.:40.));',
    ' col+=alb*sc*nl*(.85-.2*max(u_boss,dg)+u_pulse*1.4)*max(0.,1.+.9*dot(n,(aw.x>aw.y?vec2(sign(p.x),0.):vec2(0.,-sign(p.y)))*-sign(sd)));}',
    ' vec3 rf=texture(u_prev,q+n*.012).rgb/ENC;',                  // 앞 화면의 번진 빛을 바닥 반사로 쓴다
    ' float gl2=gloss*gloss;col+=(rf*(.05+.42*gl2)+L*gl2*(.035+.10*max(0.,dot(n,gd))))*(dout<0.?1.:.5);',
    ' float em=B.z,id=B.w;',
    ' if(em>.004){',
    '  vec3 e3=vec3(0.);',
    '  float rnd=fract(id*37.7),rn2=fract(id*91.3);',
    '  if(dout<0.){',
    '   float mdist=abs(p.x)+abs(p.y),r=length(p);',
    '   vec3 tc=rnd>.86?am:cy;tc=mix(tc,mg,smoothstep(rn2-.04,rn2+.04,u_boss*.72));tc=mix(tc,rd,smoothstep(rnd-.05,rnd+.05,dg*.85));',
    '   float wv=exp(-pow((r-(1.-u_pulse)*1150.)/90.,2.))*u_pulse;',
    '   if(id>.955){',                                             // 코어 받침 고리
    '    float an=atan(p.y,p.x);float sw=pow(.5+.5*cos(an*2.-u_time*.9),6.);e3=mix(mix(cy,mg,u_boss*.6),rd,dg*.8)*(.16+.5*sw+u_pulse*1.1);',
    '   }else{',
    '    float per=300.+260.*rnd,sp=110.+150.*rn2+u_wave*10.;float ph=fract((mdist+u_time*sp)/per+rnd*7.);', // 머리는 코어 쪽
    '    float act=step(rn2,.50+.08*u_wave);float pk=exp(-ph*per/34.)*ss_(ph);',
    '    e3=tc*(.026-.012*max(u_boss,dg)+act*pk*(.72-.40*u_boss)+wv*1.4+u_pulse*.05);',
    '   }',
    '  }else if(id>.97){',                                         // 벽 네온 띠
    '   float along=aw.x>aw.y?p.y:p.x;',
    '   float fl=.5+.5*sin(along*.012-u_time*1.3);e3=nc*(.75+.45*fl*fl+u_pulse*1.2);',
    '  }else if(id>.92){',                                         // 입구 화살
    '   float w=aw.x>aw.y?aw.x:aw.y;float run=pow(.5+.5*cos(w*.11+u_time*4.2),3.);e3=u_gc*(.22+.65*run);',
    '  }else{',                                                    // LED
    '   float bt=floor(u_time*(1.2+5.*rnd)+rn2*50.);float on=step(.32,h21(vec2(bt,floor(id*250.))));',
    '   vec3 lc=rnd<.58?cy:rnd<.80?vec3(.05,.72,.25):rnd<.95?am:rd;lc=mix(lc,rd,clamp(dg*.8+u_boss*.35,0.,1.)*step(rn2,.6));e3=lc*(.07+.62*on+u_pulse*.4);',
    '  }',
    '  col+=e3*em;',
    ' }',
    ' vec2 far=smoothstep(u_half-vec2(160.),u_half-vec2(8.),abs(p));col*=1.-max(far.x,far.y);',
    ' o=vec4(col*ENC,1.);',
    '}'].join('\n').replace('void main(){', 'float ss_(float ph){return smoothstep(0.,.012,ph);}\nvoid main(){');

  var FS_DOWN = [
    'uniform sampler2D u_t;uniform vec2 u_tx;uniform float u_first;in vec2 v_uv;out vec4 o;',
    'vec3 S(vec2 d){return texture(u_t,v_uv+d*u_tx).rgb;}',
    'vec3 pre(vec3 c){c=min(max(c,vec3(0.)),vec3(40.))/ENC;float m=max3(c);float k=clamp(m-.42,0.,.7);k=k*k/1.4;float w=max(k,m-.77)/max(m,1e-4);c*=w;return c;}',
    'void main(){',
    ' vec3 a=S(vec2(-1.,-1.)),b=S(vec2(1.,-1.)),c=S(vec2(-1.,1.)),d=S(vec2(1.,1.)),m=S(vec2(0.));',
    ' vec3 e=S(vec2(-2.,0.)),f=S(vec2(2.,0.)),g=S(vec2(0.,-2.)),h=S(vec2(0.,2.));',
    ' vec3 i=S(vec2(-2.,-2.)),j=S(vec2(2.,-2.)),k=S(vec2(-2.,2.)),l=S(vec2(2.,2.));',
    ' if(u_first>.5){',            // 첫 단계: 밝은 점 하나가 깜빡이지 않게 밝기로 나눠 평균
    '  vec3 g0=pre((a+b+c+d)*.25),g1=pre((i+e+g+m)*.25),g2=pre((g+j+m+f)*.25),g3=pre((e+m+k+h)*.25),g4=pre((m+f+h+l)*.25);',
    '  float w0=.5/(1.+max3(g0)),w1=.125/(1.+max3(g1)),w2=.125/(1.+max3(g2)),w3=.125/(1.+max3(g3)),w4=.125/(1.+max3(g4));',
    '  o=vec4((g0*w0+g1*w1+g2*w2+g3*w3+g4*w4)/(w0+w1+w2+w3+w4)*ENC,1.);',
    ' }else o=vec4((a+b+c+d)*.125+(e+f+g+h)*.0625+(i+j+k+l)*.03125+m*.125,1.);',
    '}'].join('\n');

  var FS_UP = [
    'uniform sampler2D u_t;uniform vec2 u_tx;uniform float u_k;in vec2 v_uv;out vec4 o;',
    'void main(){vec2 d=u_tx*.75;vec3 c=texture(u_t,v_uv+d).rgb+texture(u_t,v_uv-d).rgb+texture(u_t,v_uv+vec2(d.x,-d.y)).rgb+texture(u_t,v_uv+vec2(-d.x,d.y)).rgb;',
    'o=vec4(c*.25*u_k,1.);}'].join('\n');

  var DITHER = 'float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}\n';

  var FS_POST = DITHER + [
    'uniform sampler2D u_scene,u_bloom;uniform vec4 u_shock[8];uniform float u_shockA[8];uniform int u_ns;',
    'uniform vec2 u_res;uniform float u_exp,u_ab,u_gli,u_vig,u_desat,u_scan,u_time,u_last,u_aspect,u_jit;uniform vec4 u_flash;uniform vec3 u_vigC;',
    'in vec2 v_uv;out vec4 o;',
    'vec3 tone(vec3 c){float pk=max3(c);const float s=.60;if(pk>s){float d=1.-s,np=1.-d*d/(pk+d-s);c*=np/pk;float g=1.-1./(.10*max(pk-np-.6,0.)+1.);c=mix(c,vec3(np),g);}return c;}',
    'void main(){',
    ' vec2 uv=v_uv,cd=v_uv-.5;vec3 c;',
    '#ifdef FX',
    ' vec2 off=vec2(0.);float sab=0.;',
    ' for(int i=0;i<u_ns;i++){vec4 s=u_shock[i];vec2 d=(v_uv-s.xy)*vec2(u_aspect,1.);float r=length(d),x=(r-s.z)/s.w;if(abs(x)<1.){',
    '  float k=1.-x*x;k*=k*u_shockA[i];off-=d/max(r,1e-4)*k*vec2(1./u_aspect,1.);sab+=abs(k);}}',
    ' uv+=off;',
    ' float ab=u_ab*.0028;',
    '#ifdef ALL',
    ' if(u_gli>.001){float t=floor(u_time*18.);float rows=floor(v_uv.y*46.+h21(vec2(t,3.))*7.);float a=h21(vec2(rows,t)),b=h21(vec2(floor(rows/5.),t+9.));',
    '  float hit=step(1.-u_gli*.34,a)+step(1.-u_gli*.30,b);uv.x+=(h21(vec2(rows,t+4.))-.5)*.062*u_gli*hit;ab+=.0030*u_gli*(.3+hit);}',
    '#endif',
    ' vec2 ca=cd*ab*2.2+off*.10;',
    ' if(ab+sab>.00002){c.r=texture(u_scene,uv+ca).r;c.g=texture(u_scene,uv).g;c.b=texture(u_scene,uv-ca).b;}else c=texture(u_scene,uv).rgb;',
    '#else',
    ' c=texture(u_scene,uv).rgb;',
    '#endif',
    ' c=min(max(c,vec3(0.)),vec3(64.))+max(texture(u_bloom,uv).rgb,vec3(0.));',
    ' c=c/ENC*u_exp;',
    ' float vr=dot(cd*vec2(1.12,1.),cd*vec2(1.12,1.))*2.;float vg=min(u_vig*smoothstep(.14,1.1,vr)*1.35,.86);',
    ' c=mix(c,toLin(u_vigC)*(.25+.6*vr),vg);',
    ' c=tone(c);',
    '#ifdef ALL',
    ' c=mix(c,vec3(lum(c)),u_desat);',
    '#endif',
    ' vec3 s=toSrgb(c);',
    '#ifdef FX',
    ' s=mix(s,u_flash.rgb,clamp(u_flash.a,0.,1.));',
    ' if(u_scan>0.)s*=1.-u_scan*.22*(.5+.5*cos(v_uv.y*3393.));',
    '#endif',
    ' s+=(ign(gl_FragCoord.xy+u_jit)-.5)*(u_last>.5?.0135-.009*s.g:.001);',
    ' o=vec4(s,1.);',
    '}'].join('\n');

  // 확대: Catmull-Rom 5점(모서리 4점은 버린다). 내장 그래픽에서 4K를 채우는 값이 커서 계산을 아낀다
  var FS_SCALE = DITHER + [
    'uniform sampler2D u_t;uniform vec2 u_sz,u_isz;uniform float u_time;in vec2 v_uv;out vec4 o;',
    'void main(){',
    ' vec2 p=v_uv*u_sz-.5,f=fract(p),c=p-f+.5;',
    ' vec2 w0=f*(-.55+f*(1.1-.55*f)),w3=f*f*(.55*f-.55),w=1.-w0-w3,w2=f*(.55+f*(1.9-1.45*f));',
    ' vec2 tc=(c+w2/w)*u_isz,t0=(c-1.)*u_isz,t3=(c+2.)*u_isz;',
    ' vec4 k=vec4(w0.x*w.y,w3.x*w.y,w.x*w0.y,w.x*w3.y);float a=w.x*w.y;',
    ' vec3 q=texture(u_t,tc).rgb*a+texture(u_t,vec2(t0.x,tc.y)).rgb*k.x+texture(u_t,vec2(t3.x,tc.y)).rgb*k.y+texture(u_t,vec2(tc.x,t0.y)).rgb*k.z+texture(u_t,vec2(tc.x,t3.y)).rgb*k.w;',
    ' q/=a+k.x+k.y+k.z+k.w;',
    ' o=vec4(q+(ign(gl_FragCoord.xy+u_time)-.5)*(.0135-.009*q.g),1.);}'].join('\n');

  /* ───────── 도우미 ───────── */
  function List(cap) { this.d = new Float32Array(cap * FL); this.n = 0; }
  // 한 칸 잡고 시작 위치를 돌려준다
  List.prototype.add = function () {
    var i = this.n * FL;
    if (i + FL > this.d.length) { var d = new Float32Array(this.d.length * 2); d.set(this.d); this.d = d; }
    this.n++;
    return i;
  };

  // 글자 하나를 거리장으로(부드러운 가장자리를 살리는 유클리드 거리 변환)
  var EDT_N = Math.max(CELL_W, CELL_H), edF = new Float64Array(EDT_N), edV = new Uint16Array(EDT_N), edZ = new Float64Array(EDT_N + 1);
  function edt1(a, off, st, n) {
    var q, k = 0, s, r; edV[0] = 0; edZ[0] = -1e20; edZ[1] = 1e20; edF[0] = a[off];
    for (q = 1; q < n; q++) {
      edF[q] = a[off + q * st];
      do { r = edV[k]; s = (edF[q] - edF[r] + q * q - r * r) / (q - r) / 2; } while (s <= edZ[k] && --k > -1);
      k++; edV[k] = q; edZ[k] = s; edZ[k + 1] = 1e20;
    }
    for (q = 0, k = 0; q < n; q++) { while (edZ[k + 1] < q) k++; r = edV[k]; a[off + q * st] = edF[r] + (q - r) * (q - r); }
  }
  function edt(a, w, h) { var i; for (i = 0; i < w; i++) edt1(a, i, w, h); for (i = 0; i < h; i++) edt1(a, i * w, 1, w); }

  /* ───────── 렌더러 ───────── */
  function Renderer(canvas, opt) {
    opt = opt || {};
    this.canvas = canvas; this._opt = opt;
    this.quality = 'auto'; this.lost = false; this.profile = false; this.prof = {};
    this.post = { bloom: 1, exposure: 1, aberr: 0, glitch: 0, flash: [1, 1, 1, 0], vignette: 0.35, vigColor: [0, 0, 0], desat: 0, scan: 0 };
    this.info = { gpu: '', w: 0, h: 0, scale: 1, draws: 0, instances: 0, gpuMs: 0, hdr: true };
    this._css = { w: 1920, h: 1080, dpr: 1 };
    this._fit = null; this.rot = 0; this.weak = false; // 전장을 놓을 자리(setView), 바탕 회전, 약한 그래픽으로 볼지
    this._cam = { x: 0, y: 30, zoom: 1, rot: 0 }; this._time = 0;
    this._bg = { danger: 0, boss: 0, pulse: 0, wave: 0 }; this._bgOn = false; this._waveS = 0;
    this._l = [new List(512), new List(1024), new List(4096), new List(1024)];
    this._big = new List(256); this._li = new List(256);
    this._shock = new Float32Array(32); this._shockA = new Float32Array(8); this._ns = 0;
    this._auto = { step: -1, ms: 0, gpu: 0, bad: 0, good: 0, hold: 0, ban: 0, banLen: 20, last: 0 };
    this._upload = new Float32Array(8192 * FL);
    var gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('이 브라우저는 WebGL2를 지원하지 않습니다');
    this.gl = gl;
    var self = this;
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); self.lost = true; });
    canvas.addEventListener('webglcontextrestored', function () { self._init(); self.lost = false; });
    this._init();
    this.resize(canvas.clientWidth || 1920, canvas.clientHeight || 1080, globalThis.devicePixelRatio || 1);
  }
  var P = Renderer.prototype;

  P._init = function () {
    var gl = this.gl, e;
    var f = gl.getExtension('EXT_color_buffer_float'), hf = f || gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this._tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    e = gl.getExtension('WEBGL_debug_renderer_info');
    this.info.gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this._maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    // 화면 형식: RGBA16F → 안 되면 RGB10_A2(감마 공간)
    this._fmt = [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT]; this._fmtB = f ? [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT] : this._fmt;
    var ok = !!hf && !this._opt.ldr && this._works(this._fmt);
    if (ok && !this._works(this._fmtB)) this._fmtB = this._fmt;
    if (!ok) this._fmt = this._fmtB = [gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV];
    this._ldr = !ok; this.info.hdr = ok;
    this._defs = HEAD + (ok ? '' : '#define LDR\n') + COMMON;

    this._pInst = this._prog(VS_INST, FS_INST); this._pLight = this._prog(VS_INST, FS_LIGHT);
    this._pBg = this._prog(VS_FULL, FS_BG); this._pDown = this._prog(VS_FULL, FS_DOWN); this._pUp = this._prog(VS_FULL, FS_UP);
    this._pPost = this._prog(VS_FULL, FS_POST); this._pPostFx = this._prog(VS_FULL, '#define FX\n' + FS_POST); this._pPostAll = this._prog(VS_FULL, '#define FX\n#define ALL\n' + FS_POST); this._pScale = this._prog(VS_FULL, FS_SCALE);

    this._vaoE = gl.createVertexArray();
    this._bufs = [0, 1, 2].map(function () {
      var b = { vbo: gl.createBuffer(), vao: gl.createVertexArray(), cap: 0 };
      gl.bindVertexArray(b.vao); gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
      for (var i = 0; i < 5; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE, i * 16); gl.vertexAttribDivisor(i, 1); }
      return b;
    });
    this._bufI = 0;
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.DITHER);

    this._rt = null; this._bake = null; this._out = null; this._qs = []; this._qfree = [];
    this._atlasTex = this._tex(1, 1, [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], gl.LINEAR, new Uint8Array(4));
    this._glyphInit();
    if (this._atlas) this.setAtlas(this._atlas);
  };

  P._sh = function (type, src) {
    var gl = this.gl, s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s;
  };
  P._prog = function (vs, fs) {
    var gl = this.gl, p = gl.createProgram(), a = this._sh(gl.VERTEX_SHADER, this._defs + vs), b = this._sh(gl.FRAGMENT_SHADER, this._defs + fs);
    gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error('셰이더 오류: ' + (gl.getShaderInfoLog(a) || '') + (gl.getShaderInfoLog(b) || '') + (gl.getProgramInfoLog(p) || ''));
    }
    gl.deleteShader(a); gl.deleteShader(b);
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[nm] = gl.getUniformLocation(p, nm); }
    return { p: p, u: u };
  };
  P._tex = function (w, h, fmt, filter, data, levels) {
    var gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (levels) gl.texStorage2D(gl.TEXTURE_2D, levels, fmt[0], w, h);
    else gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], w, h, 0, fmt[1], fmt[2], data || null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  P._fbo = function () {
    var gl = this.gl, f = gl.createFramebuffer(), bufs = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    for (var i = 0; i < arguments.length; i++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, arguments[i], 0);
      bufs.push(gl.COLOR_ATTACHMENT0 + i);
    }
    gl.drawBuffers(bufs);
    return f;
  };
  P._target = function (w, h, fmt) {
    var gl = this.gl, t = this._tex(w, h, fmt, gl.LINEAR), f = this._fbo(t);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t: t, f: f, w: w, h: h };
  };
  P._works = function (fmt) {
    var gl = this.gl, t = this._tex(4, 4, fmt, gl.LINEAR), f = this._fbo(t);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(t);
    while (gl.getError() && !gl.isContextLost()) { /* 시험으로 생긴 오류는 버린다 */ }
    return ok;
  };
  P._free = function (r) { if (r) { this.gl.deleteTexture(r.t); this.gl.deleteFramebuffer(r.f); } };

  P.setAtlas = function (atlas) {
    var gl = this.gl, c = atlas.canvas; this._atlas = atlas;
    gl.deleteTexture(this._atlasTex);
    var t = this._atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this._texH = c.height;
  };

  /* ── 글자판 ── */
  P._glyphInit = function () {
    var gl = this.gl;
    this._glyphs = new Map(); this._gn = 0; this._gDirty = false;
    this._fontTex = this._tex(FONT_TEX, FONT_TEX, [gl.R8, gl.RED, gl.UNSIGNED_BYTE], gl.LINEAR, null, 5);
    if (!this._gc) {
      var c = document.createElement('canvas'); c.width = CELL_W; c.height = CELL_H;
      this._gc = c.getContext('2d', { willReadFrequently: true });
    }
    // 자주 쓰는 글자는 미리 만들어 전투 중에 멈칫하지 않게 한다
    var pre = '0123456789+-x×!%.,:/ KMGabcdefghijklmnopqrstuvwyzABCDEFHIJLNOPQRSTUVWXYZ치명타콤보골드막음수리냉각과열해제잠금', i;
    for (i = 0; i < pre.length; i++) this._glyph(pre[i]);
  };
  P._glyph = function (ch) {
    var g = this._glyphs.get(ch);
    if (g) return g;
    var gl = this.gl, c = this._gc, cols = Math.floor(FONT_TEX / CELL_W), max = cols * Math.floor(FONT_TEX / CELL_H);
    if (this._gn >= max) { this._glyphs.clear(); this._gn = 0; }   // 가득 차면 처음부터 다시 쓴다
    c.font = FONT; c.textBaseline = 'alphabetic'; c.fillStyle = '#fff';
    var adv = c.measureText(ch).width;
    if (ch >= '0' && ch <= '9') adv = this._digW || (this._digW = c.measureText('0').width); // 숫자는 같은 폭
    g = { adv: adv, u0: 0, v0: 0, u1: 0, v1: 0, empty: !ch.trim() };
    this._glyphs.set(ch, g);
    if (g.empty) return g;
    c.clearRect(0, 0, CELL_W, CELL_H);
    c.fillText(ch, G_PAD + Math.max(0, (CELL_W - G_PAD * 2 - adv) / 2), BASE_Y, CELL_W - G_PAD * 2);
    var im = c.getImageData(0, 0, CELL_W, CELL_H).data, n = CELL_W * CELL_H, i;
    var out = new Float64Array(n), inn = new Float64Array(n), px = new Uint8Array(n);
    for (i = 0; i < n; i++) {
      var a = im[i * 4 + 3] / 255;
      if (a >= 1) { out[i] = 0; inn[i] = 1e20; } else if (a <= 0) { out[i] = 1e20; inn[i] = 0; }
      else { var d = 0.5 - a; out[i] = d > 0 ? d * d : 0; inn[i] = d < 0 ? d * d : 0; }
    }
    edt(out, CELL_W, CELL_H); edt(inn, CELL_W, CELL_H);
    for (i = 0; i < n; i++) px[i] = Math.max(0, Math.min(255, Math.round(255 * (0.5 - (Math.sqrt(out[i]) - Math.sqrt(inn[i])) / (2 * G_PAD)))));
    var x = (this._gn % cols) * CELL_W, y = Math.floor(this._gn / cols) * CELL_H; this._gn++;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this._fontTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, CELL_W, CELL_H, gl.RED, gl.UNSIGNED_BYTE, px);
    g.u0 = x / FONT_TEX; g.v0 = y / FONT_TEX; g.u1 = (x + CELL_W) / FONT_TEX; g.v1 = (y + CELL_H) / FONT_TEX;
    this._gDirty = true;
    return g;
  };

  /* ── 크기와 자동 해상도 ── */
  P.resize = function (cssW, cssH, dpr) {
    this._css.w = Math.max(1, cssW || 1); this._css.h = Math.max(1, cssH || 1); this._css.dpr = dpr || 1;
    var w = this._css.w * this._css.dpr, h = this._css.h * this._css.dpr;
    var k = Math.min(1, 3840 / Math.max(w, h * 16 / 9), this._maxTex / Math.max(w, h)); // 4K보다 큰 화면은 4K까지만
    w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this._auto.step = -1;
    this._apply();
  };
  // 전장을 놓을 자리(css px)와 그 안에 꼭 들어가야 하는 월드 크기, 바탕 회전. null이면 화면 전체에 1920x1080
  P.setView = function (f) { this._fit = f; this.rot = f ? f.rot || 0 : 0; };
  // 월드 1이 몇 css px인지(확대 1일 때)
  P.viewScale = function () { var f = this._fit; return f ? Math.min(f.w / f.boxW, f.h / f.boxH) : Math.min(this._css.w / 1920, this._css.h / 1080); };
  P._scale = function () {
    var q = this.quality, a = this._auto;
    if (q !== 'auto' && q > 0) return Math.max(0.25, Math.min(1, +q));
    if (a.step < 0) { // 처음 값: 내장 그래픽은 1080p 근처에서 시작해 여유가 있으면 오른다
      var weak = this.weak || /intel|uhd|iris|radeon\(tm\) graphics|swiftshader|basic render|mali|adreno/i.test(this.info.gpu) && !/arc\(tm\) [ab]\d/i.test(this.info.gpu);
      var want = weak ? Math.sqrt(2.1e6 / (this.canvas.width * this.canvas.height)) : 1;
      for (a.step = 0; a.step < STEPS.length - 1 && STEPS[a.step] < want - 0.02;) a.step++;
      a.bad = a.good = 0; a.hold = 1.5;
    }
    return STEPS[a.step];
  };
  P._apply = function () {
    var s = this._scale(), w = Math.max(2, Math.round(this.canvas.width * s)), h = Math.max(2, Math.round(this.canvas.height * s));
    if (this._rt && this._rt.w === w && this._rt.h === h) return;
    this.info.w = w; this.info.h = h; this.info.scale = s;
    if (this.gl.isContextLost()) return;
    this._alloc(w, h, s);
  };
  P._alloc = function (w, h, s) {
    var gl = this.gl, o = this._rt, i, self = this;
    if (o) { this._free(o.scene); this._free(o.light); this._free(o.ldr); o.bloom.forEach(function (b) { self._free(b); }); }
    var r = { w: w, h: h, scene: this._target(w, h, this._fmt), light: this._target(Math.max(2, w >> 3), Math.max(2, h >> 3), this._fmt), bloom: [],
      ldr: s < 0.999 ? this._target(w, h, [gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV]) : null };
    var bw = Math.max(2, (w + 1) >> 1), bh = Math.max(2, (h + 1) >> 1);
    for (i = 0; i < 7; i++) {
      r.bloom.push(this._target(bw, bh, this._fmtB));
      if (Math.min(bw, bh) <= 12) break;
      bw = Math.max(2, (bw + 1) >> 1); bh = Math.max(2, (bh + 1) >> 1);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this._rt = r;
  };

  // 해상도를 가장 낮춰도 버거운지. main이 연출 입자를 줄이는 데 쓴다
  P.strained = function () { return this.quality === 'auto' && this._auto.step === 0 && this._auto.ms > 20; };

  // main이 매 프레임 앞 프레임 길이(ms)를 준다. GPU 시간을 잴 수 있으면 그쪽을 더 믿는다.
  P.frameTime = function (ms) {
    var a = this._auto; if (!(ms > 0) || ms > 250 || this.lost) return;
    a.ms += (Math.min(ms, 60) - a.ms) * 0.06;
    if (this.quality !== 'auto') return;
    var dt = ms / 1000; a.hold -= dt; a.ban -= dt;
    if (a.hold > 0) return;
    // 내장 그래픽은 한가하면 클럭을 낮춰 GPU 시간이 길게 나온다. 그래서 내리는 판단은 실제로 놓친 프레임으로 하고, GPU 시간은 거들기만 한다.
    var gpu = this.info.gpuMs, timed = !!this._tq && gpu > 0;
    var bad = a.ms > 18.4 && (!timed || gpu > 8.5);      // GPU가 한가한데 느리면 CPU 탓이니 해상도를 건드리지 않는다
    a.bad = bad ? a.bad + dt : Math.max(0, a.bad - dt * 2);
    if (a.bad > 0.6 && a.step > 0) {
      a.step = Math.max(0, a.step - (a.ms > 25 ? 2 : 1));
      if (a.raised) { a.banLen = Math.min(300, a.banLen * 2); a.ban = a.banLen; } // 올렸다가 못 버티면 오래 쉬고 다시 시도
      a.raised = false; a.bad = a.good = 0; a.hold = 1.2; a.ms = 16.7; this._apply(); return;
    }
    if (a.step < STEPS.length - 1 && a.ban <= 0) {
      var k = STEPS[a.step + 1] / STEPS[a.step], sure = timed && gpu * k * k < 9.5;
      a.good = a.ms < 17.3 ? a.good + dt : 0;
      if (a.good > (sure ? 3 : 9)) { a.step++; a.raised = true; a.bad = a.good = 0; a.hold = 1.2; this._apply(); }
      else if (a.good > 6) a.raised = false;
    }
  };

  /* ── 바닥 굽기 ── */
  // 벽의 단자에서 코어 받침까지 45도로만 꺾이는 회로 묶음
  function traces() {
    var seed = 7, seg = [];
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    function put(x1, y1, x2, y2, id, pad) { seg.push(x1, y1, x2, y2, id, pad ? 1 : 0, 0, 0); }
    function offset(pts, d) { // 꺾인 선을 옆으로 나란히
      var out = [], i, n = [];
      for (i = 0; i < pts.length - 1; i++) { var dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1; n.push([-dy / l, dx / l]); }
      for (i = 0; i < pts.length; i++) {
        var a = n[Math.max(0, i - 1)], b = n[Math.min(n.length - 1, i)], mx = a[0] + b[0], my = a[1] + b[1], k = 2 / (mx * mx + my * my);
        out.push([pts[i][0] + mx * k * d, pts[i][1] + my * k * d]);
      }
      return out;
    }
    function bus(pts, n) {
      for (var i = 0; i < n; i++) {
        var o = offset(pts, (i - (n - 1) / 2) * 9), id = rnd(), j, cut = rnd() < 0.16;
        for (j = 0; j < o.length - 1; j++) {
          var x1 = o[j][0], y1 = o[j][1], x2 = o[j + 1][0], y2 = o[j + 1][1];
          if (cut && j === o.length - 2) { x2 = x1 + (x2 - x1) * 0.35; y2 = y1 + (y2 - y1) * 0.35; put(x2, y2, x2, y2, id, true); } // 중간에서 끝나는 선
          put(x1, y1, x2, y2, id);
          var len = Math.hypot(x2 - x1, y2 - y1);
          if ((i === 0 || i === n - 1) && len > 90 && rnd() < 0.75) { // 곁가지와 패드
            var t = 0.25 + rnd() * 0.5, s = i ? 1 : -1, ux = (x2 - x1) / len, uy = (y2 - y1) / len, L = 14 + rnd() * 34;
            var qx = x1 + ux * len * t, qy = y1 + uy * len * t, rx = (ux - uy * s) * 0.7071, ry = (uy + ux * s) * 0.7071;
            put(qx, qy, qx + rx * L, qy + ry * L, id);
            var M = rnd() * 60; put(qx + rx * L, qy + ry * L, qx + rx * L + ux * M, qy + ry * L + uy * M, id);
            put(qx + rx * L + ux * M, qy + ry * L + uy * M, qx + rx * L + ux * M, qy + ry * L + uy * M, id, true);
          }
        }
      }
    }
    // 옆벽·위아래벽 단자: 끝은 받침 옆면(가로) 또는 위아래면(세로)
    for (var sx = -1; sx <= 1; sx += 2) for (var sy = -1; sy <= 1; sy += 2) {
      var j = function (v) { return Math.round((v + (rnd() - 0.5) * 50) / 6) * 6; };
      var a = j(690), b = j(385), y1 = 104, y2 = 138, yS = j(292), yT = j(168);
      var ya = 440 - 60 - rnd() * 50, yb = 440 - 50 - rnd() * 60;
      bus([[sx * a, sy * 452], [sx * a, sy * ya], [sx * (a - (ya - y1)), sy * y1], [sx * 170, sy * y1]], 3 + (rnd() * 2 | 0));
      bus([[sx * b, sy * 452], [sx * b, sy * yb], [sx * (b - (yb - y2 - 26)), sy * (y2 + 26)], [sx * 120, sy * (y2 + 26)]].slice(0, 3).concat([[sx * 118, sy * (y2 + 26 - Math.max(0, b - (yb - y2 - 26) - 118))]]), 2 + (rnd() * 2 | 0));
      bus([[sx * 912, sy * yS], [sx * j(800), sy * yS], [0, 0], [sx * 180, sy * 66]].map(function (p, i, q) { return i === 2 ? [q[1][0] - sx * (yS - 66), sy * 66] : p; }), 3);
      bus([[sx * 912, sy * yT], [sx * j(735), sy * yT], [0, 0], [sx * 180, sy * 30]].map(function (p, i, q) { return i === 2 ? [q[1][0] - sx * (yT - 30), sy * 30] : p; }), 2 + (rnd() * 2 | 0));
      var c = j(190); bus([[sx * c, sy * 452], [sx * c, sy * 330], [sx * 46, sy * (330 - (c - 46))], [sx * 46, sy * 180]], 2 + (rnd() * 3 | 0));
    }
    return new Float32Array(seg);
  }

  P._doBake = function () {
    var gl = this.gl, self = this;
    var need = this.viewScale() * this.canvas.width / this._css.w;
    var den = need > 1.4 ? (/intel/i.test(this.info.gpu) ? 1.5 : 2) : need > 1.05 ? 1.5 : 1;
    den = Math.min(den, this._maxTex / (HALF_X * 2));
    if (this._bake && this._bake.den >= den) return;
    if (this._bake) { gl.deleteTexture(this._bake.t0); gl.deleteTexture(this._bake.t1); }
    var w = Math.floor(HALF_X * 2 * den), h = Math.floor(HALF_Y * 2 * den), F = [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    var pT = this._prog(VS_TRACE, FS_TRACE), pA = this._prog(VS_FULL, FS_BAKE_A), pB = this._prog(VS_FULL, FS_BAKE_B);
    var tr = this._target(w, h, F), data = traces(), vbo = gl.createBuffer(), vao = gl.createVertexArray();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (var i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, tr.f); gl.viewport(0, 0, w, h);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(pT.p); gl.uniform2f(pT.u.u_half, HALF_X, HALF_Y);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / 8);
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
    gl.bindVertexArray(this._vaoE);
    var a0 = this._tex(w, h, F, gl.NEAREST), a1 = this._tex(w, h, F, gl.NEAREST), fa = this._fbo(a0, a1);
    gl.useProgram(pA.p); this._bind(0, tr.t); gl.uniform1i(pA.u.u_trace, 0); gl.uniform2f(pA.u.u_half, HALF_X, HALF_Y);
    // 한 번에 다 그리면 약한 GPU가 멈춘 것으로 보일 수 있어 나눠 굽는다
    gl.enable(gl.SCISSOR_TEST);
    for (var y = 0; y < h; y += 256) { gl.scissor(0, y, w, 256); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.flush(); }
    gl.disable(gl.SCISSOR_TEST);
    var lv = 4, t0 = this._tex(w, h, F, gl.LINEAR, null, lv), t1 = this._tex(w, h, F, gl.LINEAR, null, lv), fb = this._fbo(t0, t1);
    gl.useProgram(pB.p); this._bind(0, a0); this._bind(1, a1); gl.uniform1i(pB.u.u_a, 0); gl.uniform1i(pB.u.u_h, 1); gl.uniform1f(pB.u.u_den, den);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    [t0, t1].forEach(function (t) { self._bind(0, t); gl.generateMipmap(gl.TEXTURE_2D); });
    this._free(tr); gl.deleteBuffer(vbo); gl.deleteVertexArray(vao); gl.deleteTexture(a0); gl.deleteTexture(a1); gl.deleteFramebuffer(fa); gl.deleteFramebuffer(fb);
    [pT, pA, pB].forEach(function (p) { gl.deleteProgram(p.p); });
    this._bake = { t0: t0, t1: t1, den: den };
  };

  /* ── 프레임 ── */
  P.begin = function (cam, time) {
    var c = this._cam; c.x = cam.x || 0; c.y = cam.y || 0; c.zoom = cam.zoom || 1; c.rot = (cam.rot || 0) + this.rot;
    this._time = time || 0;
    if (this.quality !== this._lastQ) { this._lastQ = this.quality; this._auto.step = -1; }
    this._apply();
    for (var i = 0; i < 4; i++) this._l[i].n = 0;
    this._big.n = this._li.n = this._ns = 0; this._bgOn = false;
    this._s = this.viewScale() * this.info.w / this._css.w * c.zoom;
    this._bigR = 80 / this._s;                        // 이보다 큰 번짐은 반 해상도에 그린다
  };
  P.background = function (o) {
    var b = this._bg; b.danger = o.danger || 0; b.boss = o.boss || 0; b.pulse = o.pulse || 0; b.wave = o.wave || 0; this._bgOn = true;
  };

  function put(l, code, x, y, rot, hw, hh, p0, p1, e0, e1, e2, e3, r, g, b, a, fr, fg, fb, fl) {
    var i = l.add(), d = l.d;
    d[i] = x; d[i + 1] = y; d[i + 2] = hw; d[i + 3] = hh; d[i + 4] = rot; d[i + 5] = code; d[i + 6] = p0; d[i + 7] = p1;
    d[i + 8] = e0; d[i + 9] = e1; d[i + 10] = e2; d[i + 11] = e3; d[i + 12] = r; d[i + 13] = g; d[i + 14] = b; d[i + 15] = a;
    d[i + 16] = fr; d[i + 17] = fg; d[i + 18] = fb; d[i + 19] = fl;
  }

  P.sprite = function (layer, f, x, y, rot, w, h, r, g, b, a, flash, fr, fg, fb, sh) {
    if (!f || !(a > 0)) return;
    var t = f.trim, u0 = f.u0, v0 = f.v0, u1 = f.u1, v1 = f.v1, hw = w * 0.5, hh = h * 0.5, ox = 0, oy = 0;
    if (t) { u0 = t[0]; v0 = t[1]; u1 = t[2]; v1 = t[3]; ox = t[4] * w; oy = t[5] * h; hw *= t[6]; hh *= t[7]; }
    if (sh > 0) { // 그림자는 바닥 층에. 떨어진 만큼 흐려진다
      var lod = Math.min(3, Math.log2(Math.max(1, (f.v1 - f.v0) * (this._texH || 1) / Math.abs(h) * (1.5 + sh * 0.35)))), co = Math.cos(rot), si = Math.sin(rot);
      put(this._l[0], K.shadow, x + sh * 0.55 + ox * co - oy * si, y + sh * 0.85 + ox * si + oy * co, rot, hw, hh, lod, 0, u0, v0, u1, v1, 0, 0.004, 0.012, a * 0.62, 0, 0, 0, 0);
    }
    put(this._l[layer], layer * 10, x, y, rot, hw, hh, ox, oy, u0, v0, u1, v1, r, g, b, a,
      fr === undefined ? 1 : fr, fg === undefined ? 1 : fg, fb === undefined ? 1 : fb, flash || 0);
  };
  P.glow = function (layer, x, y, rad, r, g, b, a) {
    if (!(a > 0) || !(rad > 0)) return;
    put(layer === 2 && rad > this._bigR ? this._big : this._l[layer], layer * 10 + K.glow, x, y, 0, rad, rad, 0, 0, rad, 0, 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.disc = function (layer, x, y, rad, r, g, b, a) {
    if (!(a > 0) || !(rad > 0)) return;
    put(this._l[layer], layer * 10 + K.disc, x, y, 0, rad, rad, 0, 0, rad, 0, 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.ring = function (layer, x, y, rad, th, r, g, b, a, a0, a1) {
    if (!(a > 0) || !(rad > 0) || !(th > 0)) return;
    var half = 4, rot = 0, e = rad + th * (layer === 2 ? 2.5 : 0.5) + 1;
    if (a0 !== undefined && a1 !== undefined && a1 - a0 < TAU - 1e-4) { half = (a1 - a0) / 2; rot = (a0 + a1) / 2; if (!(half > 0)) return; }
    if (rad * this._s < 24 || e > rad * 1.8) { put(this._l[layer], layer * 10 + K.ring, x, y, rot, e, e, 0, 0, rad, th, half, 0, r, g, b, a, 0, 0, 0, 0); return; }
    var from = half > 3.15 ? -Math.PI : Math.max(-Math.PI, -half - (e - rad + 2) / rad), n = Math.max(1, Math.ceil(-from / Math.PI * Math.min(30, 10 + rad / 16))), da = -from / n;
    for (var i = 0; i < n; i++) put(this._l[layer], layer * 10 + K.ring, x, y, rot, e, e, from + da * (2 * i + 1), da, rad, th, half, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.line = function (layer, x1, y1, x2, y2, wd, r, g, b, a, a2) {
    if (a2 === undefined) a2 = a;
    if (!(a > 0 || a2 > 0) || !(wd > 0)) return;
    var dx = x2 - x1, dy = y2 - y1, hl = Math.hypot(dx, dy) / 2, e = wd * (layer === 2 ? 2.5 : 0.5) + 1;
    put(this._l[layer], layer * 10 + K.line, (x1 + x2) / 2, (y1 + y2) / 2, Math.atan2(dy, dx), hl + e, e, 0, 0, hl, wd, a2, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.quad = function (layer, x, y, rot, w, h, r, g, b, a, round) {
    if (!(a > 0)) return;
    put(this._l[layer], layer * 10 + K.quad, x, y, rot, w / 2, h / 2, 0, 0, w / 2, h / 2, round || 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.poly = function (layer, x, y, rot, size, sides, r, g, b, a, hollow) {
    if (!(a > 0) || !(size > 0)) return;
    put(this._l[layer], layer * 10 + K.poly, x, y, rot, size, size, 0, 0, size, Math.max(3, sides), hollow || 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.textWidth = function (str, size) {
    var w = 0; for (var ch of String(str)) w += this._glyph(ch).adv; return w * size / FS_PX;
  };
  P.text = function (layer, str, x, y, size, rot, r, g, b, a, align, outline) {
    if (!(a > 0) || !(size > 0)) return;
    str = String(str); rot = rot || 0; if (align === undefined) align = 0.5; if (outline === undefined) outline = 1;
    var s = size / FS_PX, w = this.textWidth(str, size), co = Math.cos(rot), si = Math.sin(rot), l = this._l[layer];
    var hw = CELL_W * s / 2, hh = CELL_H * s / 2, oy = (CELL_H / 2 - BASE_Y + FS_PX * 0.36) * s, slope = 1 / (s * 2 * G_PAD);
    // 외곽선을 먼저 다 깔고 글자를 올린다(옆 글자를 파먹지 않게)
    for (var pass = outline > 0 ? 0 : 1; pass < 2; pass++) {
      var cx = -w * align;
      for (var ch of str) {
        var q = this._glyph(ch), ox = cx + q.adv * s / 2; cx += q.adv * s;
        if (q.empty) continue;
        var px = x + ox * co - oy * si, py = y + ox * si + oy * co;
        if (pass) put(l, layer * 10 + K.glyph, px, py, rot, hw, hh, slope, 0, q.u0, q.v0, q.u1, q.v1, r, g, b, a, 0, 0, 0, 0);
        else put(l, (layer === 2 ? 1 : layer) * 10 + K.outline, px, py, rot, hw, hh, slope, Math.min(0.42, 0.21 * outline), q.u0, q.v0, q.u1, q.v1, 0.012, 0.022, 0.05, a * a * 0.88, 0, 0, 0, 0);
      }
    }
  };
  P.light = function (x, y, rad, r, g, b) {
    if (!(rad > 0)) return;
    put(this._li, K.glow, x, y, 0, rad, rad, 0, 0, rad, 0, 0, 0, r, g, b, 1, 0, 0, 0, 0);
  };
  P.shock = function (x, y, rad, width, strength) {
    if (this._ns >= 8 || !(rad > 0) || !(width > 0) || !strength) return;
    var i = this._ns++, k = this._s / this.info.h, p = this._clip(x, y), w = Math.min(width, rad);
    this._shock[i * 4] = p[0] * 0.5 + 0.5; this._shock[i * 4 + 1] = p[1] * 0.5 + 0.5; this._shock[i * 4 + 2] = rad * k; this._shock[i * 4 + 3] = w * k;
    this._shockA[i] = Math.max(-2, Math.min(2, strength)) * w * k * 0.38;
  };

  P._mat = function () {
    var c = this._cam, w = this.info.w, h = this.info.h, s = this.viewScale() * w / this._css.w * c.zoom, k = Math.cos(c.rot) * s, n = Math.sin(c.rot) * s, f = this._fit;
    var m = this._m || (this._m = {});
    m.ox = f ? (f.x + f.w / 2) / this._css.w * 2 - 1 : 0; m.oy = f ? 1 - (f.y + f.h / 2) / this._css.h * 2 : 0; // 화면 가운데에서 밀린 만큼
    m.a = 2 * k / w; m.b = -2 * n / w; m.c = -2 * n / h; m.d = -2 * k / h;   // 화면 y는 위가 +
    m.tx = m.ox - (m.a * c.x + m.b * c.y); m.ty = m.oy - (m.c * c.x + m.d * c.y); m.s = s;
    return m;
  };
  var clip2 = [0, 0];
  P._clip = function (x, y) { var m = this._mat(); clip2[0] = m.a * x + m.b * y + m.tx; clip2[1] = m.c * x + m.d * y + m.ty; return clip2; };
  P.toScreen = function (wx, wy) { var p = this._clip(wx, wy); return { x: (p[0] * 0.5 + 0.5) * this._css.w, y: (0.5 - p[1] * 0.5) * this._css.h }; };
  P.toWorld = function (sx, sy) {
    var c = this._cam, f = this._fit, s = this.viewScale() * c.zoom, x = (sx - (f ? f.x + f.w / 2 : this._css.w / 2)) / s, y = (sy - (f ? f.y + f.h / 2 : this._css.h / 2)) / s, k = Math.cos(c.rot), n = Math.sin(c.rot);
    return { x: x * k + y * n + c.x, y: -x * n + y * k + c.y };
  };

  P._bind = function (unit, t) { var gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
  P._full = function () { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); this.info.draws++; };

  // GPU 시간 재기: 평소엔 프레임 전체 하나, profile이면 단계별
  P._qBegin = function (name) {
    if (!this._tq || this._qs.length > 60) return;
    if (this.profile ? name === 'frame' : name !== 'frame') return;
    var gl = this.gl, q = this._qfree.pop() || gl.createQuery();
    gl.beginQuery(this._tq.TIME_ELAPSED_EXT, q); this._qon = true; this._qs.push({ q: q, n: name });
  };
  P._qEnd = function (name) {
    if (!this._qon || (this.profile ? name === 'frame' : name !== 'frame')) return;
    this.gl.endQuery(this._tq.TIME_ELAPSED_EXT); this._qon = false;
  };
  P._qRead = function () {
    if (!this._tq) return;
    var gl = this.gl, bad = this._qs.length && gl.getParameter(this._tq.GPU_DISJOINT_EXT);
    while (this._qs.length && gl.getQueryParameter(this._qs[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      var o = this._qs.shift(), ms = gl.getQueryParameter(o.q, gl.QUERY_RESULT) / 1e6; this._qfree.push(o.q);
      if (bad || ms > 200) continue;
      if (o.n === 'frame') this.info.gpuMs = this.info.gpuMs ? this.info.gpuMs + (ms - this.info.gpuMs) * 0.08 : ms;
      else (this.prof[o.n] || (this.prof[o.n] = [])).push(ms);
    }
  };

  P.end = function () {
    var gl = this.gl, inf = this.info, rt = this._rt, i, u, self = this;
    if (this.lost || gl.isContextLost() || !rt) return;
    inf.draws = 0;
    this._doBake();
    this._qRead();
    if (this._gDirty) { this._bind(0, this._fontTex); gl.generateMipmap(gl.TEXTURE_2D); this._gDirty = false; }

    // 인스턴스를 한 버퍼에 모아 한 번에 올린다: 빛 | 층0~3 | 큰 번짐
    var lists = [this._li, this._l[0], this._l[1], this._l[2], this._l[3], this._big], n = 0, at = [];
    for (i = 0; i < 6; i++) { at.push(n); n += lists[i].n; }
    inf.instances = n;
    if (this._upload.length < n * FL) this._upload = new Float32Array(n * FL * 2);
    for (i = 0; i < 6; i++) if (lists[i].n) this._upload.set(lists[i].d.subarray(0, lists[i].n * FL), at[i] * FL);
    var buf = this._bufs[this._bufI = (this._bufI + 1) % 3];
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.vbo);
    if (buf.cap < n) { buf.cap = Math.max(4096, n * 2); gl.bufferData(gl.ARRAY_BUFFER, buf.cap * STRIDE, gl.DYNAMIC_DRAW); }
    if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._upload, 0, n * FL);
    function draw(from, count) {
      if (!count) return;
      gl.bindVertexArray(buf.vao);
      for (var j = 0; j < 5; j++) gl.vertexAttribPointer(j, 4, gl.FLOAT, false, STRIDE, from * STRIDE + j * 16);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); inf.draws++;
      gl.bindVertexArray(self._vaoE);
    }
    var m = this._mat(), b = this._bg, p = this.post || {};
    function view(pr, px) { gl.uniform4f(pr.u.u_view, m.a, m.b, m.c, m.d); gl.uniform2f(pr.u.u_viewT, m.tx, m.ty); gl.uniform1f(pr.u.u_px, px); }
    var amb = 0.20 - 0.05 * b.boss, ar = amb * (0.92 + 0.35 * b.danger + 0.25 * b.boss), ag = amb * (1 - 0.25 * b.danger - 0.18 * b.boss), ab = amb * (1.12 - 0.2 * b.danger);
    this._waveS += (b.wave - this._waveS) * 0.02;

    this._qBegin('frame');
    // 1) 빛
    this._qBegin('light');
    gl.bindVertexArray(this._vaoE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.light.f); gl.viewport(0, 0, rt.light.w, rt.light.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this._pLight.p); view(this._pLight, 8 / m.s);
    draw(at[0], lists[0].n);
    this._qEnd('light');

    // 2) 바닥·벽
    this._qBegin('bg');
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.scene.f); gl.viewport(0, 0, rt.w, rt.h);
    if (this._bgOn) {
      var k = Math.cos(this._cam.rot) / m.s, s = Math.sin(this._cam.rot) / m.s, X = rt.w / 2 * (1 + m.ox), Y = rt.h / 2 * (1 + m.oy);
      gl.useProgram(this._pBg.p); u = this._pBg.u;
      this._bind(0, this._bake.t0); this._bind(1, this._bake.t1); this._bind(2, rt.light.t); this._bind(3, rt.bloom[Math.min(1, rt.bloom.length - 1)].t);
      gl.uniform1i(u.u_t0, 0); gl.uniform1i(u.u_t1, 1); gl.uniform1i(u.u_light, 2); gl.uniform1i(u.u_prev, 3);
      // 화면(위가 +y) → 월드(아래가 +y)
      gl.uniform4f(u.u_inv, k, -s, -s, -k); gl.uniform2f(u.u_cam, this._cam.x - (k * X - s * Y), this._cam.y - (-s * X - k * Y));
      gl.uniform2f(u.u_half, HALF_X, HALF_Y); gl.uniform2f(u.u_ires, 1 / rt.w, 1 / rt.h); gl.uniform3f(u.u_amb, ar, ag, ab);
      gl.uniform1f(u.u_time, this._time % 3600); gl.uniform1f(u.u_danger, b.danger); gl.uniform1f(u.u_boss, b.boss); gl.uniform1f(u.u_pulse, b.pulse); gl.uniform1f(u.u_wave, Math.min(8, this._waveS));
      var cy = [0.012, 0.62, 0.86], am = [0.95, 0.34, 0.012], rd = [1, 0.045, 0.09], mg = [0.86, 0.03, 0.42], st3 = function (a, b, x) { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
      var kb = st3(0.15, 0.85, b.boss), kd = st3(0.1, 0.9, b.danger * (0.62 + 0.38 * Math.sin(this._time * 5))), kg = Math.max(b.danger, b.boss * 0.8), mx = function (x, y, t) { return x + (y - x) * t; };
      gl.uniform3f(u.u_nc, mx(mx(cy[0], mg[0], kb), rd[0], kd), mx(mx(cy[1], mg[1], kb), rd[1], kd), mx(mx(cy[2], mg[2], kb), rd[2], kd));
      gl.uniform3f(u.u_gc, mx(am[0], rd[0], kg), mx(am[1], rd[1], kg), mx(am[2], rd[2], kg));
      this._full();
    } else gl.clear(gl.COLOR_BUFFER_BIT);
    this._qEnd('bg');

    // 3) 층 0~3: 미리 곱한 알파라 일반·더하기를 한 번에 그린다
    this._qBegin('inst');
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this._pInst.p); u = this._pInst.u; view(this._pInst, 1 / m.s);
    this._bind(0, this._atlasTex); this._bind(1, this._fontTex); this._bind(2, rt.light.t);
    gl.uniform1i(u.u_atlas, 0); gl.uniform1i(u.u_font, 1); gl.uniform1i(u.u_light, 2);
    gl.uniform2f(u.u_ires, 1 / rt.w, 1 / rt.h); gl.uniform1f(u.u_gain, 1); gl.uniform3f(u.u_amb, ar * 4.6, ag * 4.6, ab * 4.6);
    draw(at[1], at[5] - at[1]);
    this._qEnd('inst');

    // 4) 블룸
    this._qBegin('bloom');
    gl.disable(gl.BLEND);
    var B = rt.bloom, src = rt.scene, W = [0.34, 0.42, 0.55, 0.72, 0.85, 0.8, 0.6], st = Math.max(0, p.bloom === undefined ? 1 : p.bloom) * 0.5;
    gl.useProgram(this._pDown.p); u = this._pDown.u; gl.uniform1i(u.u_t, 0);
    for (i = 0; i < B.length; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, B[i].f); gl.viewport(0, 0, B[i].w, B[i].h);
      this._bind(0, src.t); gl.uniform2f(u.u_tx, 1 / src.w, 1 / src.h); gl.uniform1f(u.u_first, i ? 0 : 1); this._full(); src = B[i];
    }
    gl.enable(gl.BLEND);
    gl.useProgram(this._pUp.p); u = this._pUp.u; gl.uniform1i(u.u_t, 0);
    for (i = B.length - 2; i >= 0; i--) {
      var wd = W[i] * (i ? 1 : st), top = i === B.length - 2 ? W[i + 1] : 1;
      gl.blendColor(wd, wd, wd, 1); gl.blendFunc(gl.ONE, gl.CONSTANT_COLOR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, B[i].f); gl.viewport(0, 0, B[i].w, B[i].h);
      this._bind(0, B[i + 1].t); gl.uniform2f(u.u_tx, 1 / B[i + 1].w, 1 / B[i + 1].h); gl.uniform1f(u.u_k, top * (i ? 1 : st)); this._full();
    }
    // 큰 번짐은 반 해상도에 바로 더한다
    if (this._big.n) {
      gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(this._pInst.p); view(this._pInst, 2 / m.s);
      this._bind(0, this._atlasTex); draw(at[5], this._big.n);
    }
    gl.disable(gl.BLEND);
    this._qEnd('bloom');

    // 5) 마무리
    this._qBegin('post');
    var fl = p.flash || [0, 0, 0, 0], vc = p.vigColor || [0, 0, 0], num = function (v, d) { return v === undefined || v !== v ? d : v; };
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.ldr ? rt.ldr.f : null); gl.viewport(0, 0, rt.w, rt.h);
    var all = p.glitch > 0.001 || p.desat > 0.001, fx = all || this._ns || p.aberr > 0.02 || p.scan > 0 || fl[3] > 0.001, pp = all ? this._pPostAll : fx ? this._pPostFx : this._pPost, jit = Math.floor(this._time * 60 % 64) * 5.588;
    gl.useProgram(pp.p); u = pp.u; gl.uniform1f(u.u_jit, jit);
    this._bind(0, rt.scene.t); this._bind(1, B[0].t); gl.uniform1i(u.u_scene, 0); gl.uniform1i(u.u_bloom, 1);
    if (fx) gl.uniform1i(u.u_ns, this._ns); if (this._ns) { gl.uniform4fv(u.u_shock, this._shock); gl.uniform1fv(u.u_shockA, this._shockA); }
    gl.uniform1f(u.u_aspect, rt.w / rt.h); gl.uniform1f(u.u_exp, num(p.exposure, 1)); gl.uniform1f(u.u_ab, num(p.aberr, 0)); gl.uniform1f(u.u_gli, num(p.glitch, 0));
    gl.uniform1f(u.u_vig, num(p.vignette, 0.35)); gl.uniform1f(u.u_desat, num(p.desat, 0)); gl.uniform1f(u.u_scan, num(p.scan, 0)); gl.uniform1f(u.u_time, this._time % 600);
    gl.uniform1f(u.u_last, rt.ldr ? 0 : 1); gl.uniform4f(u.u_flash, fl[0], fl[1], fl[2], fl[3] || 0); gl.uniform3f(u.u_vigC, vc[0], vc[1], vc[2]);
    this._full();
    this._qEnd('post');
    if (rt.ldr) {
      this._qBegin('scale');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this._pScale.p); u = this._pScale.u; this._bind(0, rt.ldr.t); gl.uniform1i(u.u_t, 0); gl.uniform2f(u.u_sz, rt.w, rt.h); gl.uniform2f(u.u_isz, 1 / rt.w, 1 / rt.h); gl.uniform1f(u.u_time, jit);
      this._full();
      this._qEnd('scale');
    }
    this._qEnd('frame');
    gl.bindVertexArray(null);
  };

  PG.Renderer = Renderer;
})(globalThis.PG = globalThis.PG || {});
