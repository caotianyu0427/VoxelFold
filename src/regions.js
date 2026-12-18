// Two intentionally distinct dictionaries. Imported maps never inherit these names.
const anatomy = (() => {
  const lite={}, synth={};
  function pair(table,left,right,name,a,b,group){
    table[left]=['Left '+name,a,group,'left'];
    table[right]=['Right '+name,b,group,'right'];
  }
  pair(lite,1,2,'frontal lobe','#71c2fb','#6097e5','surface');
  pair(lite,3,4,'parietal lobe','#7cdec2','#42bea2','surface');
  pair(lite,5,6,'temporal lobe','#ffa68b','#eb7b79','surface');
  pair(lite,7,8,'occipital lobe','#c6a1ff','#a584e4','surface');
  pair(lite,9,10,'deep cerebrum','#ffe095','#efb74d','deep');
  pair(lite,11,12,'cerebellum','#e39bd0','#cc6cac','lower');
  lite[13]=['Brainstem','#b6ce84','lower','midline'];
  pair(lite,14,15,'lateral ventricle','#84eeff','#3ccada','fluid');
  pair(synth,2,41,'cerebral white matter','#f4dfaa','#dbb98b','white');
  pair(synth,3,42,'cerebral cortex','#83bcf4','#f59c8b','surface');
  pair(synth,4,43,'lateral ventricle','#60e4ff','#4badd9','fluid');
  pair(synth,5,44,'inferior lateral ventricle','#88c2ff','#6393ea','fluid');
  pair(synth,7,46,'cerebellar white matter','#cff29d','#a6c163','lower');
  pair(synth,8,47,'cerebellar cortex','#79e3c1','#46b797','lower');
  pair(synth,10,49,'thalamus','#c0a4ff','#a881ed','deep');
  pair(synth,11,50,'caudate','#ffb49c','#e78975','deep');
  pair(synth,12,51,'putamen','#ffd27b','#e8ac56','deep');
  pair(synth,13,52,'pallidum','#e3ed7c','#c0ca56','deep');
  synth[14]=['Third ventricle','#6bc3ce','fluid','midline'];
  synth[15]=['Fourth ventricle','#80c6f1','fluid','midline'];
  synth[16]=['Brainstem','#d5b7fb','lower','midline'];
  pair(synth,17,53,'hippocampus','#f897ce','#d96eb7','deep');
  pair(synth,18,54,'amygdala','#ff8694','#cd596d','deep');
  synth[24]=['Cerebrospinal fluid','#b6ddff','csf','midline'];
  pair(synth,26,58,'nucleus accumbens','#92e5ab','#73bc87','deep');
  pair(synth,28,60,'ventral diencephalon','#6deddb','#44bca7','deep');
  return {lite,synth};
})();
