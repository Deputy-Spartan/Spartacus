// The voice changer: pitch, gender, robot, hardtune, noise gate and de-esser.
// It cuts the voice into short pieces, one per vibration of the throat, and lays
// them back down closer together, further apart or squeezed. Very low delay.
class Voice{
 constructor(sr){this.sr=sr;this.b=new Float32Array(16384);this.w=0;this.m=0;this.next=0;this.P=sr/200;this.v=false;this.g=[];this.D=new Float32Array(1024);this.dw=0;this.ds=0;this.x=new Float32Array(700);
  this.a=0;this.env=0;this.go=1;this.hold=0;this.lp=0;this.he=0;this.p={pitch:0,gender:0,robot:0,hard:0,gate:0,ess:0}}
 detect(){const L=512,M=180,x=this.x,r=[];let e=0;for(let i=0;i<L+M;i++){x[i]=this.D[(this.dw-L-M+i)&1023];e+=x[i]*x[i]}
  if(e/(L+M)<2e-6){this.v=false;this.P=this.sr/200;return}
  const lo=Math.floor(this.sr/4/500);let best=0;
  for(let l=lo;l<M;l++){let s=0,q=1e-9;for(let i=0;i<L;i++){const a=x[i],c=x[i+l];s+=a*c;q+=a*a+c*c}r[l]=2*s/q;if(r[l]>best)best=r[l]}
  if(best<.55){this.v=false;this.P=this.sr/200;return}
  for(let l=lo+1;l<M-1;l++)if(r[l]>best*.88&&r[l]>=r[l-1]&&r[l]>=r[l+1]){const d=r[l-1]-2*r[l]+r[l+1],o=d?(r[l-1]-r[l+1])/(2*d):0;this.P=(l+o)*4;this.v=true;return}}
 process(I,O){const p=this.p,sr=this.sr,b=this.b,act=p.pitch||p.gender||p.robot||p.hard?1:0,thr=10**((-68+p.gate*.42)/20);
  for(let i=0;i<I.length;i++){let s=I[i];
   this.env=Math.max(Math.abs(s),this.env*.9995);
   if(p.gate){if(this.env>thr)this.hold=sr*.12;else this.hold--;this.go+=((this.hold>0?1:0)-this.go)*(this.hold>0?.004:.0006);s*=this.go}
   if(p.ess){this.lp+=(s-this.lp)*.48;const h=s-this.lp;this.he=Math.max(Math.abs(h),this.he*.998);const o=this.he/(this.env+1e-6);if(o>.2)s-=h*Math.min(.95,(o-.2)*4)*p.ess/100}
   b[this.w&16383]=s;this.w++;this.ds+=s;
   if((this.w&3)===0){this.D[this.dw&1023]=this.ds/4;this.dw++;this.ds=0}
   if((this.w&511)===0&&act)this.detect();
   this.a+=(act-this.a)*.004;
   if(!act&&this.a<.001){this.a=0;this.g.length=0;this.next=this.w;O[i]=s;continue}
   if(this.w>=this.next){const P=this.P,g=2**(p.gender/12);let out=P;
    if(this.m<this.w-6*P)this.m=this.w-P;while(this.m+2*P<=this.w)this.m+=P;
    if(p.robot)out=sr/p.robot;else if(this.v){let k=p.pitch;if(p.hard){const n=12*Math.log2(sr/P/440)+k;k+=(Math.round(n)-n)*p.hard}out=P/2**(k/12)}
    const n=Math.floor(2*P/g);this.g.push({s:this.m-P,i:0,n,g,v:Math.sqrt(Math.min(4,out*g/P))});this.next=Math.max(this.next+out,this.w-P)}
   let y=0;for(let j=this.g.length-1;j>=0;j--){const q=this.g[j],f=q.s+q.i*q.g,k=Math.floor(f),t=f-k;
    y+=(b[k&16383]*(1-t)+b[(k+1)&16383]*t)*(.5-.5*Math.cos(2*Math.PI*q.i/q.n))*q.v;if(++q.i>=q.n)this.g.splice(j,1)}
   O[i]=s*(1-this.a)+y*this.a}}
}

registerProcessor("voice", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.v = new Voice(sampleRate);
    this.port.onmessage = (e) => (this.v.p = e.data);
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    this.v.process(inputs[0][0] ?? new Float32Array(out.length), out);
    return true;
  }
});
