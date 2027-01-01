import {Capacitor,registerPlugin} from '@capacitor/core';
export const isNative=Capacitor.getPlatform()==='android';
const Native=registerPlugin('ReaderVoice');
const synth=window.speechSynthesis;
let browser={active:false,playing:false,preparing:false,index:0,chunks:[],updatedAt:0},utterance=null,token=0,sleep=null;
const browserVoices=()=>Array.from(synth?.getVoices()||[]).map(v=>({id:v.voiceURI,name:v.name,lang:v.lang,offline:v.localService}));
export async function voices(){
  if(isNative)return (await Native.voices()).voices;
  if(!synth)return [];
  if(!synth.getVoices().length)await new Promise(r=>{const cb=()=>{synth.removeEventListener('voiceschanged',cb);r()};synth.addEventListener('voiceschanged',cb);setTimeout(cb,1200)});
  return browserVoices()
}
function mark(){browser.updatedAt=Date.now()}
function updatePart(){const c=browser.chunks[browser.index];if(c){browser.page=c.page;browser.part=c.part;}mark()}
function say(){
  if(!browser.active||!browser.playing)return;
  if(browser.index>=browser.chunks.length){browser.active=false;browser.playing=false;browser.ended=true;mark();clearTimeout(sleep);return}
  const id=++token,c=browser.chunks[browser.index];updatePart();
  utterance=new SpeechSynthesisUtterance(c.text);
  const v=synth.getVoices().find(v=>v.voiceURI===browser.opts.voice);if(v)utterance.voice=v;
  utterance.lang=browser.opts.lang;utterance.rate=browser.opts.speed;utterance.pitch=browser.opts.pitch;
  utterance.onend=()=>{if(id!==token)return;browser.index++;say()};
  utterance.onerror=e=>{if(id!==token)return;browser.active=false;browser.playing=false;browser.error='Speech: '+e.error;mark()};
  synth.speak(utterance);
}
export async function start(data){
  if(isNative)return Native.start(data);
  if(!synth)throw Error('Speech synthesis is unavailable in this browser.');
  const v=synth.getVoices().find(v=>v.voiceURI===data.voice);
  if(!v)throw Error('Select an available voice.');
  if(data.offlineOnly&&!v.localService)throw Error('Select an offline voice.');
  await command('stop');browser={active:true,playing:true,index:0,chunks:data.chunks,bookId:data.bookId,title:data.title,opts:data,error:'',page:0,part:0};updatePart();say();
  if(data.timer>0)sleep=setTimeout(()=>command('pause'),data.timer*60000);
}
export async function status(){if(isNative)return Native.status();const {chunks,opts,...s}=browser;return s}
export async function command(action){
  if(isNative)return Native.command({action});
  if(!synth)return;
  if(action==='stop'){++token;synth.cancel();clearTimeout(sleep);browser.active=false;browser.playing=false;mark();return}
  if(action==='pause'){++token;synth.cancel();browser.playing=false;mark();return}
  if(action==='resume'&&browser.active){browser.playing=true;mark();say();return}
  if(['prev','next'].includes(action)&&browser.active){++token;synth.cancel();browser.index=Math.max(0,Math.min(browser.chunks.length-1,browser.index+(action==='next'?1:-1)));updatePart();if(browser.playing)say()}
}
export async function testVoice(opts){
  if(isNative)return Native.preview(opts);
  if(!synth)throw Error('Speech synthesis unavailable.');
  if(browser.active)throw Error('Stop narration before testing another voice.');
  const example=opts.lang.startsWith('ml')?'നമസ്കാരം. ഓപ്പൺ റീഡറിലേക്ക് സ്വാഗതം.':opts.lang.startsWith('hi')?'नमस्ते, ओपन रीडर में आपका स्वागत है।':'Welcome to OpenReader. Enjoy your reading.';
  const utter=new SpeechSynthesisUtterance(example);
  const v=synth.getVoices().find(v=>v.voiceURI===opts.voice);if(!v)throw Error('Select a voice.');
  utter.voice=v;utter.lang=opts.lang;utter.rate=opts.speed;utter.pitch=opts.pitch;synth.cancel();synth.speak(utter);
}
