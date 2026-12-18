'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'src',name),'utf8').trim();
function bundle(names){
  const s=names.map(f=>read(f+'.js')).join('\n;\n');
  if(/<\/script/i.test(s))throw Error('Invalid script data');
  new vm.Script(s);
  return s;
}
const worker=bundle(['dicom','nifti','zip','io','demo','mask','mesh','regions','weights','ai','volume','worker']);
const app=bundle(['mesh','cpu','gpu','export','space','regions','ui']);
const page=read('page.html').replace('/* styles */',()=>read('style.css'))
 .replace('/* worker */',()=>worker).replace('/* main */',()=>app)+'\n';
fs.writeFileSync(path.join(__dirname,'index.html'),page);
console.log('Built index.html',Buffer.byteLength(page),'bytes');
