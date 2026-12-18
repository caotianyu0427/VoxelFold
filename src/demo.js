// A teaching phantom built from analytic shapes. All signal, grooves, labels
// and proportions are invented. No image, atlas or patient data are used.
(() => {
  'use strict';
  const {abs, min, max, sin, cos, sqrt, atan2} = Math;
  const sq = a => a*a;
  const cap = t => max(0,min(1,t));
  const blend = (a,b,k) => max(a,b) + .25/k * sq(max(0,k-abs(a-b)));
  // A map of grooves on a half-ellipsoid. Curve coordinates run from the
  // anterior to posterior pole and from the top of the dome down the side.
  function grooves(){
    const W=193,H=211,d=new Float32Array(W*H);
    function trace(depth,points) {
      let x=points[0]+96,y=points[1]+10;
      for(let i=2;i<points.length;i+=2){
        const u=points[i]+96,v=points[i+1]+10;
        const dx=u-x,dy=v-y,dd=dx*dx+dy*dy;
        const squash=max(.22,cos((x+u-192)/112));
        const r=Math.ceil(11/squash);
        for(let j=max(0,min(y,v)-r);j<=min(H-1,max(y,v)+r);j++){
          for(let k=max(0,min(x,u)-12);k<=min(W-1,max(x,u)+12);k++){
            const t=cap(((k-x)*dx+(j-y)*dy)/dd);
            const m=sq(k-x-t*dx)+sq((j-y-t*dy)*squash);
            const s=depth/(1+m/10);
            d[j*W+k]=max(d[j*W+k],s);
          }
        }
        x=u;y=v;
      }
    }
    trace(16,[23,-4,18,13,19,25,9,36,13,46,2,60,-4,79]);
    trace(12,[8,3,6,15,-1,20,0,30,-11,42,-9,57,-19,76]);
    trace(11,[-12,44,-22,38,-31,40,-44,34,-51,41,-67,42]);
    trace(8,[-67,14,-54,17,-48,10,-34,16,-21,14,-17,23]);
    trace(7,[-34,16,-29,23,-30,40]);
    trace(8,[-12,-3,-19,13]);
    trace(12,[-8,58,-24,58,-30,69,-41,62,-50,71,-67,69]);
    trace(8,[-17,72,-27,83,-39,79,-46,93]);
    trace(9,[-67,112,-61,88,-51,89]);
    trace(7,[-74,53,-74,91]);
    trace(8,[-48,-3,-45,14]);
    trace(9,[-62,136,-55,122,-47,123,-42,117]);
    trace(9,[-38,127,-38,158,-48,164]);
    trace(12,[38,-5,33,18,25,36,28,48,16,61,12,80]);
    trace(7,[37,25,45,26,55,18,57,2]);
    trace(11,[26,49,39,44,52,49,58,38,72,45]);
    trace(8,[28,61,42,64,50,74]);
    trace(10,[53,50,61,71,73,77,67,101]);
    trace(9,[59,74,49,84,56,95,52,108]);
    trace(8,[59,101,69,109,71,136]);
    trace(7,[61,14,69,30]);
    trace(17,[-46,144,-42,115,-30,100,-12,98,1,91,16,94,27,83,36,84]);
    trace(9,[-16,96,-14,86]);
    trace(12,[-33,134,-21,122,-8,120,0,109,23,111,39,94]);
    trace(10,[-29,152,-13,140,6,136,17,123,38,127,49,118,57,127]);
    trace(9,[-24,178,-10,161,15,166,31,145,43,144,51,134]);
    trace(7,[1,142,6,154]);
    trace(7,[21,173,33,170,50,154,61,159]);
    trace(6,[-56,184,-52,155]);
    return d;
  }

  globalThis.makeDemo=function makeDemo(){
    const nx=168,ny=192,nz=176,sx=1.15,sy=1.2,sz=1.15;
    const count=nx*ny*nz,data=new Float32Array(count),labels=new Uint16Array(count);
    const field=grooves();
    let seed=137;
    for(let k=0,p=0;k<nz;k++) {
      const z=(k-(nz-1)/2)*sz;
      const neck=cap((-z-17)/52);
      const stemX=10.5+5*cap(1-sq((z+25)/18))-3.4*neck;
      const stemY=6+15*neck,stemR=10+6*cap(1-sq((z+26)/14))-2.1*neck;
      for(let j=0;j<ny;j++) {
        const y=(j-(ny-1)/2)*sy;
        const scalp=sq((y-2)/104)+sq((z-9)/86);
        const face=sq((y+44)/51)+sq((z+32)/58);
        const bridge=sq((y+95+z*.15)/18)+sq((z+20)/21);
        const throat=sq((y-19)/47)+sq(max(0,z+43)/35);
        const py=(y-2)/89,stemBase=sq((y-stemY)/stemR);
        const cerY=sq((y-41)/35),cerZ=(z+34-.08*(y-44))/24;
        const nape=sq((y-41)/52)+sq((z+31)/40);
        const mouth=cap(1-sq((z+59)/2.8))*2.4;
        const lips=cap(1-sq((z+59)/8))*4.3;
        const cheek=cap(1-sq((z+32)/19));
        const orbitZ=sq((z+14)/13);
        const front=cap((-y-24)/34),rear=cap((y-2)/32);
        const bend=sin(.13*y)+sin(.18*z);
        for(let i=0;i<nx;i++,p++){
          const x=(i-(nx-1)/2)*sx,ax=abs(x);
          const crown=(1-sqrt(sq(x/84)+scalp))*87;
          const jaw=(1-sqrt(sq(x/(68-17*neck))+face))*55;
          const occiput=(1-sqrt(sq(x/70)+nape))*55;
          const nose=(1-sqrt(sq(x/13)+bridge))*18;
          const ear=(1-sqrt(sq((ax-80)/9)+sq((y-5)/16)+sq((z+12)/29)))*12;
          const collar=(1-sqrt(sq(x/47)+throat))*44;
          let shell=blend(blend(crown,collar,14),blend(jaw,nose,9),11);
          shell=blend(blend(shell,ear,3),occiput,12);
          if(y<-50) {
            const brow=cap(1-sq((ax-30)/23)-sq((z+12)/19));
            shell+=cap((-y-50)/28)*(cheek*5*cap(1-sq((ax-34)/24))+(lips-mouth)*cap(1-sq(ax/22))-6*brow*brow);
          }
          shell=min(shell,z+94);
          if(shell<=0)continue;
          let tag=shell<3.9?6:0;
          let signal=shell<3.9?117:shell<7?184:shell<13?23:43;
          if(shell>=7 && (crown<14||z<-32)) signal=91;
          const orbit=sq((ax-30)/13)+sq((y+63)/13)+orbitZ;
          if(orbit<1.32)signal=orbit<.95?29:167;
          const stem=sq(x/stemX)+stemBase;
          if(z<3&&z>-76&&stem<1){
            tag=4;signal=stem<.62?184:152;
          }
          let cb=sq((ax-22)/31)+cerY+cerZ*cerZ;
          if(cb<1.23&&tag!==4){
            const fold=sq(.5+.5*sin(1.2*z+.26*y+.036*x+.006*x*x+1.8*sin(.12*y)+.6*sin(.14*x+.09*z)));
            cb+=.155*fold+.07*sin(.17*x+.08*y);
            if(cb<=1) {
              tag=3;signal=cb<.59?170+18*sin(.64*z+.28*y):145;
            }
          }
          const px=ax/68,flatten=cap(1-ax/54);
          const base=13*front+7*rear+(6+15*rear)*flatten;
          const pz=(z-16+py*2-cap((16-z)/40)*base)/(z>16?61:59);
          const sum=px*px+py*py+pz*pz;
          const len=sqrt(.85*sum+.15*(sq(px*px)+sq(py*py)+sq(pz*pz)));
          if(len<1.07&&tag!==4&&tag!==3){
            const lateral=cap((ax-16)/27);
            const bottom=-26-15*lateral+14*front+17*rear;
            let margin=-blend(-65*(1-len),bottom-z,9);
            if(margin>-2) {
              if(len>.57) {
                const a=56*atan2(py,sqrt(px*px+pz*pz)),b=60*atan2(px,pz),side=x<0?-1:1;
                const u=a+2.6*sin(.19*b+.081*a)+1.55*sin(.32*b-.12*a)+side*1.8*sin(.14*a+.23*b);
                const v=b+2.3*sin(.17*a-.08*b)+1.7*sin(.33*a+.11*b)+side*1.5*sin(.26*a-.19*b);
                const tx=u+96,ty=v+10,l=tx|0,m=ty|0;
                const t=m*193+l,fx=tx-l,fy=ty-m;
                const depth=(1-fy)*((1-fx)*field[t]+fx*field[t+1])+fy*((1-fx)*field[t+193]+fx*field[t+194]);
                const fade=cap((83-abs(a))/32),strength=fade*fade*(3-2*fade);
                margin-=strength*(depth+.62*sin(.19*u-.12*v)+.56*sin(.14*v+.23*u));
              }
              const seam=ax-.35-1.5*cap((len-.65)/.37);
              margin=-blend(-margin,-seam,5);
              if(margin>0) {
                tag=x<0?1:2;
                signal=margin<4.5?139:margin<6?155:190;
                const horn=sq((ax-10-.012*sq(y+3))/5.5)+sq(y/39)+sq((z-23+.008*y*y)/6);
                if(horn<1){tag=5;signal=24;}
              } else if(!tag)signal=33;
            }
          }
          // Fixed-seed grain and a smooth intensity bias mimic slice texture.
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          data[p]=signal+4*bend+((seed>>>24)-127.5)*.081;
          labels[p]=tag;
        }
      }
    }
    // Remove isolated surface samples introduced where folds meet at a tip.
    const stride=nx*ny;
    for (let p=stride;p<count-stride;p++) {
      const k=labels[p];
      if((k===1||k===2)&&k!==labels[p-1]&&k!==labels[p+1]&&k!==labels[p-nx]&&
          k!==labels[p+nx]&&k!==labels[p-stride]&&k!==labels[p+stride]){
        labels[p]=0;data[p]=33;
      }
    }
    return {nx,ny,nz,sx,sy,sz,data,labels,dirs:[[1,0,0],[0,1,0],[0,0,1]],
      origin:[-(nx-1)*sx/2,-(ny-1)*sy/2,-(nz-1)*sz/2],geometry:true,spacingKnown:true,
      warnings:[],displayInverted:false};
  };
})();
